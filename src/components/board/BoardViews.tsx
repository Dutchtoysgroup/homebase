"use client";

import { useMemo } from "react";
import { ClipboardList } from "lucide-react";
import { dayKey, newId, type DbSchema, type Property, type Row, type View } from "@/lib/db-model";
import type { DatabaseData } from "@/lib/databases";
import { type People } from "@/components/database/cells";
import { TimelineView } from "@/components/database/TimelineView";
import { FormView, defaultForm } from "@/components/database/FormView";
import { type DatabaseApi } from "@/components/database/useDatabase";

/** De andere weergaven van een bord: tijdlijn en formulier. */

/**
 * Tijdlijn van een bord: elk item een balk op de eerste datumkolom, gekleurd naar zijn groep. Een datumkolom met een
 * begin en eind geeft een balk over meerdere dagen.
 */
export function BoardTimeline({
  api,
  schema,
  rows,
  people,
  editable,
  readOnlyColumns,
  me,
  groupProp,
  newGroup,
  saved,
}: {
  api: DatabaseApi;
  schema: DbSchema;
  /** De opgeslagen tijdlijnweergave, als die er is: daarvan telt de gekozen datumkolom en het zoomniveau. */
  saved?: View | null;
  rows: Row[];
  people: People;
  editable: boolean;
  readOnlyColumns: Set<string>;
  me: string;
  groupProp: Property;
  newGroup: string | null;
}) {
  const dateCol =
    schema.properties.find((p) => p.id === saved?.dateProperty && p.type === "date" && p.level !== "subitem") ??
    schema.properties.find((p) => p.type === "date" && p.level !== "subitem") ??
    schema.properties.find((p) => p.type === "date");
  const ctx = useMemo(() => ({ today: dayKey(new Date()), me }), [me]);
  if (!dateCol) return <p className="muted empty-db">Voeg een kolom van het type Datum toe om de tijdlijn te gebruiken.</p>;
  const view: View = { id: "board-timeline", name: "Tijdlijn", type: "timeline", filters: [], sorts: [], dateProperty: dateCol.id, timelineScale: saved?.timelineScale ?? "week" };
  const colorOf = (r: Row) => groupProp.options?.find((o) => o.id === r.props[groupProp.id])?.color ?? "gray";
  return (
    <TimelineView
      api={api}
      schema={schema}
      view={view}
      rows={rows}
      people={people}
      editable={editable && !readOnlyColumns.has(dateCol.id)}
      ctx={ctx}
      colorOf={colorOf}
      newRowProps={newGroup ? { [groupProp.id]: newGroup } : {}}
    />
  );
}

/** Formulier van een bord (WorkForms in Monday): de formulierweergave van het tabblad, anders de eerste, zo nodig aangemaakt. */
export function BoardForm({ api, data, schema, rows, me, canEditSchema, current }: { api: DatabaseApi; data: DatabaseData; schema: DbSchema; rows: Row[]; me: string; canEditSchema: boolean; current?: View | null }) {
  // Een bord kan meer formulieren hebben: elk tabblad toont zijn eigen formulier.
  const view = (current?.type === "form" && schema.views.find((v) => v.id === current.id)) || schema.views.find((v) => v.type === "form");
  const ctx = useMemo(() => ({ today: dayKey(new Date()), me }), [me]);
  if (!view) {
    if (!canEditSchema) return <p className="muted empty-db">Dit bord heeft nog geen formulier.</p>;
    return (
      <div className="empty-db">
        <p className="muted">Met een formulier vullen collega&apos;s een nieuw item in zonder het bord te hoeven openen.</p>
        <button
          type="button"
          className="btn primary small"
          onClick={() =>
            void api.saveSchema({ ...schema, views: [...schema.views, { id: newId("v"), name: "Formulier", type: "form", filters: [], sorts: [], form: defaultForm(schema, data.title) }] })
          }
        >
          <ClipboardList aria-hidden /> Formulier maken
        </button>
      </div>
    );
  }
  return <FormView api={api} schema={schema} view={view} rows={rows} people={data.people} editable={data.canEdit} ctx={ctx} canManage={Boolean(data.canManage)} databaseTitle={data.title} />;
}
