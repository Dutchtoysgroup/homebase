"use client";

import { useEffect, useMemo, useState } from "react";
import { ChartGantt, ClipboardList, Lock, Plus, Search, Table2, UserRound, Zap } from "lucide-react";
import { COLORS, columnFits, newId, startSubitems, subitemProperty, subitemsOf, type Option, type Row } from "@/lib/db-model";
import { computeRows } from "@/lib/db-compute";
import type { DatabaseData } from "@/lib/databases";
import { TableSkeleton } from "@/components/Skeletons";
import { DbExtProvider, type DbExt } from "@/components/database/context";
import { TemplateMenu } from "@/components/database/TemplateMenu";
import { useDatabase, useUndoShortcut } from "@/components/database/useDatabase";
import { RulesDialog, type RuleTarget } from "./RulesDialog";
import { AutomationsDialog } from "./AutomationsDialog";
import { showToast } from "@/components/Toast";
import { restoreDatabaseRow } from "@/app/actions";
import { t } from "@/lib/teksten";
import { BoardForm, BoardTimeline } from "./BoardViews";
import { Group } from "./Group";

/**
 * Een bord in de stijl van Monday: groepen onder elkaar, items als regels, kolommen die je direct invult.
 * Wat je niet mag zien, stuurt de server niet mee; wat je niet mag aanpassen, staat hier op slot.
 */

const COLLAPSED_KEY = (id: string) => `homebase:bord:dicht:${id}`;
const WIDTHS_KEY = (id: string) => `homebase:bord:breedtes:${id}`;

