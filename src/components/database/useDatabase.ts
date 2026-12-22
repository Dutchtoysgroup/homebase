"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addDatabaseRow,
  deleteDatabaseRow,
  getDatabaseChangesAction,
  getDatabaseData,
  getDatabaseSchema,
  getGroupRowsAction,
  moveDatabaseRow,
  saveDatabaseSchema,
  addDatabaseOption,
  updateDatabaseRow,
  restoreDatabaseRow,
} from "@/app/actions";
import { cleanValue, newId, type Color, type DbSchema, type Option, type Props, type Row } from "@/lib/db-model";
import { unpackBoard, unpackRows, type InitialBoard } from "@/lib/board-transfer";
import type { DatabaseData } from "@/lib/databases";
import { addGroupRows, applyChanges, withSelfRelated } from "@/lib/live-merge";
import { liveConnected, watchDatabase } from "./live-client";
import { enqueue, hasPending, isNetworkError, setOffline, setOnlineAgain, shouldQueue, supersede, type QueueJob } from "@/lib/sync-queue";
import { diffCells, previousNeighbour, revertPatch, type UndoOutcome, type UndoStep } from "@/lib/undo-model";
import { undoStack, type NewUndoStep, type UndoTarget } from "@/lib/undo-stack";
import { undoAndTell, undoFromKey, useUndoScope } from "@/components/UndoLayer";
import { showToast } from "@/components/Toast";
import { opslaan } from "@/components/opslaan";
import { swapId, withRealId, withRealIds } from "@/lib/optimistisch";
import { t } from "@/lib/teksten";
import { newBatchId } from "@/lib/activity-model";

/** Seintje dat er buiten dit scherm een rij is gewijzigd (bijvoorbeeld in het itempaneel). */
export const ROWS_CHANGED = "homebase:rows-changed";
export const announceRowsChanged = () => window.dispatchEvent(new Event(ROWS_CHANGED));

const OPTION_COLORS: Color[] = ["blue", "green", "orange", "pink", "purple", "yellow", "red", "brown", "gray"];
/** Zonder live verbinding: zo vaak vragen we zelf naar wijzigingen. */
const POLL_MS = 15_000;
/** Ook mét live verbinding af en toe alles opnieuw: vangt wat geen seintje geeft (rechten, reacties). */
const FULL_RELOAD_MS = 5 * 60_000;
/** Een reeks seintjes kort na elkaar wordt één keer ophalen. */
const SYNC_DEBOUNCE_MS = 150;

export type { UndoStep } from "@/lib/undo-model";
export type { NewUndoStep, UndoTarget } from "@/lib/undo-stack";

/** De scope van een bord of tabel in de ongedaan-maken-laag (src/lib/undo-stack.ts). */
export const dbScope = (databaseId: string) => `db:${databaseId}`;

/** Wat een open bord aan zijn stappen meegeeft (`live` in de laag): terugdraaien met wat er nu op het scherm staat. */
interface LiveBoard {
  revertCells: (step: UndoStep) => Promise<UndoOutcome>;
  moveBack: (rowId: string, back: string | null) => Promise<UndoOutcome>;
  removeRow: (rowId: string) => Promise<unknown>;
}

/**
 * Een wijziging naar de server met echte id's (F6): voor een item dat nog wordt gemaakt wacht dit op het echte id; is
 * het maken mislukt, dan gebeurt er niets.
 */
const saveRow = (rowId: string, patch: { title?: string; props?: Props }, batchId?: string | null) =>
  withRealId(rowId, async (id) => {
    const ready = await withRealIds(patch);
    if (ready) await updateDatabaseRow(id, ready, batchId);
  });

/** Nieuwe rijen in de database, ook in de eigen kopie voor relaties naar zichzelf. */
function withRows(d: DatabaseData, rows: Row[]): DatabaseData {
  const self = d.related[d.id];
  return self ? { ...d, rows, related: { ...d.related, [d.id]: { ...self, rows } } } : { ...d, rows };
}

