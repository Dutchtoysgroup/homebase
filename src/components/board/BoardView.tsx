"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import { ChartGantt, Check, ClipboardList, ListTree, ChevronDown, ChevronRight, GripVertical, Lock, MoreHorizontal, Pencil, Plus, Search, ShieldCheck, Table2, Trash2, UserRound, Zap } from "lucide-react";
import { COLORS, COLOR_LABELS, columnFits, dayKey, newId, startSubitems, subitemProperty, subitemsOf, type DbSchema, type Option, type Property, type PropertyType, type PropValue, type Row, type View } from "@/lib/db-model";
import { computeRows } from "@/lib/db-compute";
import type { DatabaseData } from "@/lib/databases";
import { TableSkeleton } from "@/components/Skeletons";
import { Cell, type People } from "@/components/database/cells";
import { DbExtProvider, useDbExt, type DbExt } from "@/components/database/context";
import { CommentCount } from "@/components/database/views";
import { TimelineView } from "@/components/database/TimelineView";
import { FormView, defaultForm } from "@/components/database/FormView";
import { TemplateMenu } from "@/components/database/TemplateMenu";
import { PropertyEditor, TYPE_ICONS } from "@/components/database/menus";
import { Popover } from "@/components/database/Popover";
import { useDatabase, useUndoShortcut, type DatabaseApi } from "@/components/database/useDatabase";
import { RulesDialog, type RuleTarget } from "./RulesDialog";
import { AutomationsDialog } from "./AutomationsDialog";
import { runButtonAction } from "@/app/actions";
import { showToast } from "@/components/Toast";

/**
 * Een bord in de stijl van Monday: groepen onder elkaar, items als regels, kolommen die je direct invult.
 * Wat je niet mag zien, stuurt de server niet mee; wat je niet mag aanpassen, staat hier op slot.
 */

const DRAG = "application/x-homebase-item";
const COLLAPSED_KEY = (id: string) => `homebase:bord:dicht:${id}`;

/** Kolomtypes die je op een bord toevoegt, in de volgorde van Monday. */
const COLUMN_TYPES: { type: PropertyType; label: string }[] = [
  { type: "status", label: "Status" },
  { type: "person", label: "Persoon" },
  { type: "date", label: "Datum" },
  { type: "text", label: "Tekst" },
  { type: "number", label: "Getal" },
  { type: "select", label: "Label" },
  { type: "checkbox", label: "Vinkje" },
  { type: "url", label: "Link" },
  { type: "email", label: "E-mail" },
  { type: "phone", label: "Telefoon" },
  { type: "files", label: "Bestanden" },
  { type: "timeTracking", label: "Tijdregistratie" },
];

function newColumn(type: PropertyType, label: string): Property {
  const base: Property = { id: newId("p"), name: label, type };
  if (type === "status")
    return {
      ...base,
      options: [
        { id: newId("o"), name: "Nog niet gestart", color: "gray", group: "todo" },
        { id: newId("o"), name: "Mee bezig", color: "orange", group: "doing" },
        { id: newId("o"), name: "Vastgelopen", color: "red", group: "doing" },
        { id: newId("o"), name: "Klaar", color: "green", group: "done" },
      ],
    };
  if (type === "select") return { ...base, options: [] };
  return base;
}

/** Een kolom toevoegen of weghalen, en de weergaven (voor de tabel elders) netjes meenemen. */
function withColumn(schema: DbSchema, col: Property): DbSchema {
  return {
    ...schema,
    properties: [...schema.properties, col],
    views: schema.views.map((v) => (v.visible ? { ...v, visible: [...v.visible, col.id] } : v)),
  };
}

