"use client";

import dynamic from "next/dynamic";
import { TableSkeleton } from "@/components/Skeletons";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { filterPageRows, type PageFilter } from "@/lib/page-filter";
import { applyView, dayKey, defaultsFromView, matches, type Color, type Context, type Row } from "@/lib/db-model";
import { computeRows } from "@/lib/db-compute";
import type { InitialBoard } from "@/lib/board-transfer";
import { AddViewButton, ViewSettings } from "./menus";
import { handleUndoKey, undoStep, useDatabase, useUndoShortcut } from "./useDatabase";
import { showToast } from "@/components/Toast";
import type { DbSchema, View } from "@/lib/db-model";
import { DbExtProvider, type DbExt } from "./context";
import { BoardView, CalendarView, GalleryView, ListView, TableView } from "./views";
import { TemplateMenu } from "./TemplateMenu";

const TimelineView = dynamic(() => import("./TimelineView").then((m) => m.TimelineView), {
  loading: () => <TableSkeleton rows={4} />,
});
const FormView = dynamic(() => import("./FormView").then((m) => m.FormView), {
  loading: () => <TableSkeleton rows={3} />,
});
const TickTickView = dynamic(() => import("./TickTickView").then((m) => m.TickTickView), {
  loading: () => <TableSkeleton rows={4} />,
});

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
  pageFilter,
}: {
  databaseId: string;
  initial?: InitialBoard;
  inline?: boolean;
  initialViewId?: string;
  me: string;
  /** De gedeelde filters uit de kopregel van de pagina (4.8 punt 4), als deze database een blok op een pagina is. */
  pageFilter?: PageFilter;
}) {
  const api = useDatabase(databaseId, initial, { undoAll: true });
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
  useUndoShortcut(api, databaseId, (label) => showToast(label));

  // Bestaat de gekozen weergave niet meer (verwijderd, of het opslaan van een kopie mislukte), kies dan zichtbaar de
  // eerste. Anders lijkt een andere weergave de gekozen weergave, en raakt "verwijderen" de verkeerde.
  useEffect(() => {
    if (!data || !viewId || data.schema.views.some((v) => v.id === viewId)) return;
    setViewId(data.schema.views[0]?.id);
    try {
      localStorage.removeItem(VIEW_KEY(databaseId));
    } catch {
      /* geen opslag beschikbaar */
    }
  }, [data, viewId, databaseId]);
  const view = data?.schema.views.find((v) => v.id === viewId) ?? data?.schema.views[0];
  // Uitgerekende velden (formules, samentellingen, relaties, gemaakt/bewerkt) opnieuw bij elke wijziging, ook optimistisch.
  const computed = useMemo(
    () => (data ? computeRows(data.rows, data.schema, { people: Object.fromEntries(data.people.map((p) => [p.id, p.name])), related: data.related ?? {} }) : null),
    [data],
  );
  // Sorteren op personen en relaties gaat op naam en titel: daarvoor de namen van collega's en de gekoppelde rijen.
  const rows = useMemo(
    () =>
      computed && data && view
        ? applyView(pageFilter ? filterPageRows(computed.rows, data.schema, databaseId, pageFilter) : computed.rows, view, data.schema, { ...ctx, people: Object.fromEntries(data.people.map((p) => [p.id, p.name])), related: data.related ?? {} })
        : [],
    [computed, data, view, ctx, pageFilter, databaseId],
  );
  const ext: DbExt = useMemo(
    () => ({
      databaseId,
      related: data?.related ?? {},
      errors: computed?.errors ?? {},
      schemaEditable: Boolean(data?.canEditSchema ?? data?.canEdit),
      commentCounts: data?.commentCounts,
      time: data?.time,
      reload: () => void api.reload(true),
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

  // Weergaven toevoegen, dupliceren, verwijderen en terugzetten: bij een conflict dezelfde stap op de nieuwste versie.
  const insertAfter = (views: View[], afterId: string | null, v: View) => {
    if (views.some((x) => x.id === v.id)) return views;
    const i = afterId ? views.findIndex((x) => x.id === afterId) : -1;
    return i < 0 ? [...views, v] : [...views.slice(0, i + 1), v, ...views.slice(i + 1)];
  };
  const addView = (v: View, afterId: string | null, label: string) => {
    void api.saveSchema({ ...data.schema, views: insertAfter(data.schema.views, afterId, v) }, {
      apply: (fresh: DbSchema) => ({ ...fresh, views: insertAfter(fresh.views, afterId, v) }),
      undoLabel: label,
    });
    choose(v.id);
  };
  const deleteView = (v: View) => {
    if (data.schema.views.length < 2) return;
    const i = data.schema.views.findIndex((x) => x.id === v.id);
    const without = (views: View[]) => (views.length > 1 ? views.filter((x) => x.id !== v.id) : views);
    const { stepId } = api.batch(null, () =>
      void api.saveSchema({ ...data.schema, views: without(data.schema.views) }, {
        apply: (fresh: DbSchema) => ({ ...fresh, views: without(fresh.views) }),
        undoLabel: `Weergave "${v.name}" teruggezet`,
      }),
    );
    setViewId(data.schema.views[i === 0 ? 1 : 0]?.id);
    // Precies deze stap terug, ook als er intussen iets anders op de stapel kwam.
    showToast(`Weergave "${v.name}" verwijderd`, { action: { label: "Ongedaan maken", run: () => undoStep(api, stepId, true) } });
  };
  return (
    <DbExtProvider value={ext}>
    <div
      className={"db" + (inline ? " db-inline" : "")}
      contentEditable={false}
      // In de editor: toetsen en plakken niet laten doorlopen naar de editor eromheen.
      // Ctrl+Z met de focus in de tabel: de laatste stap van deze tabel terug.
      onKeyDown={(e) => {
        handleUndoKey(e, api);
        e.stopPropagation();
      }}
      onPaste={(e) => e.stopPropagation()}
      onCopy={(e) => e.stopPropagation()}
      onCut={(e) => e.stopPropagation()}
    >
      {inline && view.type !== "ticktick" && (
        <div className="db-inline-title">
          <Link href={`/p/${databaseId}`}>{data.title || "Naamloos bord"}</Link>
        </div>
      )}
      {/* Notitieblok op een pagina: eigen kop, zonder tabbladen en instellingen. */}
      <div className="db-bar" hidden={inline && view.type === "ticktick"}>
        <div className="tabs" role="tablist" aria-label="Weergaven">
          {data.schema.views.map((v) => (
            <button key={v.id} type="button" role="tab" aria-selected={v.id === view.id} className="tab" onClick={() => choose(v.id)}>
              {v.name}
            </button>
          ))}
          {ext.schemaEditable && (
            <AddViewButton
              schema={data.schema}
              databaseTitle={data.title}
              onAdd={(s, id) => {
                const v = s.views.find((x) => x.id === id);
                if (v) addView(v, null, `Weergave "${v.name}" weggehaald`);
              }}
            />
          )}
        </div>
        <span className="muted db-count">{rows.length} {rows.length === 1 ? "item" : "items"}</span>
        <TemplateMenu databaseId={databaseId} schema={data.schema} canEdit={data.canEdit} schemaEditable={ext.schemaEditable} extra={defaultsFromView(view, data.schema, ctx)} onChanged={() => void api.reload(true)} />
        {data.schema.locked && <span className="tag neutral" title="Kolommen en weergaven kan alleen iemand met volledige toegang aanpassen">Vergrendeld</span>}
        {data.canEdit && (
          <ViewSettings
            schema={data.schema}
            view={view}
            people={data.people}
            databaseId={databaseId}
            schemaEditable={ext.schemaEditable}
            databaseTitle={data.title}
            canManage={Boolean(data.canManage)}
            onSave={api.saveSchema}
            onDuplicate={(s: typeof data.schema, id: string) => {
              const v = s.views.find((x) => x.id === id);
              if (v) addView(v, view.id, `Kopie "${v.name}" weggehaald`);
            }}
            onDeleteView={deleteView}
            onRestoreView={(v: View) => addView(v, null, `Weergave "${v.name}" weer verwijderd`)}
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
      {view.type === "timeline" && <TimelineView {...props} />}
      {view.type === "form" && <FormView {...props} canManage={Boolean(data.canManage)} databaseTitle={data.title} />}
      {view.type === "list" && <ListView {...props} />}
      {view.type === "gallery" && <GalleryView {...props} />}
      {view.type === "ticktick" && (
        <TickTickView
          mode={inline ? "widget" : "page"}
          api={api}
          databaseId={databaseId}
          databaseTitle={data.title}
          schema={data.schema}
          view={view}
          rows={rows}
          editable={data.canEdit}
          schemaEditable={ext.schemaEditable}
          previews={data.previews}
        />
      )}
    </div>
    </DbExtProvider>
  );
}
