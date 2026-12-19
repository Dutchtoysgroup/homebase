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

/** Eén stap terug (Cmd+Z / Ctrl+Z): weergaven, velden en verwijderde rijen. */
export interface UndoStep {
  label: string;
  run: () => Promise<unknown>;
}

/**
 * Welke database als laatste iets veranderde: alleen die reageert op Cmd+Z, ook als er meer databases op een pagina
 * staan (blokken midden op een pagina).
 */
let lastActive: string | null = null;
export const isLastActive = (databaseId: string) => lastActive === databaseId;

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
 */
export function useDatabase(databaseId: string, initial?: InitialBoard, opts: { enabled?: boolean; lazyArchive?: boolean } = {}) {
  const enabled = opts.enabled !== false;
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
  const undoStack = useRef<UndoStep[]>([]);
  const pushUndo = useCallback(
    (step: UndoStep) => {
      undoStack.current = [...undoStack.current.slice(-19), step];
      lastActive = databaseId;
    },
    [databaseId],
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

  const updateRow = useCallback(
    (rowId: string, patch: { title?: string; props?: Props }) => {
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
      if (patch.title !== undefined) jobs.push({ key: `row:${rowId}:title`, label: `Naam van ${title}`, run: () => updateDatabaseRow(rowId, { title: patch.title }) });
      for (const [k, v] of Object.entries(patch.props ?? {})) {
        const name = dataRef.current?.schema.properties.find((p) => p.id === k)?.name ?? "Veld";
        jobs.push({ key: `row:${rowId}:p:${k}`, label: `${name} van ${title}`, run: () => updateDatabaseRow(rowId, { props: { [k]: v } }) });
      }
      if (!shouldQueue()) supersede(jobs.map((j) => j.key));
      return run(() => updateDatabaseRow(rowId, patch), jobs);
    },
    [run],
  );

  const addRow = useCallback(
    async (input: { title?: string; props?: Props }) => {
      const row = await run(() => addDatabaseRow(databaseId, input));
      if (row)
        setData((d) => {
          if (!d) return d;
          const rows = [...d.rows, row as Row];
          const self = d.related[d.id];
          return self ? { ...d, rows, related: { ...d.related, [d.id]: { ...self, rows } } } : { ...d, rows };
        });
      return row as Row | undefined;
    },
    [databaseId, run],
  );

  const removeRow = useCallback(
    (rowId: string) => {
      setData((d) => {
        if (!d) return d;
        const rows = d.rows.filter((r) => r.id !== rowId);
        const self = d.related[d.id];
        return self ? { ...d, rows, related: { ...d.related, [d.id]: { ...self, rows } } } : { ...d, rows };
      });
      pushUndo({ label: "Item teruggezet", run: async () => { await restoreDatabaseRow(rowId); await reload(true); } });
      const title = dataRef.current?.rows.find((r) => r.id === rowId)?.title || "Naamloos";
      return run(() => deleteDatabaseRow(rowId), [{ key: `row:${rowId}:delete`, label: `${title} verwijderen`, run: () => deleteDatabaseRow(rowId) }]);
    },
    [run, pushUndo, reload],
  );

  const moveRow = useCallback(
    (rowId: string, beforeRowId: string | null) => {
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
      return run(() => moveDatabaseRow(rowId, beforeRowId), [{ key: `row:${rowId}:move`, label: `${title} verplaatsen`, run: () => moveDatabaseRow(rowId, beforeRowId) }]);
    },
    [run],
  );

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
        pushUndo({
          label: opts.undoLabel ?? "Wijziging teruggedraaid",
          run: async () => {
            const fresh = await getDatabaseSchema(databaseId);
            const r = await saveDatabaseSchema(databaseId, base, fresh);
            if (!r.ok) throw new Error(r.error);
            await reload(true);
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
    [databaseId, run, data, pushUndo, reload],
  );

  /** De laatste stap terugdraaien. Geeft de beschrijving terug, of null als er niets terug te draaien is. */
  const undo = useCallback(async () => {
    const step = undoStack.current.pop();
    if (!step) return null;
    try {
      await step.run();
      return step.label;
    } catch {
      setError("Terugdraaien is niet gelukt. Ik heb het bord opnieuw geladen.");
      await reload(true);
      return null;
    }
  }, [reload]);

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

  // Stabiel bij lokaal zoeken, selecteren en in- of uitklappen. Anders verandert ook de context van elke cel.
  return useMemo(
    () => ({ data, error, setError, reload, updateRow, addRow, removeRow, moveRow, saveSchema, createOption, undo, openGroup }),
    [data, error, reload, updateRow, addRow, removeRow, moveRow, saveSchema, createOption, undo, openGroup],
  );
}

export type DatabaseApi = ReturnType<typeof useDatabase>;

/** Staat de focus in iets waar Cmd+Z al iets anders betekent (tekstveld, keuzelijst, de editor)? */
function typingIn(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el?.closest) return false;
  return Boolean(el.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], .bn-editor, dialog[open]"));
}

/**
 * Cmd+Z (Mac) of Ctrl+Z: de laatste stap in deze database terugdraaien (weergave verwijderd, veld aangepast, rij
 * verwijderd). Alleen buiten tekstvelden en de editor, en alleen in de database die als laatste iets veranderde.
 */
export function useUndoShortcut(api: Pick<DatabaseApi, "undo">, databaseId: string, onUndone: (label: string) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z") return;
      if (typingIn(e.target) || !isLastActive(databaseId)) return;
      e.preventDefault();
      void api.undo().then((label) => label && onUndone(label));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [api, databaseId, onUndone]);
}
