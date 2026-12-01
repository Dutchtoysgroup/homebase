"use client";

import Link from "next/link";
import { useMemo } from "react";
import { notesViewOf } from "@/lib/db-model";
import type { DatabaseData } from "@/lib/databases";
import { TickTickView, type TodoSource } from "./TickTickView";
import { useDatabase, useUndoShortcut } from "./useDatabase";
import { showToast } from "@/components/Toast";

const EMPTY = "00000000-0000-0000-0000-000000000000";

/**
 * Het scherm Notities & taken: je notitiedatabase en (bij je eigen notities) je persoonlijke To Do laden en bijhouden,
 * en de TickTick-weergave over de hele hoogte tonen.
 */
export function NotesApp({
  databaseId,
  initial,
  todo: todoInitial,
  todoPreviews,
  initialSelected,
}: {
  databaseId: string;
  initial: DatabaseData;
  todo: DatabaseData | null;
  todoPreviews?: Record<string, string>;
  initialSelected: string | null;
}) {
  const api = useDatabase(databaseId, initial);
  // Hooks altijd in dezelfde volgorde: zonder To Do een lege, ongebruikte bron.
  const todoApi = useDatabase(todoInitial?.id ?? EMPTY, todoInitial ?? undefined, { enabled: Boolean(todoInitial) });
  useUndoShortcut(api, databaseId, (label) => showToast(label));
  const data = api.data ?? initial;
  const todoData = todoInitial ? (todoApi.data ?? todoInitial) : null;
  const todo: TodoSource | undefined = useMemo(
    () =>
      todoData
        ? { api: todoApi, databaseId: todoData.id, title: todoData.title || "To Do", schema: todoData.schema, rows: todoData.rows, editable: todoData.canEdit, schemaEditable: Boolean(todoData.canEditSchema) }
        : undefined,
    [todoData, todoApi],
  );
  const error = api.error ?? (todoInitial ? todoApi.error : null);
  return (
    <>
      {error && (
        <p className="db-error notes-error" role="alert">
          {error}{" "}
          <button type="button" className="btn ghost small" onClick={() => (api.setError(null), todoApi.setError(null))}>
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
        todo={todo}
        todoPreviews={todoPreviews}
        initialSelected={initialSelected}
      />
      <p className="notes-foot muted">
        <Link href={`/p/${databaseId}`}>{data.title || "Notities"} als database openen</Link> · N nieuw · T snel toevoegen (met !hoog of morgen) · / zoeken · ↑↓ wisselen · spatie afvinken · Esc terug
      </p>
    </>
  );
}
