"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { notesViewOf } from "@/lib/db-model";
import type { DatabaseData } from "@/lib/databases";
import { CALENDAR_LIST, TODO_LIST, type NoteItem } from "@/lib/notes-model";
import { getAssignedTasks, setShowAssigned } from "@/app/actions";
import { TickTickView, type AssignedSource, type TodoSource } from "./TickTickView";
import { useDatabase, useUndoShortcut, type DatabaseApi } from "./useDatabase";
import { showToast } from "@/components/Toast";

const EMPTY = "00000000-0000-0000-0000-000000000000";
const ASSIGNED_REFRESH_MS = 60_000;

/**
 * Het scherm Notities & taken: je Notities, (bij oudere werkplekken) je To Do en Kalender en taken, en de taken die je
 * op borden en in gedeelde databases zijn toegewezen. Alles wordt bijgehouden; de TickTick-weergave over de hele hoogte.
 */
export function NotesApp({
  databaseId,
  initial,
  todo: todoInitial,
  calendar: calendarInitial,
  extraPreviews,
  assigned: assignedInitial,
  showAssigned: showInitial,
  personal,
  initialSelected,
  initialList,
}: {
  databaseId: string;
  initial: DatabaseData;
  todo: DatabaseData | null;
  calendar: DatabaseData | null;
  extraPreviews?: Record<string, string>;
  assigned: NoteItem[];
  showAssigned: boolean;
  /** Je eigen Notities (dan horen To Do, Kalender en toegewezen taken erbij). */
  personal: boolean;
  initialSelected: string | null;
  initialList: string | null;
}) {
  const api = useDatabase(databaseId, initial);
  // Hooks altijd in dezelfde volgorde: zonder To Do of Kalender een lege, ongebruikte bron.
  const todoApi = useDatabase(todoInitial?.id ?? EMPTY, todoInitial ?? undefined, { enabled: Boolean(todoInitial) });
  const calendarApi = useDatabase(calendarInitial?.id ?? `${EMPTY.slice(0, -1)}1`, calendarInitial ?? undefined, { enabled: Boolean(calendarInitial) });
  useUndoShortcut(api, databaseId, (label) => showToast(label));
  const data = api.data ?? initial;

  const source = (listId: string, base: DatabaseData | null, a: DatabaseApi, fallback: string): TodoSource | null => {
    const d = base ? (a.data ?? base) : null;
    return d
      ? { listId, api: a, databaseId: d.id, title: d.title || fallback, schema: d.schema, rows: d.rows, editable: d.canEdit, schemaEditable: Boolean(d.canEditSchema), previews: extraPreviews }
      : null;
  };
  const todo = source(TODO_LIST, todoInitial, todoApi, "To Do");
  const calendar = source(CALENDAR_LIST, calendarInitial, calendarApi, "Kalender en taken");
  const sources = useMemo(() => [todo, calendar].filter((x): x is TodoSource => Boolean(x)), [todo?.rows, todo?.schema, calendar?.rows, calendar?.schema]); // eslint-disable-line react-hooks/exhaustive-deps

  // Toegewezen taken: van de server (ze staan in allerlei databases), elke minuut en bij terugkomen bijgewerkt.
  const [show, setShow] = useState(showInitial);
  const [assigned, setAssigned] = useState<NoteItem[]>(assignedInitial);
  const reloadAssigned = useCallback(async () => {
    try {
      setAssigned(await getAssignedTasks());
    } catch {
      /* volgende keer opnieuw */
    }
  }, []);
  useEffect(() => {
    if (!personal || !show) return;
    const refresh = () => document.visibilityState === "visible" && void reloadAssigned();
    const t = setInterval(refresh, ASSIGNED_REFRESH_MS);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", refresh);
    };
  }, [personal, show, reloadAssigned]);
  const onToggle = useCallback(
    async (on: boolean) => {
      setShow(on);
      try {
        await setShowAssigned(on);
        if (on) await reloadAssigned();
        showToast(on ? "Taken van borden staan nu ook hier" : "Taken van borden staan hier niet meer");
      } catch {
        setShow(!on);
        showToast("Opslaan is niet gelukt. Probeer het opnieuw.", { error: true });
      }
    },
    [reloadAssigned],
  );
  const assignedSource: AssignedSource | undefined = personal ? { show, items: assigned, previews: extraPreviews, reload: reloadAssigned, onToggle } : undefined;

  const error = api.error ?? (todoInitial ? todoApi.error : null) ?? (calendarInitial ? calendarApi.error : null);
  return (
    <>
      {error && (
        <p className="db-error notes-error" role="alert">
          {error}{" "}
          <button type="button" className="btn ghost small" onClick={() => (api.setError(null), todoApi.setError(null), calendarApi.setError(null))}>
            Sluiten
          </button>
        </p>
      )}
      <TickTickView
        mode="full"
        api={api}
        databaseId={databaseId}
        databaseTitle={data.title}
        schema={data.schema}
        view={notesViewOf(data.schema)}
        rows={data.rows}
        editable={data.canEdit}
        schemaEditable={Boolean(data.canEditSchema)}
        previews={data.previews}
        sources={sources}
        assigned={assignedSource}
        initialSelected={initialSelected}
        initialList={initialList}
      />
      <p className="notes-foot muted">
        <Link href={`/p/${databaseId}`}>{data.title || "Notities"} als database openen</Link> · N nieuw · T snel toevoegen (met !hoog, morgen of elke maandag) · / zoeken · ↑↓ wisselen · spatie afvinken · Esc terug
      </p>
    </>
  );
}
