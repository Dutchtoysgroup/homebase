"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  addDatabaseRow,
  deleteDatabaseRow,
  getDatabaseData,
  moveDatabaseRow,
  saveDatabaseSchema,
  addDatabaseOption,
  updateDatabaseRow,
  restoreDatabaseRow,
} from "@/app/actions";
import { cleanValue, newId, type Color, type DbSchema, type Option, type Props, type Row } from "@/lib/db-model";
import type { DatabaseData } from "@/lib/databases";

/** Seintje dat er buiten dit scherm een rij is gewijzigd (bijvoorbeeld in het itempaneel). */
export const ROWS_CHANGED = "homebase:rows-changed";
export const announceRowsChanged = () => window.dispatchEvent(new Event(ROWS_CHANGED));

const OPTION_COLORS: Color[] = ["blue", "green", "orange", "pink", "purple", "yellow", "red", "brown", "gray"];
const REFRESH_MS = 15_000;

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
 */
/** `enabled: false`: niets laden of bijhouden (een bron die er niet is, zoals een ontbrekende To Do). */
export function useDatabase(databaseId: string, initial?: DatabaseData, opts: { enabled?: boolean } = {}) {
  const enabled = opts.enabled !== false;
  const [data, setData] = useState<DatabaseData | null>(initial ?? null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(0);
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
    try {
      const fresh = await getDatabaseData(databaseId);
      if (force || inFlight.current === 0) setData(fresh);
      setError(null);
    } catch {
      setError("Deze database kon niet geladen worden. Misschien heb je er geen toegang (meer) toe.");
    }
  }, [databaseId]);

  useEffect(() => {
    if (!enabled) return;
    if (!initial) void reload();
    const refresh = () => {
      if (document.visibilityState === "visible" && inFlight.current === 0) void reload();
    };
    const t = setInterval(refresh, REFRESH_MS);
    window.addEventListener("focus", refresh);
    // Het itempaneel (of een ander scherm) meldt dat er een rij is gewijzigd: meteen opnieuw ophalen.
    window.addEventListener(ROWS_CHANGED, refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(ROWS_CHANGED, refresh);
    };
  }, [reload, initial, enabled]);

  const run = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
      inFlight.current++;
      try {
        return await fn();
      } catch {
        setError("Opslaan is niet gelukt. Ik heb de database opnieuw geladen; probeer het nog eens.");
        inFlight.current = 0;
        await reload();
        return undefined;
      } finally {
        inFlight.current = Math.max(0, inFlight.current - 1);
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
        return { ...d, rows };
      });
      return run(() => updateDatabaseRow(rowId, patch));
    },
    [run],
  );

  const addRow = useCallback(
    async (input: { title?: string; props?: Props }) => {
      const row = await run(() => addDatabaseRow(databaseId, input));
      if (row) setData((d) => (d ? { ...d, rows: [...d.rows, row as Row] } : d));
      return row as Row | undefined;
    },
    [databaseId, run],
  );

  const removeRow = useCallback(
    (rowId: string) => {
      setData((d) => (d ? { ...d, rows: d.rows.filter((r) => r.id !== rowId) } : d));
      pushUndo({ label: "Rij teruggezet", run: async () => { await restoreDatabaseRow(rowId); await reload(true); } });
      return run(() => deleteDatabaseRow(rowId));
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
        return { ...d, rows: rest };
      });
      return run(() => moveDatabaseRow(rowId, beforeRowId));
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
            const fresh = await getDatabaseData(databaseId);
            const r = await saveDatabaseSchema(databaseId, base, fresh.schema);
            if (!r.ok) throw new Error(r.error);
            await reload(true);
          },
        });
      }
      return run(async () => {
        let r = await saveDatabaseSchema(databaseId, next, base);
        if (!r.ok && r.conflict && opts.apply) {
          const fresh = await getDatabaseData(databaseId);
          r = await saveDatabaseSchema(databaseId, opts.apply(fresh.schema), fresh.schema);
        }
        if (!r.ok) {
          await reload(true);
          setError(r.conflict ? "Iemand anders paste deze database net aan. Ik heb hem opnieuw geladen; probeer het nog eens." : r.error);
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
      setError("Terugdraaien is niet gelukt. Ik heb de database opnieuw geladen.");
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

  return { data, error, setError, reload, updateRow, addRow, removeRow, moveRow, saveSchema, createOption, undo };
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
