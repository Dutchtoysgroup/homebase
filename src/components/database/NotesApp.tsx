"use client";

import Link from "next/link";
import { notesViewOf } from "@/lib/db-model";
import type { DatabaseData } from "@/lib/databases";
import { TickTickView } from "./TickTickView";
import { useDatabase, useUndoShortcut } from "./useDatabase";
import { showToast } from "@/components/Toast";

/** Het scherm Notities: de database laden (en bijhouden) en de TickTick-weergave over de hele hoogte tonen. */
export function NotesApp({ databaseId, initial, initialSelected }: { databaseId: string; initial: DatabaseData; initialSelected: string | null }) {
  const api = useDatabase(databaseId, initial);
  useUndoShortcut(api, databaseId, (label) => showToast(label));
  const data = api.data ?? initial;
  return (
    <>
      {api.error && (
        <p className="db-error notes-error" role="alert">
          {api.error} <button type="button" className="btn ghost small" onClick={() => api.setError(null)}>Sluiten</button>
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
        initialSelected={initialSelected}
      />
      <p className="notes-foot muted">
        <Link href={`/p/${databaseId}`}>{data.title || "Notities"} als database openen</Link> · N nieuwe notitie · / zoeken · ↑↓ wisselen · Esc terug
      </p>
    </>
  );
}