/** Een nieuwe rij zoals hij er meteen staat (F6): wat je invulde, achteraan, tot de server de echte terugstuurt. */
function draftRow(temp: string, d: DatabaseData, input: { title?: string; props?: Props }): Row {
  const now = new Date().toISOString();
  const props: Props = {};
  for (const [k, v] of Object.entries(input.props ?? {})) {
    const p = d.schema.properties.find((x) => x.id === k);
    if (p) props[k] = cleanValue(p, v);
  }
  const position = d.rows.reduce((max, r) => Math.max(max, r.position ?? 0), 0) + 1;
  return { id: temp, title: input.title ?? "", props, createdAt: now, updatedAt: now, position };
}

/**
 * De echte rij in plaats van de tijdelijke, op dezelfde plek. Wat je intussen al aanpaste, blijft staan (die
 * wijzigingen gaan met het echte id alsnog naar de server). Kwam de echte rij al binnen via een seintje, dan niet
 * dubbel. Verwijzingen naar het tijdelijke id (subitems) gaan mee.
 */
function settleRow(rows: Row[], temp: string, real: Row): Row[] {
  const draft = rows.find((r) => r.id === temp);
  if (!draft) return rows;
  const merged: Row = { ...real, title: draft.title || real.title, props: { ...real.props, ...draft.props } };
  const out = rows.some((r) => r.id === real.id) ? rows.filter((r) => r.id !== temp).map((r) => (r.id === real.id ? merged : r)) : rows.map((r) => (r.id === temp ? merged : r));
  return out.map((r) => (r.id === real.id ? r : swapId(r, temp, real.id)));
}

/**
 * Laadt een database en houdt hem bij. Wijzigingen zijn direct zichtbaar (optimistisch) en gaan daarna naar de server;
 * lukt dat niet, dan wordt de database opnieuw geladen en verschijnt een melding.
 *
 * Bijhouden (R5): bij een seintje van de live verbinding (of zonder verbinding elke 15 seconden) halen we alleen op
 * wat er veranderde en voegen dat samen. Klopt er iets niet, dan alles opnieuw. Tijdens het opslaan wachten we even,
 * zodat een oud antwoord je eigen wijziging niet terugdraait.
 *
 * `enabled: false`: niets laden of bijhouden (een bron die er niet is, zoals een ontbrekende To Do).
 * `lazyArchive`: archiefgroepen van een bord pas laden als je ze openklapt (`openGroup`).
 * `undoAll`: elke wijziging komt op de stapel voor Ongedaan maken (bord en tabel). Zonder: alleen verwijderen en
 * velden of weergaven (Notities). De stapel is die van de hele app (src/lib/undo-stack.ts, scope `db:<id>`).
 */
