"use client";

import { TableSkeleton } from "@/components/Skeletons";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { applyView, dayKey, matches, type Color, type Context, type Row } from "@/lib/db-model";
import { computeRows } from "@/lib/db-compute";
import type { DatabaseData } from "@/lib/databases";
import { AddViewButton, ViewSettings } from "./menus";
import { useDatabase } from "./useDatabase";
import { DbExtProvider, type DbExt } from "./context";
import { BoardView, CalendarView, GalleryView, ListView, TableView } from "./views";

const VIEW_KEY = (id: string) => `homebase:view:${id}`;

/**
 * Een database met weergaven (R30–R34). Wordt gebruikt als volledige pagina en als blok midden op een pagina (R12).
 */
export function DatabaseView({
  databaseId,
  initial,
  inline = false,
  initialViewId,
  me,
}: {
  databaseId: string;
  initial?: DatabaseData;
  inline?: boolean;
  initialViewId?: string;
  me: string;
}) {
  const api = useDatabase(databaseId, initial);
  const { data, error } = api;
  const [viewId, setViewId] = useState<string | undefined>(initialViewId);

  useEffect(() => {
    if (initialViewId) return;
    // Een gedeelde link naar een weergave (?weergave=…) gaat voor; anders de laatst gekozen weergave.
    const fromLink = !inline ? new URLSearchParams(window.location.search).get("weergave") : null;
    if (fromLink) return setViewId(fromLink);
    try {
      const stored = localStorage.getItem(VIEW_KEY(databaseId));
      if (stored) setViewId(stored);
    } catch {
      /* geen opslag beschikbaar */
    }
  }, [databaseId, initialViewId, inline]);

  const ctx: Context = useMemo(() => ({ today: dayKey(new Date()), me }), [me]);
  const view = data?.schema.views.find((v) => v.id === viewId) ?? data?.schema.views[0];
  // Uitgerekende velden (formules, samentellingen, relaties, gemaakt/bewerkt) opnieuw bij elke wijziging, ook optimistisch.
  const computed = useMemo(
    () => (data ? computeRows(data.rows, data.schema, { people: Object.fromEntries(data.people.map((p) => [p.id, p.name])), related: data.related ?? {} }) : null),
    [data],
  );
  const rows = useMemo(() => (computed && data && view ? applyView(computed.rows, view, data.schema, ctx) : []), [computed, data, view, ctx]);
  const ext: DbExt = useMemo(
    () => ({
      databaseId,
      related: data?.related ?? {},
      errors: computed?.errors ?? {},
      schemaEditable: Boolean(data?.canEditSchema ?? data?.canEdit),
      colorOf: (row: Row): Color | null => {
        if (!data || !view?.colorRules?.length) return null;
        return view.colorRules.find((r) => matches(row, r, data.schema, ctx))?.color ?? null;
      },
    }),
    [databaseId, data, computed, view, ctx],
  );

  const choose = (id: string) => {
    setViewId(id);
    try {
      localStorage.setItem(VIEW_KEY(databaseId), id);
    } catch {
      /* geen opslag beschikbaar */
    }
  };

  if (!data || !view) {
    return (
      <div className={"db" + (inline ? " db-inline" : "")} contentEditable={false}>
        {error ? <p className="db-error">{error}</p> : <TableSkeleton rows={4} />}
      </div>
    );
  }

  const props = { api, schema: data.schema, view, rows, people: data.people, editable: data.canEdit, ctx };
  return (
    <DbExtProvider value={ext}>
    <div
      className={"db" + (inline ? " db-inline" : "")}
      contentEditable={false}
      // In de editor: toetsen en plakken niet laten doorlopen naar de editor eromheen.
      onKeyDown={(e) => e.stopPropagation()}
      onPaste={(e) => e.stopPropagation()}
      onCopy={(e) => e.stopPropagation()}
      onCut={(e) => e.stopPropagation()}
    >
      {inline && (
        <div className="db-inline-title">
          <Link href={`/p/${databaseId}`}>{data.title || "Naamloze database"}</Link>
        </div>
      )}
      <div className="db-bar">
        <div className="tabs" role="tablist" aria-label="Weergaven">
          {data.schema.views.map((v) => (
            <button key={v.id} type="button" role="tab" aria-selected={v.id === view.id} className="tab" onClick={() => choose(v.id)}>
              {v.name}
            </button>
          ))}
          {ext.schemaEditable && <AddViewButton schema={data.schema} onAdd={(s, id) => { void api.saveSchema(s); choose(id); }} />}
        </div>
        <span className="muted db-count">{rows.length} {rows.length === 1 ? "item" : "items"}</span>
        {data.schema.locked && <span className="tag neutral" title="Velden en weergaven kan alleen iemand met volledige toegang aanpassen">Vergrendeld</span>}
        {data.canEdit && (
          <ViewSettings
            schema={data.schema}
            view={view}
            people={data.people}
            databaseId={databaseId}
            schemaEditable={ext.schemaEditable}
            canManage={Boolean(data.canManage)}
            onSave={api.saveSchema}
            onDuplicate={(s: typeof data.schema, id: string) => { void api.saveSchema(s); choose(id); }}
            onRestored={() => void api.reload()}
          />
        )}
      </div>
      {error && (
        <p className="db-error" role="alert">
          {error} <button type="button" className="btn ghost small" onClick={() => api.setError(null)}>Sluiten</button>
        </p>
      )}
      {view.type === "table" && <TableView {...props} />}
      {view.type === "board" && <BoardView {...props} />}
      {view.type === "calendar" && <CalendarView {...props} />}
      {view.type === "list" && <ListView {...props} />}
      {view.type === "gallery" && <GalleryView {...props} />}
    </div>
    </DbExtProvider>
  );
}