export function BoardView({ databaseId, initial, me }: { databaseId: string; initial: DatabaseData; me: string }) {
  const api = useDatabase(databaseId, initial);
  const { data, error } = api;
  const [query, setQuery] = useState("");
  const [mine, setMine] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [rules, setRules] = useState<RuleTarget | null>(null);
  const [automations, setAutomations] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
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

  const shared = { api, schema, columns, subColumns, hasSubitems: Boolean(subProp), people: data.people, roCols, lockedCols, manage: access.manage, onRules: setRules, buttons: access.buttons, subitems, expanded, onExpand, onAddSubitem, onDelete };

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
          <span className="muted db-count">{visible.length} {visible.length === 1 ? "item" : "items"}</span>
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
            allGroups={groups}
            editable={data.canEdit && !roGroups.has(g.id)}
            schemaEditable={data.canEditSchema && (access.manage || !lockedGroups.has(g.id))}
            locked={lockedGroups.has(g.id)}
            collapsed={collapsed.has(g.id)}
            onToggle={() => toggleCollapsed(g.id)}
            onSaveGroup={(patch) => saveGroups(groups.map((x) => (x.id === g.id ? { ...x, ...patch } : x)))}
            onDeleteGroup={() => {
              for (const r of computed.rows.filter((x) => x.props[groupProp.id] === g.id)) void api.removeRow(r.id);
              void saveGroups(groups.filter((x) => x.id !== g.id));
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

// ---------------------------------------------------------------------------------------------
// Groep
// ---------------------------------------------------------------------------------------------

interface Shared {
  api: DatabaseApi;
  schema: DbSchema;
  columns: Property[];
  /** De kolommen van de subitems. */
  subColumns: Property[];
  /** Heeft dit bord subitems? Dan kies je per kolom of hij bij items, subitems of allebei hoort. */
  hasSubitems: boolean;
  people: People;
  roCols: Set<string>;
  lockedCols: Set<string>;
  manage: boolean;
  onRules: (t: RuleTarget) => void;
  buttons: { id: string; label: string }[];
  /** Subitems per hoofditem, en welke hoofditems uitgeklapt zijn. */
  subitems: Map<string, Row[]>;
  expanded: Set<string>;
  onExpand: (rowId: string) => void;
  onAddSubitem: (parent: Row, title: string) => Promise<void>;
  onDelete: (row: Row) => void;
}

function Group({
  api,
  schema,
  columns,
  subColumns,
  hasSubitems,
  people,
  roCols,
  lockedCols,
  manage,
  onRules,
  buttons,
  subitems,
  expanded,
  onExpand,
  onAddSubitem,
  onDelete,
  group,
  groupProp,
  rows,
  allGroups,
  editable,
  schemaEditable,
  locked,
  collapsed,
  onToggle,
  onSaveGroup,
  onDeleteGroup,
  canMoveTo,
}: Shared & {
  group: Option;
  groupProp: Property;
  rows: Row[];
  allGroups: Option[];
  editable: boolean;
  schemaEditable: boolean;
  locked: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onSaveGroup?: (patch: Partial<Option>) => void;
  onDeleteGroup?: () => void;
  canMoveTo: (groupId: string) => boolean;
}) {
  const [adding, setAdding] = useState("");
  const [over, setOver] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const colSpan = columns.length + 3;

  const drop = (e: React.DragEvent, beforeId: string | null) => {
    const id = e.dataTransfer.getData(DRAG);
    setOver(null);
    if (!id || !group.id || !canMoveTo(group.id)) return;
    e.preventDefault();
    const row = api.data?.rows.find((r) => r.id === id);
    if (!row) return;
    if (row.props[groupProp.id] !== group.id) void api.updateRow(id, { props: { [groupProp.id]: group.id } });
    if (beforeId !== id) void api.moveRow(id, beforeId);
  };
  const acceptsDrop = Boolean(group.id) && canMoveTo(group.id);

  return (
    <section className={`mb-group g-${group.color}`} aria-label={group.name}>
      <header className="mb-group-head">
        <button type="button" className="icon-btn" aria-expanded={!collapsed} aria-label={collapsed ? `${group.name} openklappen` : `${group.name} dichtklappen`} onClick={onToggle}>
          {collapsed ? <ChevronRight aria-hidden /> : <ChevronDown aria-hidden />}
        </button>
        {renaming ? (
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
            className="mb-group-input"
            autoFocus
            defaultValue={group.name}
            aria-label="Naam van de groep"
            onBlur={(e) => {
              setRenaming(false);
              const name = e.target.value.trim();
              if (name && name !== group.name) onSaveGroup?.({ name: name.slice(0, 100) });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") setRenaming(false);
            }}
          />
        ) : (
          <h2 className="mb-group-name" onDoubleClick={() => schemaEditable && onSaveGroup && setRenaming(true)}>
            {group.name || "Naamloze groep"}
          </h2>
        )}
        {locked && <Lock className="mb-lock" aria-label="Op deze groep staan rechten" />}
        {!editable && group.id && <span className="tag neutral">Alleen lezen</span>}
        <span className="muted mb-group-count">{rows.length} {rows.length === 1 ? "item" : "items"}</span>
        {(schemaEditable || manage) && onSaveGroup && (
          <Popover label={`Menu van ${group.name}`} triggerClassName="icon-btn" trigger={<MoreHorizontal aria-hidden />} width={240} onClose={() => setConfirmDelete(false)}>
            {(close) => (
              <div className="menu">
                {schemaEditable && (
                  <>
                    <button type="button" className="menu-item" onClick={() => { close(); setRenaming(true); }}>
                      <Pencil aria-hidden /> Naam wijzigen
                    </button>
                    <div className="mb-colors" role="group" aria-label="Kleur">
                      {COLORS.map((c) => (
                        <button key={c} type="button" className={`mb-swatch s-${c}`} aria-label={COLOR_LABELS[c]} aria-pressed={group.color === c} onClick={() => onSaveGroup({ color: c })}>
                          {group.color === c && <Check aria-hidden />}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {manage && (
                  <button type="button" className="menu-item" onClick={() => { close(); onRules({ targetType: "group", targetId: group.id, name: group.name }); }}>
                    <ShieldCheck aria-hidden /> Wie ziet deze groep?
                  </button>
                )}
                {schemaEditable && editable && onDeleteGroup && (
                  <button
                    type="button"
                    className="menu-item danger"
                    onClick={() => {
                      if (!confirmDelete && rows.length) return setConfirmDelete(true);
                      close();
                      onDeleteGroup();
                    }}
                  >
                    <Trash2 aria-hidden /> {confirmDelete ? `Ook ${rows.length} ${rows.length === 1 ? "item" : "items"} verwijderen?` : "Groep verwijderen"}
                  </button>
                )}
              </div>
            )}
          </Popover>
        )}
      </header>

      {!collapsed && (
        <div className="mb-scroll">
          <table className="mb-table">
            <colgroup>
              <col className="mb-c-handle" />
              <col className="mb-c-title" />
              {columns.map((c) => <col key={c.id} className={`mb-c-${c.type}`} />)}
              <col className="mb-c-add" />
            </colgroup>
            <thead>
              <tr>
                <th className="mb-edge" aria-hidden />
                <th className="mb-title-h">Item</th>
                {columns.map((c) => (
                  <th key={c.id}>
                    <ColumnHeader api={api} schema={schema} column={c} editable={Boolean(api.data?.canEditSchema) && (manage || !lockedCols.has(c.id))} locked={lockedCols.has(c.id)} readOnly={roCols.has(c.id)} manage={manage} onRules={onRules} hasSubitems={hasSubitems} />
                  </th>
                ))}
                <th className="mb-add-col">{api.data?.canEditSchema && <AddColumn api={api} schema={schema} level={hasSubitems ? "item" : undefined} />}</th>
              </tr>
            </thead>
            <tbody
              onDragOver={(e) => {
                if (acceptsDrop && e.dataTransfer.types.includes(DRAG)) e.preventDefault();
              }}
              onDrop={(e) => drop(e, null)}
            >
              {rows.map((row) => (
                <Fragment key={row.id}>
                <tr
                  className={over === row.id ? "mb-drop-before" : undefined}
                  onDragOver={(e) => {
                    if (!acceptsDrop || !e.dataTransfer.types.includes(DRAG)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setOver(row.id);
                  }}
                  onDragLeave={() => setOver((o) => (o === row.id ? null : o))}
                  onDrop={(e) => {
                    e.stopPropagation();
                    drop(e, row.id);
                  }}
                >
                  <td className="mb-edge">
                    {editable && (
                      <span
                        className="mb-handle"
                        draggable
                        title="Slepen om te verplaatsen"
                        onDragStart={(e) => {
                          e.dataTransfer.setData(DRAG, row.id);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                      >
                        <GripVertical aria-hidden />
                      </span>
                    )}
                  </td>
                  <td className="mb-title">
                    <div className="mb-title-wrap">
                      <SubitemToggle count={subitems.get(row.id)?.length ?? 0} open={expanded.has(row.id)} canAdd={editable} onClick={() => onExpand(row.id)} />
                      <ItemTitle row={row} editable={editable} onRename={(title) => void api.updateRow(row.id, { title })} />
                    </div>
                    <ItemMenu
                      row={row}
                      buttons={buttons}
                      onButton={async (b) => {
                        const r = await runButtonAction(b.id, row.id);
                        showToast(r.ok ? (r.ran ? `${b.label}: gedaan` : r.message) : r.error, { error: !r.ok || !r.ran });
                        void api.reload();
                      }}
                      groups={allGroups.filter((g) => g.id !== group.id && canMoveTo(g.id))}
                      editable={editable}
                      onMove={(gid) => void api.updateRow(row.id, { props: { [groupProp.id]: gid } })}
                      onDelete={() => onDelete(row)}
                    />
                  </td>
                  {columns.map((c) => (
                    <td key={c.id} className={`mb-cell mb-t-${c.type}`}>
                      <BoardCell
                        rowId={row.id}
                        column={c}
                        value={row.props[c.id] ?? null}
                        people={people}
                        editable={editable && !roCols.has(c.id)}
                        onChange={(value) => void api.updateRow(row.id, { props: { [c.id]: value } })}
                        onCreateOption={(name) => api.createOption(c.id, name)}
                      />
                    </td>
                  ))}
                  <td />
                </tr>
                {expanded.has(row.id) && (
                  <SubitemRows
                    parent={row}
                    rows={subitems.get(row.id) ?? []}
                    api={api}
                    schema={schema}
                    columns={subColumns}
                    people={people}
                    roCols={roCols}
                    lockedCols={lockedCols}
                    manage={manage}
                    onRules={onRules}
                    editable={editable}
                    colSpan={colSpan}
                    onAdd={(title) => onAddSubitem(row, title)}
                    onDelete={onDelete}
                  />
                )}
                </Fragment>
              ))}
              {editable && group.id && (
                <tr className="mb-add-row">
                  <td className="mb-edge" />
                  <td colSpan={colSpan - 1}>
                    <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
                      className="mb-add-input"
                      placeholder="+ Item toevoegen"
                      aria-label={`Item toevoegen aan ${group.name}`}
                      value={adding}
                      onChange={(e) => setAdding(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && adding.trim()) {
                          void api.addRow({ title: adding.trim(), props: { [groupProp.id]: group.id } });
                          setAdding("");
                        }
                        if (e.key === "Escape") setAdding("");
                      }}
                      onBlur={() => {
                        if (adding.trim()) void api.addRow({ title: adding.trim(), props: { [groupProp.id]: group.id } });
                        setAdding("");
                      }}
                    />
                  </td>
                </tr>
              )}
            </tbody>
            {rows.length > 0 && columns.some((c) => ["status", "select", "number"].includes(c.type) || (c.type === "date" && rows.some((r) => r.props[c.id]))) && (
              <tfoot>
                <tr>
                  <td className="mb-edge" />
                  <td />
                  {columns.map((c) => (
                    <td key={c.id}>
                      <Summary column={c} rows={rows} />
                    </td>
                  ))}
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------------------------

function ItemTitle({ row, editable, onRename }: { row: Row; editable: boolean; onRename: (t: string) => void }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
        className="cell-input"
        autoFocus
        defaultValue={row.title}
        aria-label="Naam van het item"
        onBlur={(e) => {
          setEditing(false);
          if (e.target.value !== row.title) onRename(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setEditing(false);
        }}
      />
    );
  }
  return (
    <span className="mb-title-inner">
      <Link href={`/p/${row.id}`} className="row-link" title="Openen (met notities en updates)">{row.title || "Naamloos"}</Link>
      <CommentCount rowId={row.id} />
      {editable && (
        <button type="button" className="icon-btn rename" aria-label={`${row.title || "Naamloos"} hernoemen`} onClick={() => setEditing(true)}>
          <Pencil aria-hidden />
        </button>
      )}
    </span>
  );
}

function ItemMenu({ row, groups, editable, buttons, onButton, onMove, onDelete }: { row: Row; groups: Option[]; editable: boolean; buttons: { id: string; label: string }[]; onButton: (b: { id: string; label: string }) => void; onMove: (groupId: string) => void; onDelete: () => void }) {
  if (!editable) return null;
  return (
    <Popover label={`Menu van ${row.title || "item"}`} triggerClassName="icon-btn mb-item-menu" trigger={<MoreHorizontal aria-hidden />} width={230}>
      {(close) => (
        <div className="menu">
          <Link href={`/p/${row.id}`} className="menu-item">Openen</Link>
          {buttons.map((b) => (
            <button key={b.id} type="button" className="menu-item mb-run" onClick={() => { close(); onButton(b); }}>
              <Zap aria-hidden /> {b.label}
            </button>
          ))}
          {groups.length > 0 && <p className="muted pop-note mb-menu-label">Verplaatsen naar</p>}
          {groups.map((g) => (
            <button key={g.id} type="button" className="menu-item" onClick={() => { close(); onMove(g.id); }}>
              <span className={`mb-dot s-${g.color}`} aria-hidden /> {g.name}
            </button>
          ))}
          <button type="button" className="menu-item danger" onClick={() => { close(); onDelete(); }}>
            <Trash2 aria-hidden /> Verwijderen
          </button>
        </div>
      )}
    </Popover>
  );
}

// ---------------------------------------------------------------------------------------------
// Cellen
// ---------------------------------------------------------------------------------------------

function BoardCell({ column, value, people, editable, onChange, onCreateOption, rowId }: { column: Property; value: PropValue; people: People; editable: boolean; onChange: (v: PropValue) => void; onCreateOption: (name: string) => Option | null; rowId?: string }) {
  const { schemaEditable } = useDbExt();
  if (column.type === "status" || column.type === "select") return <LabelCell column={column} value={value} editable={editable} onChange={onChange} />;
  if (column.type === "person") return <PeopleCell column={column} value={value} people={people} editable={editable} onChange={onChange} />;
  // Vergrendeld zonder volledige toegang (schemaEditable uit): geen nieuwe keuzes; de server weigert ze ook.
  return <Cell property={column} value={value} people={people} editable={editable} onChange={onChange} onCreateOption={schemaEditable ? onCreateOption : undefined} rowId={rowId} />;
}

/** Status of label als gekleurd vlak, zoals in Monday. */
function LabelCell({ column, value, editable, onChange }: { column: Property; value: PropValue; editable: boolean; onChange: (v: PropValue) => void }) {
  const option = column.options?.find((o) => o.id === value);
  const face = <span className={`mb-label s-${option?.color ?? "empty"}`}>{option?.name ?? ""}</span>;
  if (!editable) return <div className="mb-label-wrap">{face}</div>;
  return (
    <Popover label={`${column.name} kiezen`} triggerClassName="mb-label-wrap" trigger={face} width={220}>
      {(close) => (
        <div className="mb-label-pick">
          {(column.options ?? []).map((o) => (
            <button key={o.id} type="button" className={`mb-label s-${o.color}`} aria-pressed={o.id === value} onClick={() => { onChange(o.id); close(); }}>
              {o.name || "Naamloos"}
            </button>
          ))}
          {value && (
            <button type="button" className="mb-label s-empty mb-label-clear" onClick={() => { onChange(null); close(); }}>
              Leegmaken
            </button>
          )}
          {!column.options?.length && <p className="muted pop-note">Nog geen labels. Voeg ze toe via het kolommenu.</p>}
        </div>
      )}
    </Popover>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

function Avatars({ ids, people }: { ids: string[]; people: People }) {
  if (!ids.length) return <span className="mb-avatar empty" aria-label="Niemand"><UserRound aria-hidden /></span>;
  return (
    <span className="mb-avatars">
      {ids.slice(0, 3).map((id) => {
        const name = people.find((p) => p.id === id)?.name ?? "Onbekend";
        return <span key={id} className="mb-avatar" title={name}>{initials(name)}</span>;
      })}
      {ids.length > 3 && <span className="mb-avatar more">+{ids.length - 3}</span>}
    </span>
  );
}

function PeopleCell({ column, value, people, editable, onChange }: { column: Property; value: PropValue; people: People; editable: boolean; onChange: (v: PropValue) => void }) {
  const selected = (value as string[] | null) ?? [];
  const [q, setQ] = useState("");
  if (!editable) return <div className="mb-people"><Avatars ids={selected} people={people} /></div>;
  const list = people.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Popover label={`${column.name} kiezen`} triggerClassName="mb-people" trigger={<Avatars ids={selected} people={people} />} width={240} onClose={() => setQ("")}>
      <div className="pop-search"><Search aria-hidden /><input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" className="pop-input" placeholder="Zoek een collega" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
      <ul className="opt-list" role="listbox" aria-multiselectable>
        {list.map((p) => (
          <li key={p.id}>
            <button type="button" role="option" aria-selected={selected.includes(p.id)} onClick={() => onChange(selected.includes(p.id) ? selected.filter((s) => s !== p.id) : [...selected, p.id])}>
              <span className="check">{selected.includes(p.id) ? <Check aria-hidden /> : null}</span>
              <span className="mb-avatar small" aria-hidden>{initials(p.name)}</span> {p.name}
            </button>
          </li>
        ))}
      </ul>
    </Popover>
  );
}

/** Onderaan een groep: de verdeling van een status of label, of de som van een getal. */
function Summary({ column, rows }: { column: Property; rows: Row[] }) {
  if (column.type === "status" || column.type === "select") {
    const counts = (column.options ?? []).map((o) => ({ o, n: rows.filter((r) => r.props[column.id] === o.id).length })).filter((x) => x.n);
    const empty = rows.length - counts.reduce((a, b) => a + b.n, 0);
    return (
      <div className="mb-battery" role="img" aria-label={counts.map((c) => `${c.o.name}: ${c.n}`).join(", ") || "Leeg"}>
        {counts.map(({ o, n }) => <span key={o.id} className={`s-${o.color}`} style={{ flexGrow: n }} title={`${o.name}: ${n}`} />)}
        {empty > 0 && <span className="s-empty" style={{ flexGrow: empty }} title={`Leeg: ${empty}`} />}
      </div>
    );
  }
  if (column.type === "number") {
    const sum = rows.reduce((a, r) => a + (typeof r.props[column.id] === "number" ? (r.props[column.id] as number) : 0), 0);
    const fmt = column.numberFormat === "euro" ? new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(sum) : new Intl.NumberFormat("nl-NL").format(sum) + (column.numberFormat === "percent" ? "%" : "");
    return <div className="mb-sum" title="Som">{fmt}</div>;
  }
  if (column.type === "date") {
    const days = rows.map((r) => (r.props[column.id] as { start?: string } | null)?.start?.slice(0, 10)).filter(Boolean).sort() as string[];
    if (!days.length) return null;
    const today = dayKey(new Date());
    const late = days.filter((d) => d < today).length;
    return <div className="mb-sum muted" title="Eerste en laatste datum">{days[0]!.slice(5).split("-").reverse().join("-")} → {days.at(-1)!.slice(5).split("-").reverse().join("-")}{late ? ` · ${late} verlopen` : ""}</div>;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Kolommen
// ---------------------------------------------------------------------------------------------

function ColumnHeader({ api, schema, column, editable, locked, readOnly, manage, onRules, hasSubitems = false }: { api: DatabaseApi; schema: DbSchema; column: Property; editable: boolean; locked: boolean; readOnly: boolean; manage: boolean; onRules: (t: RuleTarget) => void; hasSubitems?: boolean }) {
  const Icon = TYPE_ICONS[column.type];
  const label = (
    <span className="mb-col-label">
      <Icon className="th-icon" aria-hidden />
      <span>{column.name}</span>
      {(locked || readOnly) && <Lock className="mb-lock" aria-label={readOnly ? "Je mag deze kolom niet aanpassen" : "Op deze kolom staan rechten"} />}
    </span>
  );
  if (!editable && !manage) return label;
  return (
    <Popover label={`Kolom ${column.name}`} triggerClassName="mb-col-btn" trigger={label} width={300}>
      {(close) => (
        <div className="pop-form">
          {manage && (
            <button type="button" className="btn ghost" onClick={() => { close(); onRules({ targetType: "column", targetId: column.id, name: column.name }); }}>
              <ShieldCheck aria-hidden /> Wie ziet en bewerkt deze kolom?
            </button>
          )}
          {editable && hasSubitems && <LevelPicker column={column} onPick={(level) => void api.saveSchema({ ...schema, properties: schema.properties.map((p) => (p.id === column.id ? { ...p, level } : p)) })} />}
          {editable && <PropertyEditor property={column} schema={schema} onSave={(s) => void api.saveSchema(s)} close={close} />}
        </div>
      )}
    </Popover>
  );
}

/** Hoort deze kolom bij de items, bij de subitems of bij allebei? */
function LevelPicker({ column, onPick }: { column: Property; onPick: (level: Property["level"]) => void }) {
  const choices: { level: Property["level"]; label: string }[] = [
    { level: "item", label: "Items" },
    { level: "subitem", label: "Subitems" },
    { level: undefined, label: "Allebei" },
  ];
  return (
    <div className="mb-level">
      <span className="muted">Kolom bij</span>
      <div className="segmented" role="group" aria-label="Kolom hoort bij">
        {choices.map((c) => (
          <button key={c.label} type="button" className={"btn ghost small" + (column.level === c.level ? " active" : "")} aria-pressed={column.level === c.level} onClick={() => onPick(c.level)}>
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function AddColumn({ api, schema, level }: { api: DatabaseApi; schema: DbSchema; level?: Property["level"] }) {
  return (
    <Popover label="Kolom toevoegen" triggerClassName="icon-btn" trigger={<Plus aria-hidden />} width={220}>
      {(close) => (
        <div className="menu">
          {COLUMN_TYPES.map(({ type, label }) => {
            const Icon = TYPE_ICONS[type];
            return (
              <button key={type} type="button" className="menu-item" onClick={() => { close(); void api.saveSchema(withColumn(schema, { ...newColumn(type, label), ...(level ? { level } : {}) })); }}>
                <Icon aria-hidden /> {label}
              </button>
            );
          })}
        </div>
      )}
    </Popover>
  );
}

/**
 * Tijdlijn van een bord: elk item een balk op de eerste datumkolom, gekleurd naar zijn groep. Een datumkolom met een
 * begin en eind geeft een balk over meerdere dagen.
 */
function BoardTimeline({
  api,
  schema,
  rows,
  people,
  editable,
  readOnlyColumns,
  me,
  groupProp,
  newGroup,
}: {
  api: DatabaseApi;
  schema: DbSchema;
  rows: Row[];
  people: People;
  editable: boolean;
  readOnlyColumns: Set<string>;
  me: string;
  groupProp: Property;
  newGroup: string | null;
}) {
  const dateCol = schema.properties.find((p) => p.type === "date");
  const ctx = useMemo(() => ({ today: dayKey(new Date()), me }), [me]);
  if (!dateCol) return <p className="muted empty-db">Voeg een kolom van het type Datum toe om de tijdlijn te gebruiken.</p>;
  const view: View = { id: "board-timeline", name: "Tijdlijn", type: "timeline", filters: [], sorts: [], dateProperty: dateCol.id, timelineScale: "week" };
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

/** Formulier van een bord (WorkForms in Monday): de eerste formulierweergave in het schema, zo nodig aangemaakt. */
function BoardForm({ api, data, schema, rows, me, canEditSchema }: { api: DatabaseApi; data: DatabaseData; schema: DbSchema; rows: Row[]; me: string; canEditSchema: boolean }) {
  const view = schema.views.find((v) => v.type === "form");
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

/** Knopje vóór de naam: aantal subitems, en klikken klapt ze uit (of opent "subitem toevoegen"). */
function SubitemToggle({ count, open, canAdd, onClick }: { count: number; open: boolean; canAdd: boolean; onClick: () => void }) {
  if (!count && !canAdd) return null;
  return (
    <button
      type="button"
      className={"mb-sub-toggle" + (count ? " has" : "") + (open ? " open" : "")}
      aria-expanded={open}
      aria-label={count ? `${count} ${count === 1 ? "subitem" : "subitems"} ${open ? "verbergen" : "tonen"}` : "Subitem toevoegen"}
      title={count ? `${count} ${count === 1 ? "subitem" : "subitems"}` : "Subitem toevoegen"}
      onClick={onClick}
    >
      {open ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
      {count > 0 && <span>{count}</span>}
      {!count && <ListTree aria-hidden />}
    </button>
  );
}

/**
 * Subitems onder een uitgeklapt item, als een eigen tabelletje met de subitemkolommen (zoals in Monday). Een nieuwe
 * kolom die je hier toevoegt, hoort alleen bij de subitems.
 */
function SubitemRows({
  parent,
  rows,
  api,
  schema,
  columns,
  people,
  roCols,
  lockedCols,
  manage,
  onRules,
  editable,
  colSpan,
  onAdd,
  onDelete,
}: {
  parent: Row;
  rows: Row[];
  api: DatabaseApi;
  schema: DbSchema;
  columns: Property[];
  people: People;
  roCols: Set<string>;
  lockedCols: Set<string>;
  manage: boolean;
  onRules: (t: RuleTarget) => void;
  editable: boolean;
  colSpan: number;
  onAdd: (title: string) => Promise<void>;
  onDelete: (row: Row) => void;
}) {
  const [adding, setAdding] = useState("");
  const add = () => {
    const t = adding.trim();
    setAdding("");
    if (t) void onAdd(t);
  };
  const canEditSchema = Boolean(api.data?.canEditSchema);
  return (
    <tr className="mb-sub-wrap">
      <td className="mb-edge" />
      <td colSpan={colSpan - 1} className="mb-sub-cell">
        <div className="mb-sub-scroll">
          <table className="mb-table mb-subtable" aria-label={`Subitems van ${parent.title || "Naamloos"}`}>
            <colgroup>
              <col className="mb-c-title" />
              {columns.map((c) => <col key={c.id} className={`mb-c-${c.type}`} />)}
              <col className="mb-c-add" />
            </colgroup>
            <thead>
              <tr>
                <th className="mb-title-h">Subitem</th>
                {columns.map((c) => (
                  <th key={c.id}>
                    <ColumnHeader api={api} schema={schema} column={c} editable={canEditSchema && (manage || !lockedCols.has(c.id))} locked={lockedCols.has(c.id)} readOnly={roCols.has(c.id)} manage={manage} onRules={onRules} hasSubitems />
                  </th>
                ))}
                <th className="mb-add-col">{canEditSchema && <AddColumn api={api} schema={schema} level="subitem" />}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="mb-sub-row">
                  <td className="mb-title">
                    <div className="mb-title-wrap">
                      <ItemTitle row={r} editable={editable} onRename={(title) => void api.updateRow(r.id, { title })} />
                      {editable && (
                        <button type="button" className="icon-btn mb-sub-delete" aria-label={`Subitem ${r.title || "Naamloos"} verwijderen`} onClick={() => onDelete(r)}>
                          <Trash2 aria-hidden />
                        </button>
                      )}
                    </div>
                  </td>
                  {columns.map((c) => (
                    <td key={c.id} className={`mb-cell mb-t-${c.type}`}>
                      <BoardCell
                        rowId={r.id}
                        column={c}
                        value={r.props[c.id] ?? null}
                        people={people}
                        editable={editable && !roCols.has(c.id)}
                        onChange={(value) => void api.updateRow(r.id, { props: { [c.id]: value } })}
                        onCreateOption={(name) => api.createOption(c.id, name)}
                      />
                    </td>
                  ))}
                  <td />
                </tr>
              ))}
              {editable && (
                <tr className="mb-sub-row mb-add-row">
                  <td colSpan={columns.length + 2}>
                    <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
                      className="mb-add-input"
                      placeholder="+ Subitem toevoegen"
                      aria-label={`Subitem toevoegen aan ${parent.title || "Naamloos"}`}
                      autoFocus={rows.length === 0}
                      value={adding}
                      onChange={(e) => setAdding(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") add();
                        if (e.key === "Escape") setAdding("");
                      }}
                      onBlur={add}
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </td>
    </tr>
  );
}