export function useDatabase(databaseId: string, initial?: InitialBoard, opts: { enabled?: boolean; lazyArchive?: boolean; undoAll?: boolean } = {}) {
  const enabled = opts.enabled !== false;
  const undoAll = Boolean(opts.undoAll);
  const lazyArchive = Boolean(opts.lazyArchive);
  const [data, setData] = useState<DatabaseData | null>(() => (initial ? withSelfRelated(unpackBoard(initial)) : null));
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(0);
  // De cursor gaat ook zonder zichtbare wijzigingen vooruit. Dat hoeft het bord niet opnieuw te tekenen.
  const cursor = useRef(data?.cursor);
  const dataRef = useRef(data);
  dataRef.current = data;
  const loadedGroups = useRef(new Set<string>());
  const loadOpts = useCallback(
    () => (lazyArchive ? { lazyArchive: true, loadedGroups: [...loadedGroups.current], omitSelfRelated: true } : { omitSelfRelated: true }),
    [lazyArchive],
  );
  /** Er kwam een seintje terwijl we opsloegen of al aan het ophalen waren: daarna nog een keer. */
  const syncPending = useRef(false);
  const syncing = useRef(false);
  /**
   * Ongedaan maken (BO-2, BO-3, BO-4): elke wijziging die je hier doet, komt op de stapel van de hele app (scope
   * `db:<id>`). Ctrl+Z pakt de laatste stap, waar je ook bent; de knop in een melding precies die van de melding
   * (`undo(id)`). Zie `src/lib/undo-stack.ts`.
   */
  const scope = dbScope(databaseId);
  /**
   * Besluit 13: het batch-id van de lopende `batch` (en per bucket, voor wat er later nog bij komt). Gaat mee naar de
   * server, zodat de bulkactie ook na herladen in één stap terug kan (revertActivityBatchAction).
   */
  const activeBatch = useRef<string | null>(null);
  const bucketBatch = useRef(new WeakMap<UndoStep[], string>());
  const batchFor = (undo?: UndoTarget) => activeBatch.current ?? (Array.isArray(undo) ? bucketBatch.current.get(undo) : undefined) ?? null;
  /** Een stap op de stapel (of in de lopende `batch`). Geeft het id terug, voor de knop in een melding. */
  const remember = useCallback(
    (step: NewUndoStep, target?: UndoTarget): string | null => undoStack().push({ scope, ...step }, target),
    [scope],
  );
  /**
   * Alles wat `fn` (synchroon) verandert, is samen één stap (`label`: wat er na terugdraaien in de melding staat): een
   * item met subitems, plakken, een bulkactie. Wat er later nog bij hoort (items die na het plakken worden gemaakt),
   * geef je `bucket` mee als `{ undo: bucket }`.
   */
  const batch = useCallback(
    <T,>(label: string | null, fn: () => T, opts: { keepOpen?: boolean } = {}): { result: T; stepId: string | null; bucket: UndoStep[]; batchId: string | null } => {
      // Binnen een lopende batch: dezelfde stap (de app-brede stapel) en hetzelfde batch-id (de server).
      if (activeBatch.current) return { ...undoStack().batch(label, fn, { ...opts, scope }), batchId: activeBatch.current };
      const batchId = newBatchId();
      activeBatch.current = batchId;
      let out: { result: T; stepId: string | null; bucket: UndoStep[] };
      try {
        out = undoStack().batch(label, fn, { ...opts, scope });
      } finally {
        activeBatch.current = null;
      }
      if (batchId) bucketBatch.current.set(out.bucket, batchId);
      return { ...out, batchId };
    },
    [scope],
  );

  /** Opnieuw laden. Met force ook als er nog een opslag loopt (na een conflict of bij terugdraaien). */
  const reload = useCallback(async (force = false) => {
    // Wijzigingen in de wachtrij (R49): niet opnieuw laden, dat zou ze op het scherm terugdraaien.
    if (!force && hasPending()) {
      syncPending.current = true;
      return;
    }
    try {
      const fresh = withSelfRelated(unpackBoard(await getDatabaseData(databaseId, loadOpts())));
      if (force || (inFlight.current === 0 && !hasPending())) {
        cursor.current = fresh.cursor;
        setData(fresh);
      }
      setError(null);
      setOnlineAgain();
    } catch (e) {
      // Geen verbinding: dat zegt de verbindingsbalk al.
      if (isNetworkError(e)) setOffline();
      else setError("Dit bord kon niet geladen worden. Misschien heb je er geen toegang (meer) toe.");
    }
  }, [databaseId, loadOpts]);

  /** Alleen de wijzigingen sinds de vorige keer ophalen en samenvoegen. */
  const sync = useCallback(async () => {
    if (inFlight.current > 0 || syncing.current || hasPending()) {
      syncPending.current = true;
      return;
    }
    const current = dataRef.current;
    const since = cursor.current;
    if (!current || !since) return reload();
    syncing.current = true;
    syncPending.current = false;
    try {
      const changes = await getDatabaseChangesAction(databaseId, since, loadOpts(), true);
      // Intussen zelf iets opgeslagen of opnieuw geladen: dit antwoord is misschien al achterhaald.
      if (inFlight.current > 0 || dataRef.current !== current || cursor.current !== since) {
        syncPending.current = true;
        return;
      }
      const merged = applyChanges(current, { ...changes, rows: unpackRows(changes.rows) });
      if (!merged) await reload();
      else {
        cursor.current = merged.cursor;
        const keys = Object.keys(merged) as (keyof DatabaseData)[];
        if (keys.some(k => k !== "cursor" && merged[k] !== current[k])) setData(merged);
      }
      setError(null);
      setOnlineAgain();
    } catch (e) {
      // Geen verbinding: de volgende keer opnieuw. Geen toegang meer of iets anders: alles opnieuw laden.
      if (isNetworkError(e)) setOffline();
      else await reload();
    } finally {
      syncing.current = false;
      if (syncPending.current && inFlight.current === 0) setTimeout(() => void syncRef.current(), SYNC_DEBOUNCE_MS);
    }
  }, [databaseId, loadOpts, reload]);
  const syncRef = useRef(sync);
  syncRef.current = sync;

  useEffect(() => {
    if (!enabled) return;
    if (!initial) void reload();
    const visible = () => document.visibilityState === "visible";
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const soon = () => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => {
        debounce = null;
        void syncRef.current();
      }, SYNC_DEBOUNCE_MS);
    };
    const stopWatching = watchDatabase(databaseId, soon);
    let lastFull = Date.now();
    const tick = setInterval(() => {
      if (!visible()) return;
      if (Date.now() - lastFull > FULL_RELOAD_MS && inFlight.current === 0) {
        lastFull = Date.now();
        void reload();
      } else if (!liveConnected(databaseId)) soon();
    }, POLL_MS);
    const onFocus = () => visible() && soon();
    window.addEventListener("focus", onFocus);
    // Het itempaneel (of een ander scherm) meldt dat er een rij is gewijzigd: meteen ophalen.
    window.addEventListener(ROWS_CHANGED, soon);
    return () => {
      stopWatching();
      if (debounce) clearTimeout(debounce);
      clearInterval(tick);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(ROWS_CHANGED, soon);
    };
  }, [reload, initial, enabled, databaseId]);

  /** Een archiefgroep openklappen: de items ervan ophalen (R5). Geeft de nieuw geladen rijen terug. */
  const openGroup = useCallback(
    async (groupId: string): Promise<Row[]> => {
      if (!lazyArchive || loadedGroups.current.has(groupId)) return [];
      loadedGroups.current.add(groupId);
      try {
        const extra = await getGroupRowsAction(databaseId, groupId);
        setData((d) => (d ? addGroupRows(d, groupId, extra) : d));
        return extra.rows;
      } catch {
        loadedGroups.current.delete(groupId);
        setError("Deze groep kon niet geladen worden. Probeer het nog eens.");
        return [];
      }
    },
    [databaseId, lazyArchive],
  );

  /**
   * Een wijziging naar de server. Met `queue` (R49): zonder verbinding gaan die wijzigingen in de wachtrij in plaats
   * van dat we herladen, en ze blijven op het scherm staan. Staat er al iets in de wachtrij, dan erachteraan.
   */
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, queue?: QueueJob[]): Promise<T | undefined> => {
      if (queue?.length && shouldQueue()) {
        enqueue(...queue);
        return undefined;
      }
      inFlight.current++;
      try {
        return await fn();
      } catch (e) {
        if (queue?.length && isNetworkError(e)) {
          setOffline();
          enqueue(...queue);
          return undefined;
        }
        setError("Opslaan is niet gelukt. Ik heb het bord opnieuw geladen; probeer het nog eens.");
        inFlight.current = 0;
        await reload();
        return undefined;
      } finally {
        inFlight.current = Math.max(0, inFlight.current - 1);
        if (inFlight.current === 0 && syncPending.current) setTimeout(() => void syncRef.current(), SYNC_DEBOUNCE_MS);
      }
    },
    [reload],
  );

  /** Celwijzigingen terugdraaien, met de conflictregel: alleen wat nog is wat jij achterliet. */
  const revertCells = useRef<(step: UndoStep) => Promise<UndoOutcome>>(null!);

  const updateRow = useCallback(
    (rowId: string, patch: { title?: string; props?: Props }, opts: { undo?: UndoTarget } = {}) => {
      const batchId = batchFor(opts.undo);
      const before = dataRef.current;
      const was = before?.rows.find((r) => r.id === rowId);
      if (was && before && opts.undo !== false && (undoAll || opts.undo)) {
        const after: { title?: string; props: Props } = { props: {} };
        if (patch.title !== undefined) after.title = patch.title;
        for (const [k, v] of Object.entries(patch.props ?? {})) {
          const p = before.schema.properties.find((x) => x.id === k);
          if (p) after.props[k] = cleanValue(p, v);
        }
        const change = diffCells(rowId, was, after);
        if (change) {
          const keys = [...(change.after.title !== undefined ? ["title"] : []), ...Object.keys(change.after.props)];
          const name = keys.length === 1 && keys[0] !== "title" ? before.schema.properties.find((p) => p.id === keys[0])?.name : undefined;
          remember(
            {
              label: keys.length === 1 && keys[0] === "title" ? t("ongedaanBord.naam") : name ? t("ongedaanBord.veld", { veld: name }) : t("ongedaanBord.wijziging"),
              cells: [change],
              mergeKey: `cell:${rowId}:${keys.sort().join(",")}`,
              // Vergelijken met wat er nu staat (de conflictregel): dat kan alleen met het bord open.
              needsScope: true,
              run: (s, live) => (live as LiveBoard).revertCells(s),
            },
            opts.undo,
          );
        }
      }
      setData((d) => {
        if (!d) return d;
        const rows = d.rows.map((r) => {
          if (r.id !== rowId) return r;
          const props = { ...r.props };
          for (const [k, v] of Object.entries(patch.props ?? {})) {
            const p = d.schema.properties.find((x) => x.id === k);
            if (p) props[k] = cleanValue(p, v);
          }
          return { ...r, title: patch.title ?? r.title, props };
        });
        const self = d.related[d.id];
        return self ? { ...d, rows, related: { ...d.related, [d.id]: { ...self, rows } } } : { ...d, rows };
      });
      // Per veld een eigen plek in de wachtrij: een latere waarde voor hetzelfde veld vervangt de vorige.
      const title = dataRef.current?.rows.find((r) => r.id === rowId)?.title || "Naamloos";
      const jobs: QueueJob[] = [];
      if (patch.title !== undefined) jobs.push({ key: `row:${rowId}:title`, label: `Naam van ${title}`, run: () => saveRow(rowId, { title: patch.title }, batchId) });
      for (const [k, v] of Object.entries(patch.props ?? {})) {
        const name = dataRef.current?.schema.properties.find((p) => p.id === k)?.name ?? "Veld";
        jobs.push({ key: `row:${rowId}:p:${k}`, label: `${name} van ${title}`, run: () => saveRow(rowId, { props: { [k]: v } }, batchId) });
      }
      if (!shouldQueue()) supersede(jobs.map((j) => j.key));
      return run(() => saveRow(rowId, patch, batchId), jobs);
    },
    [run, remember, undoAll],
  );
  revertCells.current = async (step: UndoStep) => {
    const out: UndoOutcome = { restored: 0, skipped: 0 };
    const saves: Promise<unknown>[] = [];
    for (const change of step.cells ?? []) {
      const current = dataRef.current?.rows.find((r) => r.id === change.rowId);
      const r = revertPatch(current, change);
      out.restored += r.restored;
      out.skipped += r.skipped;
      if (r.patch) saves.push(updateRow(change.rowId, { ...(r.patch.title !== undefined ? { title: r.patch.title } : {}), props: r.patch.props }, { undo: false }));
    }
    await Promise.all(saves);
    return out;
  };

  const addRow = useCallback(
    /** `onTemp`: de rij staat er (met zijn tijdelijke id); ook opnieuw na "Opnieuw". Voor een plek of bewerkstand. */
    async (input: { title?: string; props?: Props }, opts: { undo?: UndoTarget; onTemp?: (temp: string) => void } = {}) => {
      // De stap komt er meteen op (de volgorde klopt dan ook als je intussen iets anders doet); het item zelf pas als
      // de server het heeft gemaakt. Mislukt dat, dan is de stap leeg en slaat Ctrl+Z hem over.
      const batchId = batchFor(opts.undo);
      let created: string | null = null;
      if (undoAll || opts.undo) remember(
        {
          label: t("ongedaanBord.toegevoegd"),
          isEmpty: () => !created,
          run: async (_s, live) => {
            if (!created) return { restored: 0, skipped: 0 };
            // Het bord is dicht: dan alleen op de server weghalen.
            if (live) await (live as LiveBoard).removeRow(created);
            else await deleteDatabaseRow(created);
            return { restored: 1, skipped: 0 };
          },
        },
        opts.undo,
      );
      // Het item staat er meteen, met een tijdelijk id; de server volgt (F6, BO-8). Mislukt het, dan gaat het weer weg
      // met "Niet opgeslagen · Opnieuw".
      const outcome = await opslaan<Row>({
        create: true,
        // Zonder verbinding blijft het nieuwe item staan en gaat het mee met de wachtrij (R49).
        queue: { key: `row:new:${newId()}`, label: t("opslaan.toevoegen", { titel: input.title || t("item.naamloos") }) },
        apply: (temp) => {
          setData((d) => d && withRows(d, [...d.rows, draftRow(temp, d, input)]));
          opts.onTemp?.(temp);
        },
        send: async () => {
          inFlight.current++;
          try {
            // Een subitem onder een item dat zelf nog wordt gemaakt: wacht op het echte id van dat item.
            const ready = await withRealIds(input);
            if (!ready) throw new Error(t("opslaan.nietOpgeslagen"));
            return (await addDatabaseRow(databaseId, ready, batchId)) as Row;
          } finally {
            inFlight.current = Math.max(0, inFlight.current - 1);
            if (inFlight.current === 0 && syncPending.current) setTimeout(() => void syncRef.current(), SYNC_DEBOUNCE_MS);
          }
        },
        idOf: (row) => row.id,
        commit: (row, temp) => setData((d) => d && withRows(d, settleRow(d.rows, temp, row))),
        revert: (temp) => setData((d) => d && withRows(d, d.rows.filter((r) => r.id !== temp))),
      });
      const row = outcome.ok ? outcome.result : undefined;
      if (row) created = row.id;
      return row;
    },
    [databaseId, remember, undoAll],
  );

  const removeRow = useCallback(
    (rowId: string, opts: { undo?: UndoTarget } = {}) => {
      const batchId = batchFor(opts.undo);
      setData((d) => {
        if (!d) return d;
        const rows = d.rows.filter((r) => r.id !== rowId);
        const self = d.related[d.id];
        return self ? { ...d, rows, related: { ...d.related, [d.id]: { ...self, rows } } } : { ...d, rows };
      });
      remember(
        {
          label: t("ongedaanBord.item"),
          run: async () => {
            await restoreDatabaseRow(rowId);
            return { restored: 1, skipped: 0, reload: true };
          },
        },
        opts.undo,
      );
      const title = dataRef.current?.rows.find((r) => r.id === rowId)?.title || "Naamloos";
      const remove = () => withRealId(rowId, (id) => deleteDatabaseRow(id, batchId));
      return run(remove, [{ key: `row:${rowId}:delete`, label: `${title} verwijderen`, run: remove }]);
    },
    [run, remember],
  );

  const moveRow = useCallback(
    (rowId: string, beforeRowId: string | null, opts: { undo?: UndoTarget } = {}) => {
      const order = dataRef.current?.rows ?? [];
      const back = previousNeighbour(order, rowId);
      if ((undoAll || opts.undo) && back !== undefined && back !== beforeRowId) {
        remember(
          {
            label: t("ongedaanBord.verplaatst"),
            needsScope: true,
            run: (_s, live) => (live as LiveBoard).moveBack(rowId, back),
          },
          opts.undo,
        );
      }
      setData((d) => {
        if (!d) return d;
        const moving = d.rows.find((r) => r.id === rowId);
        if (!moving) return d;
        const rest = d.rows.filter((r) => r.id !== rowId);
        const idx = beforeRowId ? rest.findIndex((r) => r.id === beforeRowId) : rest.length;
        rest.splice(idx < 0 ? rest.length : idx, 0, moving);
        const self = d.related[d.id];
        return self ? { ...d, rows: rest, related: { ...d.related, [d.id]: { ...self, rows: rest } } } : { ...d, rows: rest };
      });
      const title = dataRef.current?.rows.find((r) => r.id === rowId)?.title || "Naamloos";
      const move = () => withRealId(rowId, async (id) => {
        const before = beforeRowId && (await withRealIds(beforeRowId));
        return moveDatabaseRow(id, before || null);
      });
      return run(move, [{ key: `row:${rowId}:move`, label: `${title} verplaatsen`, run: move }]);
    },
    [run, remember, undoAll],
  );
  /** Wat de stappen van dit bord nodig hebben zolang het open is (zie `LiveBoard`). */
  const live: LiveBoard = {
    revertCells: (step) => revertCells.current(step),
    moveBack: async (rowId, back) => {
      // Staat het item waar het voor stond niet meer op het bord: dan achteraan.
      const target = back && dataRef.current?.rows.some((r) => r.id === back) ? back : null;
      await moveRow(rowId, target, { undo: false });
      return { restored: 1, skipped: 0 };
    },
    removeRow: (rowId) => removeRow(rowId, { undo: false }),
  };

  /**
   * Velden en weergaven opslaan. De server weigert als iemand anders het schema intussen aanpaste (conflict). Met
   * `apply` passen we dezelfde wijziging dan nog één keer toe op de nieuwste versie, in plaats van hem kwijt te raken.
   * Zonder apply herladen we en verschijnt een melding.
   */
  const saveSchema = useCallback(
    (next: DbSchema, opts: { apply?: (fresh: DbSchema) => DbSchema; undoLabel?: string; noUndo?: boolean } = {}) => {
      const base = data?.schema;
      setData((d) => (d ? { ...d, schema: next } : d));
      if (base && !opts.noUndo) {
        remember({
          label: opts.undoLabel ?? "Wijziging teruggedraaid",
          run: async () => {
            const fresh = await getDatabaseSchema(databaseId);
            const r = await saveDatabaseSchema(databaseId, base, fresh);
            if (!r.ok) throw new Error(r.error);
            return { restored: 1, skipped: 0, reload: true };
          },
        });
      }
      return run(async () => {
        let r = await saveDatabaseSchema(databaseId, next, base);
        if (!r.ok && r.conflict && opts.apply) {
          const fresh = await getDatabaseSchema(databaseId);
          r = await saveDatabaseSchema(databaseId, opts.apply(fresh), fresh);
        }
        if (!r.ok) {
          await reload(true);
          setError(r.conflict ? "Iemand anders paste dit bord net aan. Ik heb hem opnieuw geladen; probeer het nog eens." : r.error);
          return r;
        }
        setData((d) => (d ? { ...d, schema: r.schema } : d));
        return r;
      });
    },
    [databaseId, run, data, remember, reload],
  );

  /**
   * Een stap terugdraaien: zonder `id` de laatste van de hele app (Ctrl+Z), met `id` precies die stap (de knop in een
   * melding). Geeft de tekst voor de melding terug, of null als er niets te melden is. `quiet`: alleen iets melden als
   * niet alles terug kon (de melding met de knop zei al wat er gebeurde).
   */
  const undo = useCallback(async (id?: string, opts: { quiet?: boolean } = {}) => {
    const r = await undoStack().undo(id);
    if (r.status === "done" && opts.quiet) return null;
    return r.text;
  }, []);

  // Zolang dit bord open is: na terugdraaien opnieuw laden; stappen die het bord nodig hebben, kunnen terug.
  useUndoScope(scope, {
    reload: () => reload(true),
    onError: () => {
      setError(t("ongedaan.bordMislukt"));
      return reload(true);
    },
    live,
  });

  /** Nieuwe keuze toevoegen aan een veld (vanuit een cel). Geeft de nieuwe optie terug. */
  const createOption = useCallback(
    (propertyId: string, name: string): Option | null => {
      if (!data) return null;
      const prop = data.schema.properties.find((p) => p.id === propertyId);
      if (!prop) return null;
      const used = prop.options?.length ?? 0;
      const option: Option = {
        id: newId("o"),
        name: name.trim().slice(0, 100),
        color: OPTION_COLORS[used % OPTION_COLORS.length],
        ...(prop.type === "status" ? { group: "todo" as const } : {}),
      };
      setData((d) =>
        d
          ? { ...d, schema: { ...d.schema, properties: d.schema.properties.map((p) => (p.id === propertyId ? { ...p, options: [...(p.options ?? []), option] } : p)) } }
          : d,
      );
      void run(async () => {
        const schema = await addDatabaseOption(databaseId, propertyId, option);
        setData((d) => (d ? { ...d, schema } : d));
      });
      return option;
    },
    [data, databaseId, run],
  );

  /** Alleen op het scherm (F6): een rij meteen weg of terug, terwijl de server nog bezig is. */
  const editRows = useCallback((fn: (rows: Row[]) => Row[]) => setData((d) => d && withRows(d, fn(d.rows))), []);

  // Stabiel bij lokaal zoeken, selecteren en in- of uitklappen. Anders verandert ook de context van elke cel.
  return useMemo(
    () => ({ data, error, setError, reload, updateRow, addRow, removeRow, moveRow, saveSchema, createOption, undo, remember, batch, openGroup, editRows }),
    [data, error, reload, updateRow, addRow, removeRow, moveRow, saveSchema, createOption, undo, remember, batch, openGroup, editRows],
  );
}

export type DatabaseApi = ReturnType<typeof useDatabase>;

/**
 * De knop Ongedaan maken in een melding: precies die stap terug (en van de stapel af). Alleen een melding als niet
 * alles terug kon, of met `tell` de beschrijving van de stap. (`api` blijft voor de vorm; de stapel is die van de app.)
 */
export function undoStep(_api: Pick<DatabaseApi, "undo"> | null, stepId: string | null, tell = false) {
  if (!stepId) return;
  void undoAndTell(stepId, { quiet: !tell });
}

/**
 * Ctrl+Z terwijl de focus in het bord staat (op een cel na een keuze, op een knop). Het bord houdt zijn toetsen voor
 * zich (zodat de editor eromheen ze niet krijgt); daarom vangen we Ctrl+Z hier zelf af en geven hem aan de laag, die
 * je laatste stap terugdraait (ook als die niet op dit bord was). Geeft true als hij is afgehandeld.
 */
export function handleUndoKey(e: React.KeyboardEvent, _api?: Pick<DatabaseApi, "undo">) {
  if (!undoFromKey(e)) return false;
  e.stopPropagation();
  return true;
}