export function BoardView({ databaseId, initial, me }: { databaseId: string; initial: DatabaseData; me: string }) {
  const api = useDatabase(databaseId, initial, { lazyArchive: true });
  const { data, error } = api;
  const [query, setQuery] = useState("");
  const [mine, setMine] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [rules, setRules] = useState<RuleTarget | null>(null);
  const [automations, setAutomations] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  /** Archiefgroepen staan standaard dicht; deze heb je in dit bezoek opengeklapt (R5). */
  const [openArchive, setOpenArchive] = useState<Set<string>>(new Set());
  /** Hoofdtabel of tijdlijn, zoals de weergaven bovenaan een bord in Monday. Onthouden per bord, per browser. */
  const [layout, setLayoutState] = useState<"table" | "timeline" | "form">("table");
  const setLayout = (l: "table" | "timeline" | "form") => {
    setLayoutState(l);
    try {
      localStorage.setItem(`hb-board-layout-${databaseId}`, l);
    } catch {
      /* geen opslag */
    }
  };
  useEffect(() => {
    try {
      const stored = localStorage.getItem(`hb-board-layout-${databaseId}`);
      if (stored === "timeline" || stored === "form") setLayoutState(stored);
    } catch {
      /* geen opslag */
    }
  }, [databaseId]);
  useUndoShortcut(api, databaseId, (label) => showToast(label));

  /**
   * Kolombreedtes (R20). Wie het bord mag inrichten, slaat ze op in het bord (voor iedereen); anderen houden hun
   * eigen breedtes in deze browser.
   */
  const [ownWidths, setOwnWidths] = useState<Record<string, number>>({});
  useEffect(() => {
    try {
      setOwnWidths(JSON.parse(localStorage.getItem(WIDTHS_KEY(databaseId)) ?? "{}"));
    } catch {
      /* geen opslag */
    }
  }, [databaseId]);
  const resizeColumn = (key: string, width: number | null) => {
    const schema = data?.schema;
    if (!schema?.board) return;
    const merge = (w: Record<string, number> | undefined) => {
      const next = { ...(w ?? {}) };
      if (width === null) delete next[key];
      else next[key] = Math.round(Math.max(60, Math.min(800, width)));
      return next;
    };
    if (data?.canEditSchema) {
      const withWidths = (s: typeof schema) => (s.board ? { ...s, board: { ...s.board, widths: merge(s.board.widths) } } : s);
      void api.saveSchema(withWidths(schema), { apply: withWidths, noUndo: true });
      return;
    }
    setOwnWidths((cur) => {
      const next = merge(cur);
      try {
        localStorage.setItem(WIDTHS_KEY(databaseId), JSON.stringify(next));
      } catch {
        /* geen opslag */
      }
      return next;
    });
  };

  useEffect(() => {
    try {
      setCollapsed(new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY(databaseId)) ?? "[]")));
    } catch {
      /* geen opslag */
    }
  }, [databaseId]);
  const toggleCollapsed = (id: string) =>
    setCollapsed((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(COLLAPSED_KEY(databaseId), JSON.stringify([...next]));
      } catch {
        /* geen opslag */
      }
      return next;
    });

  const people = useMemo(() => Object.fromEntries((data?.people ?? []).map((p) => [p.id, p.name])), [data?.people]);
  const computed = useMemo(() => (data ? computeRows(data.rows, data.schema, { people, related: data.related ?? {} }) : null), [data, people]);
  const ext: DbExt = useMemo(
    () => ({ databaseId, related: data?.related ?? {}, errors: computed?.errors ?? {}, colorOf: () => null, schemaEditable: Boolean(data?.canEditSchema), commentCounts: data?.commentCounts, time: data?.time, reload: () => void api.reload(true) }),
    [databaseId, data, computed],
  );

  if (!data || !computed || !data.schema.board) {
    return <div className="mb">{error ? <p className="db-error">{error}</p> : <TableSkeleton rows={5} />}</div>;
  }

  const schema = data.schema;
  const groupProp = schema.properties.find((p) => p.id === schema.board!.groupProperty)!;
  const subProp = subitemProperty(schema, databaseId);
  const allColumns = schema.properties.filter((p) => p.id !== groupProp.id && p.id !== subProp?.id);
  // Items en subitems hebben elk hun eigen kolommen (een kolom zonder niveau hoort bij allebei).
  const columns = allColumns.filter((p) => columnFits(p, false));
  const subColumns = allColumns.filter((p) => columnFits(p, true));
  const subitems = subitemsOf(computed.rows, subProp);
  const isSubitem = new Set([...subitems.values()].flat().map((r) => r.id));
  const access: NonNullable<DatabaseData["board"]> = data.board ?? { manage: data.canManage, readOnlyColumns: [], readOnlyGroups: [], lockedColumns: [], lockedGroups: [], buttons: [], automationCount: 0 };
  const roCols = new Set(access.readOnlyColumns);
  const roGroups = new Set(access.readOnlyGroups);
  const lockedCols = new Set(access.manage ? (access.rules ?? []).filter((r) => r.targetType === "column").map((r) => r.targetId) : access.lockedColumns);
  const lockedGroups = new Set(access.manage ? (access.rules ?? []).filter((r) => r.targetType === "group").map((r) => r.targetId) : access.lockedGroups);
  const personCols = allColumns.filter((c) => c.type === "person");
  const isMine = (r: Row) => personCols.some((c) => ((r.props[c.id] as string[] | null) ?? []).includes(me));

  const q = query.trim().toLowerCase();
  const visible = computed.rows.filter(
    (r) =>
      !isSubitem.has(r.id) &&
      (!q || r.title.toLowerCase().includes(q)) &&
      // "Alleen mijn items": ook een item waarvan jij eigenaar bent van een subitem.
      (!mine || isMine(r) || (subitems.get(r.id) ?? []).some(isMine)),
  );
  const groups = groupProp.options ?? [];
  // Dichte archiefgroepen tellen mee, behalve als je zoekt of filtert (die items zijn dan niet doorzocht).
  const itemCount = visible.length + (q || mine ? 0 : Object.values(access.archived ?? {}).reduce((n, c) => n + c, 0));
  const orphans = visible.filter((r) => !groups.some((g) => g.id === r.props[groupProp.id]));
  const firstEditableGroup = groups.find((g) => !roGroups.has(g.id));

  const saveGroups = (options: Option[]) =>
    api.saveSchema({ ...schema, properties: schema.properties.map((p) => (p.id === groupProp.id ? { ...p, options } : p)) });

  const addGroup = () => {
    const used = new Set(groups.map((g) => g.color));
    const color = COLORS.find((c) => !used.has(c) && c !== "gray") ?? "blue";
    void saveGroups([{ id: newId("o"), name: "Nieuwe groep", color }, ...groups]);
  };

  const onExpand = (rowId: string) =>
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  /** Subitem toevoegen. De eerste keer maakt dat het verborgen veld "Hoofditem" aan (een relatie naar dit bord). */
  const onAddSubitem = async (parent: Row, title: string) => {
    let prop = subProp;
    if (!prop) {
      // De eerste keer: subitems krijgen hun eigen kolommen (Eigenaar, Status, Deadline), zoals in Monday.
      const started = startSubitems(schema, databaseId);
      prop = started.prop;
      const r = await api.saveSchema(started.schema, { undoLabel: "Subitems weggehaald" });
      if (!r || !r.ok) return;
    }
    await api.addRow({ title, props: { [prop.id]: [parent.id], [groupProp.id]: parent.props[groupProp.id] ?? null } });
  };
  /** Een item weg = zijn subitems ook weg, zoals in Monday. */
  const onDelete = (row: Row) => {
    for (const c of subitems.get(row.id) ?? []) void api.removeRow(c.id);
    void api.removeRow(row.id);
    showToast(`"${row.title || "Naamloos"}" verwijderd`, { action: { label: "Ongedaan maken", run: () => void api.undo().then((l) => l && showToast(l)) } });
  };

  const shared = { api, schema, columns, subColumns, hasSubitems: Boolean(subProp), people: data.people, roCols, lockedCols, manage: access.manage, onRules: setRules, buttons: access.buttons, subitems, expanded, onExpand, onAddSubitem, onDelete, widths: { ...(schema.board?.widths ?? {}), ...ownWidths }, onResize: resizeColumn };

  return (
    <DbExtProvider value={ext}>
      <div className="mb" onKeyDown={(e) => e.stopPropagation()}>
        <div className="mb-toolbar">
          <div className="segmented" role="tablist" aria-label="Weergave van het bord">
            <button type="button" role="tab" aria-selected={layout === "table"} className={"btn ghost small" + (layout === "table" ? " active" : "")} onClick={() => setLayout("table")}>
              <Table2 aria-hidden /> Hoofdtabel
            </button>
            <button type="button" role="tab" aria-selected={layout === "timeline"} className={"btn ghost small" + (layout === "timeline" ? " active" : "")} onClick={() => setLayout("timeline")}>
              <ChartGantt aria-hidden /> Tijdlijn
            </button>
            <button type="button" role="tab" aria-selected={layout === "form"} className={"btn ghost small" + (layout === "form" ? " active" : "")} onClick={() => setLayout("form")}>
              <ClipboardList aria-hidden /> Formulier
            </button>
          </div>
          {data.canEdit && firstEditableGroup && (
            <button type="button" className="btn primary small" onClick={() => void api.addRow({ title: "Nieuw item", props: { [groupProp.id]: firstEditableGroup.id } })}>
              <Plus aria-hidden /> Nieuw item
            </button>
          )}
          <label className="mb-search">
            <Search aria-hidden />
            <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" placeholder="Zoeken" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Items zoeken" />
          </label>
          {personCols.length > 0 && (
            <button type="button" className={"btn ghost small" + (mine ? " active" : "")} aria-pressed={mine} onClick={() => setMine((m) => !m)}>
              <UserRound aria-hidden /> Mijn items
            </button>
          )}
          <span className="spacer" />
          <TemplateMenu databaseId={databaseId} schema={schema} canEdit={data.canEdit} schemaEditable={Boolean(data.canEditSchema)} extra={firstEditableGroup ? { [groupProp.id]: firstEditableGroup.id } : {}} onChanged={() => void api.reload(true)} />
          <button type="button" className="btn ghost small" onClick={() => setAutomations(true)}>
            <Zap aria-hidden /> Automatiseringen{access.automationCount ? ` (${access.automationCount})` : ""}
          </button>
          <span className="muted db-count">{itemCount} {itemCount === 1 ? "item" : "items"}</span>
          {!access.manage && (lockedCols.size > 0 || lockedGroups.size > 0) && (
            <span className="tag neutral" title="Op sommige kolommen of groepen staan rechten. Wie volledige toegang tot het bord heeft, beheert die.">
              <Lock aria-hidden /> Afgeschermd
            </span>
          )}
        </div>
        {error && (
          <p className="db-error" role="alert">
            {error} <button type="button" className="btn ghost small" onClick={() => api.setError(null)}>Sluiten</button>
          </p>
        )}

        {layout === "timeline" && (
          <BoardTimeline
            api={api}
            schema={schema}
            rows={visible}
            people={data.people}
            editable={data.canEdit}
            readOnlyColumns={roCols}
            me={me}
            groupProp={groupProp}
            newGroup={firstEditableGroup?.id ?? null}
          />
        )}
        {layout === "form" && (
          <BoardForm api={api} data={data} schema={schema} rows={visible} me={me} canEditSchema={Boolean(data.canEditSchema)} />
        )}
        {layout === "table" && groups.map((g) => (
          <Group
            key={g.id}
            {...shared}
            group={g}
            groupProp={groupProp}
            rows={visible.filter((r) => r.props[groupProp.id] === g.id)}
            archived={access.archived?.[g.id]}
            allGroups={groups}
            editable={data.canEdit && !roGroups.has(g.id)}
            schemaEditable={data.canEditSchema && (access.manage || !lockedGroups.has(g.id))}
            locked={lockedGroups.has(g.id)}
            collapsed={g.archive ? !openArchive.has(g.id) : collapsed.has(g.id)}
            onToggle={() => {
              if (!g.archive) return toggleCollapsed(g.id);
              setOpenArchive((cur) => {
                const next = new Set(cur);
                if (next.has(g.id)) next.delete(g.id);
                else next.add(g.id);
                return next;
              });
              void api.openGroup(g.id);
            }}
            onSaveGroup={(patch) => saveGroups(groups.map((x) => (x.id === g.id ? { ...x, ...patch } : x)))}
            onDeleteGroup={async () => {
              // Een dichte archiefgroep: eerst de items ophalen, anders blijven ze achter zonder groep.
              const unloaded = access.archived?.[g.id] !== undefined ? await api.openGroup(g.id) : [];
              const ids = new Set([...computed.rows.filter((x) => x.props[groupProp.id] === g.id), ...unloaded].map((r) => r.id));
              for (const id of ids) void api.removeRow(id);
              const before = groups;
              await saveGroups(groups.filter((x) => x.id !== g.id));
              // R21: één klik terug, groep en items samen (niet stuk voor stuk uit de prullenbak).
              showToast(t("archief.groepVerwijderd", { groep: g.name, n: ids.size }), {
                action: {
                  label: t("ongedaan"),
                  run: () =>
                    void (async () => {
                      const cur = api.data?.schema ?? schema;
                      await api.saveSchema({ ...cur, properties: cur.properties.map((p) => (p.id === groupProp.id ? { ...p, options: before } : p)) }, { noUndo: true });
                      for (const id of ids) await restoreDatabaseRow(id);
                      await api.reload(true);
                    })(),
                },
              });
            }}
            canMoveTo={(id) => data.canEdit && !roGroups.has(id)}
          />
        ))}
        {layout === "table" && orphans.length > 0 && (
          <Group
            {...shared}
            group={{ id: "", name: "Zonder groep", color: "gray" }}
            groupProp={groupProp}
            rows={orphans}
            allGroups={groups}
            editable={data.canEdit}
            schemaEditable={false}
            locked={false}
            collapsed={collapsed.has("")}
            onToggle={() => toggleCollapsed("")}
            canMoveTo={(id) => data.canEdit && !roGroups.has(id)}
          />
        )}
        {layout === "table" && !groups.length && !orphans.length && <p className="muted empty-db">Dit bord heeft nog geen groepen.</p>}

        {layout === "table" && data.canEditSchema && (
          <button type="button" className="btn ghost mb-add-group" onClick={addGroup}>
            <Plus aria-hidden /> Nieuwe groep
          </button>
        )}

        {automations && (
          <AutomationsDialog
            boardId={databaseId}
            schema={schema}
            people={data.people}
            readOnlyColumns={roCols}
            onClose={() => setAutomations(false)}
            onChanged={() => void api.reload()}
          />
        )}
        {rules && <RulesDialog boardId={databaseId} target={rules} onClose={() => setRules(null)} onSaved={() => void api.reload()} />}
      </div>
    </DbExtProvider>
  );
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
