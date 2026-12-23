"use client";

import Link from "next/link";
import { Fragment, memo, useContext, useMemo, useRef, useState, type CSSProperties, type MutableRefObject } from "react";
import { Archive, ArrowUp, ArrowDown, Check, ChevronDown, ChevronRight, GripVertical, Lock, MoreHorizontal, Pencil, ShieldCheck, Trash2, Zap } from "lucide-react";
import { COLORS, COLOR_LABELS, statusGroupOf, type DbSchema, type Option, type Property, type Props, type Row, type Sort } from "@/lib/db-model";
import { type People } from "@/components/database/cells";
import { CommentCount } from "@/components/database/CommentCount";
import { ItemLink } from "@/components/ItemPanel";
import { missingRequired } from "@/lib/required-fields";
import { Popover } from "@/components/database/Popover";
import { undoStep, type DatabaseApi } from "@/components/database/useDatabase";
import { type RuleTarget } from "./RulesDialog";
import { archiveRowAction, runButtonAction, unarchiveRowAction } from "@/app/actions";
import { t } from "@/lib/teksten";
import { showToast } from "@/components/Toast";
import { opslaan } from "@/components/opslaan";
import { stableKey, withRealId } from "@/lib/optimistisch";
import { DRAG, SUB_DRAG, countedRow, dueState, groupCounts, sortDir, todayNl, type CountedRow } from "./board-model";
import { itemNameOf } from "@/lib/board-model";
import { statusDueProperty } from "@/lib/notes-model";
import { AddColumn, ColumnHeader, SortToggle } from "./columns";
import { SubitemRows, SubitemToggle } from "./Subitems";
import { BoardCell, DueSummary, Summary } from "./cells";
import { placedCells, placedCounted, usePlacedRows } from "./Placements";
import { PrivateCells, PrivateCols, PrivateContext, PrivateHeaders, PRIVATE_WIDTH, usePrivateCount } from "./PrivateColumns";
import { KIES_ITEM, useGrid } from "./grid";
import { AddItemInput, type SimilarItem } from "./AddItemInput";
import { benoemd, isTeBenoemen, type Toevoegen } from "./nieuw-item";
import { NieuweNaam } from "./NieuweNaam";
import { waardenUit } from "@/lib/bord-invoer";
import type { Regel } from "@/lib/invoer-model";
import { rasterLijnen } from "@/lib/raster-lijnen";
import type { UndoTarget } from "@/lib/undo-stack";
import { useNearViewport } from "@/components/useNearViewport";
import { tableHeight, useTableWindow } from "./useTableWindow";

/** Eén groep van een bord: de kop, de items als regels, slepen, en het menu per item. */

function RowSpace({ height, colSpan }: { height: number; colSpan: number }) {
  return <tr aria-hidden className="mb-row-space"><td colSpan={colSpan} style={{ height }} /></tr>;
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
  /** De relatie van een subitem naar zijn hoofditem, als het bord subitems heeft. */
  subProp: Property | null;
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
  onAddSubitem: (parent: Row, items: { titel: string; regel?: Regel }[]) => void;
  /** Subitem naar een (ander) hoofditem slepen, ook in een andere groep (#62). */
  onMoveSubitem: (subId: string, parent: Row, beforeId?: string | null) => void;
  onDelete: (row: Row) => void;
  /** Items toevoegen, met de standaard uit je filter (batch 5). */
  toevoegen: Toevoegen;
  /** Alle items van het bord, voor de waarschuwing bij mogelijke dubbelen (1.60). */
  similar?: SimilarItem[];
  /** Kolombreedtes (R20): per veld-id, "title" voor de naam. */
  widths: Record<string, number>;
  onResize: (key: string, width: number | null) => void;
  /** Meerdere items tegelijk (2.1): wat aangevinkt is, en aan- of uitvinken. */
  selected: Set<string>;
  onSelect: (rowIds: string[], on: boolean) => void;
  /** Sorteren vanuit de kolomkop: de huidige sortering van de weergave, en een kolom (of "title") aanklikken. */
  sorts: Sort[];
  onSort: (property: string) => void;
}

/** De tellers blijven staan als de groep dicht is. Gebruik alleen de getoonde kolommen. */
const GroupCounts = memo(function GroupCounts({ rows, status, dueId, today, placed = NONE }: {
  rows: Row[]; status: Property; dueId?: string; today: string;
  /** Geplaatste items van een ander bord tellen mee (besluit 27). */
  placed?: CountedRow[];
}) {
  const total = rows.length + placed.length;
  if (!total || !status.options?.some((o) => o.group)) return null;
  const { open, late } = groupCounts(rows, status, dueId, today, placed);
  return (
    <span className="mb-group-counts">
      {late > 0 && <span className="mb-group-late">{t("borden.telaat", { n: late })}</span>}
      <span>{t("borden.open", { n: open })}</span>
      <span className="mb-group-meter" aria-hidden><span style={{ width: `${100 * open / total}%` }} /></span>
    </span>
  );
});

const NONE: CountedRow[] = [];

const dueClass = (value: unknown, group: string | null, today: string) => {
  const st = dueState(value, group, today);
  return st ? `mb-due-${st}` : "";
};

/** Standaardbreedtes van de kolommen (R20); zelf aan te passen met de greep in de kop. */
const DEFAULT_WIDTH: Partial<Record<Property["type"], number>> = { person: 120, checkbox: 90, text: 200 };
export const columnWidth = (widths: Record<string, number>, c: Property) => widths[c.id] ?? DEFAULT_WIDTH[c.type] ?? 150;
const HANDLE_W = 46;
const ADD_W = 44;

/** Greep aan de rechterkant van een kolomkop: slepen voor de breedte, dubbelklikken voor de standaard. */
function ResizeHandle({ col, onResize }: { col: string; onResize: (key: string, width: number | null) => void }) {
  return (
    <span
      className="mb-resize"
      role="separator"
      aria-orientation="vertical"
      title={t("raster.breedte")}
      onDoubleClick={() => onResize(col, null)}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const th = (e.currentTarget as HTMLElement).closest("th");
        const table = th?.closest("table");
        if (!th || !table) return;
        const index = [...th.parentElement!.children].indexOf(th);
        const colEl = table.querySelectorAll("col")[index] as HTMLTableColElement | undefined;
        const startX = e.clientX;
        const startW = th.getBoundingClientRect().width;
        let w = startW;
        const move = (ev: PointerEvent) => {
          w = Math.max(60, Math.min(800, startW + ev.clientX - startX));
          if (colEl) colEl.style.width = `${w}px`;
        };
        const up = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          document.body.classList.remove("is-resizing");
          if (Math.abs(w - startW) >= 2) onResize(col, w);
        };
        document.body.classList.add("is-resizing");
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
      }}
    />
  );
}

export const Group = memo(function Group({
  api,
  schema,
  columns,
  subColumns,
  subProp,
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
  onMoveSubitem,
  onDelete,
  toevoegen,
  similar,
  widths,
  onResize,
  selected,
  onSelect,
  sorts,
  onSort,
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
  onReorder,
  movableGroups = [],
  onDeleteGroup,
  canMoveTo,
  archived,
  deferTable,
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
  movableGroups?: Option[];
  onReorder?: (from: string, to: string) => void;
  onSaveGroup?: (patch: Partial<Option>) => void;
  onDeleteGroup?: () => void;
  canMoveTo: (groupId: string) => boolean;
  /** Archiefgroep waarvan de items nog niet geladen zijn: het aantal (R5). */
  archived?: number;
  /** Groepen onder de eerste pas tekenen als ze in beeld komen. */
  deferTable?: boolean;
}) {
  const position = movableGroups.findIndex(g => g.id === group.id);
  const [groupTarget, setGroupTarget] = useState(false);
  const groupType = "application/x-homebase-group";
  const [over, setOver] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const placed = usePlacedRows(group.id, rows.length);
  const privateCount = usePrivateCount();
  const colSpan = columns.length + 3 + privateCount;
  const open = !collapsed && archived === undefined;
  const { pending, placeholder, reveal } = useNearViewport(Boolean(deferTable && open));
  const count = archived ?? (rows.length + placed.total);
  const titleWidth = widths.title === undefined ? "var(--item-width, 340px)" : `${widths.title}px`;
  const otherWidth = HANDLE_W + privateCount * PRIVATE_WIDTH + columns.reduce((a, c) => a + columnWidth(widths, c), 0) + ADD_W;
  const tableMin = `calc(${otherWidth}px + ${titleWidth})`;
  // Deadline met status (2.3): de deadlinekolom van het bord, en de status die zegt of een item klaar is.
  const dueId = statusDueProperty(schema)?.id;
  const statusCol = columns.find((c) => c.type === "status");
  const today = todayNl();
  const dueShown = columns.some((c) => c.id === dueId) ? dueId : undefined;
  const personal = useContext(PrivateContext);
  const statusId = statusCol?.id;
  const { lijnen, vanItem, vanGeplaatst } = useMemo(() => rasterLijnen({
    rows, columns, subColumns, prive: personal?.grid, open: expanded, subitems,
    geplaatst: new Map([...placed.slots].map(([i, links]) => [i, links.map((l) => placedCells(l, columns, statusId, dueShown))])),
  }), [rows, columns, subColumns, personal?.grid, expanded, subitems, placed.slots, statusId, dueShown]);
  const leestSub = useMemo(() => ({ ...toevoegen, kolommen: toevoegen.subKolommen }), [toevoegen]);
  const bordGroep = schema.board?.groupProperty;
  const grid = useGrid({
    api, lijnen, people, editable, readOnly: roCols, prive: personal?.cells ?? null,
    // Plakken onder de laatste regel: nieuwe items in deze groep, of nieuwe subitems onder hetzelfde item.
    nieuweRegel: ({ ouder }) => {
      if (ouder && subProp) return { [subProp.id]: [ouder.id], ...(bordGroep ? { [bordGroep]: ouder.props[bordGroep] ?? null } : {}) };
      return group.id ? toevoegen.standaard({ prop: groupProp, id: group.id }) : {};
    },
    // Spatie op een cel vinkt de rij aan, net als het vinkje ervoor (BO-11).
    onToggleRow: editable ? (row) => onSelect([row.id], !selected.has(row.id)) : undefined,
  });
  const { container, shown, bottom, tall, setDragging, rowNumbers, rowCount } = useTableWindow(rows, open && !pending, expanded, grid.active ? lijnen[grid.active.r]?.item : undefined, placed.positions);
  const canAdd = Boolean(editable && group.id);
  // Geplaatste items van een ander bord tellen mee in de kop en de voet (besluit 27).
  const placedCounts = useMemo(() => placed.links.map(placedCounted), [placed.links]);
  const dueRows = useMemo(
    () => (dueShown ? [...rows.map((r) => countedRow(r, statusCol, dueShown)), ...placedCounts] : NONE),
    [rows, statusCol, dueShown, placedCounts],
  );
  const placedCtx = { columns, statusId: statusCol?.id, dueId: dueShown, people, today, privateCount, editable, cellProps: grid.cellProps, lijn: (id: string) => vanGeplaatst.get(id) ?? -1 };
  const summary = open && (!pending || !tall) && rows.length > 0 && columns.some((c) =>
    ["status", "select", "number"].includes(c.type) || (c.type === "date" && rows.some((r) => r.props[c.id])) || (c.id === dueShown && placedCounts.some((p) => p.due)),
  );
  const tableRows = rowCount === undefined ? undefined : rowCount + Number(canAdd) + Number(summary);

  /**
   * R21: naar de archiefgroep (die komt er zo nodig bij), met één klik terug. Het item is meteen weg (F6, BO-8); lukt
   * het niet, dan staat het weer op zijn plek met "Niet opgeslagen · Opnieuw".
   */
  const archiveItem = (row: Row) => {
    const name = row.title || t("item.naamloos");
    let at = -1;
    void opslaan({
      key: `row:${row.id}:archief`,
      apply: () => api.editRows((rows) => {
        at = rows.findIndex((r) => r.id === row.id);
        return rows.filter((r) => r.id !== row.id);
      }),
      send: () => withRealId(row.id, (id) => archiveRowAction(id)),
      commit: (r) => {
        void api.reload(true);
        if (!r) return;
        // Ook met Ctrl+Z terug te halen (BO-2): de stap staat op de stapel van het bord.
        const stepId = api.remember({
          label: t("ongedaanBord.gearchiveerd"),
          run: async () => {
            await unarchiveRowAction(row.id, r.previousGroupId);
            return { restored: 1, skipped: 0, reload: true };
          },
        });
        showToast(t("archief.gearchiveerd", { item: name }), {
          action: { label: t("ongedaan"), run: () => undoStep(api, stepId) },
        });
      },
      revert: () => api.editRows((rows) => {
        if (rows.some((r) => r.id === row.id)) return rows;
        const next = [...rows];
        next.splice(at < 0 ? next.length : Math.min(at, next.length), 0, row);
        return next;
      }),
    });
  };

  const drop = (e: React.DragEvent, beforeId: string | null) => {
    const id = e.dataTransfer.getData(DRAG);
    setOver(null);
    if (!id || !group.id || !canMoveTo(group.id)) return;
    e.preventDefault();
    const row = api.data?.rows.find((r) => r.id === id);
    if (!row) return;
    // Naar een andere groep en op een andere plek: samen één stap.
    api.batch(t("ongedaanBord.verplaatst"), () => {
      if (row.props[groupProp.id] !== group.id) void api.updateRow(id, { props: { [groupProp.id]: group.id } });
      if (beforeId !== id) void api.moveRow(id, beforeId);
    });
  };
  const acceptsDrop = Boolean(group.id) && canMoveTo(group.id);

  // Regels tekenen alleen opnieuw als er voor die regel iets veranderde (snelheid bij 1000 items). Wat ze verder nodig
  // hebben (acties, de raster-eigenschappen), halen ze via deze ref op: die is bij elke keer tekenen bijgewerkt.
  const h = useRef<RowHandlers>(null!);
  h.current = {
    toevoegen,
    api,
    cellProps: grid.cellProps,
    roCols,
    onSelect,
    onExpand,
    onDelete,
    archiveItem: group.archive ? undefined : archiveItem,
    buttons,
    moveTargets: allGroups.filter((g) => g.id !== group.id && canMoveTo(g.id)),
    groupProp,
    allGroups,
    acceptsDrop,
    setOver,
    setDragging,
    drop,
    onMoveSubitem,
  };
  const colsKey = columns.map((c) => c.id).join(",");
  const roKey = [...roCols].sort().join(",");
  const menuKey = `${buttons.map((b) => b.id + b.label).join(",")}|${h.current.moveTargets.map((g) => g.id + g.name).join(",")}|${group.archive ? 1 : 0}`;

  return (
    <section className={`mb-group g-${group.color}${groupTarget ? " mb-group-target" : ""}`} aria-label={group.name} onFocusCapture={reveal}
      onDragOverCapture={(e) => {
        if (!onReorder || !e.dataTransfer.types.includes(groupType)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        setGroupTarget(true);
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setGroupTarget(false);
      }}
      onDropCapture={(e) => {
        if (!onReorder || !e.dataTransfer.types.includes(groupType)) return;
        e.preventDefault();
        e.stopPropagation();
        setGroupTarget(false);
        onReorder(e.dataTransfer.getData(groupType), group.id);
      }}>
      <header className="mb-group-head">
        {onReorder && <span className="mb-group-grip" draggable title={t("groep.slepen")}
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.setData(groupType, group.id);
            e.dataTransfer.effectAllowed = "move";
          }} onDragEnd={() => setGroupTarget(false)}><GripVertical size={16} aria-hidden /></span>}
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
        {group.archive && <span className="tag neutral" title="Archiefgroep: de items worden pas geladen als je de groep openklapt."><Archive aria-hidden /> Archief</span>}
        <span className="muted mb-group-count">{count === 1 ? t("bordkop.eenItem") : t("bordkop.aantalItems", { n: count })}</span>
        {(schemaEditable || manage) && onSaveGroup && (
          <Popover label={`Menu van ${group.name}`} triggerClassName="icon-btn" trigger={<MoreHorizontal aria-hidden />} width={240}>
            {(close) => (
              <div className="menu">
                {onReorder && position >= 0 && ([-1, 1] as const).map(step => {
                  const destination = movableGroups[position + step];
                  return (
                    <button type="button" className="menu-item" key={step} disabled={!destination}
                      onClick={() => { if (destination) { close(); onReorder(group.id, destination.id); } }}>
                      {step < 0 ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />}
                      {t(step < 0 ? "groep.omhoog" : "groep.omlaag")}
                    </button>
                  );
                })}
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
                {schemaEditable && (
                  <button
                    type="button"
                    className="menu-item"
                    title="Een archiefgroep staat standaard dicht en laadt zijn items pas als je hem openklapt. Handig voor afgeronde items."
                    onClick={() => {
                      close();
                      const was = Boolean(group.archive);
                      const { stepId } = api.batch(t("ongedaanBord.wijziging"), () => void onSaveGroup({ archive: !was }));
                      showToast(t(was ? "archief.groepTerug" : "archief.groepGearchiveerd", { groep: group.name }), {
                        action: { label: t("ongedaan"), run: () => undoStep(api, stepId) },
                      });
                    }}
                  >
                    <Archive aria-hidden /> {group.archive ? t("archief.groepUit") : t("archief.groep")}
                  </button>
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
                      close();
                      onDeleteGroup();
                    }}
                  >
                    <Trash2 aria-hidden /> Groep verwijderen
                  </button>
                )}
              </div>
            )}
          </Popover>
        )}
        {statusCol && archived === undefined && (
          <GroupCounts rows={rows} status={statusCol} dueId={dueShown} today={today} placed={placedCounts} />
        )}
      </header>

      {!collapsed && archived !== undefined && (
        <p className="muted mb-loading" role="status">{archived ? "Items laden…" : "Deze groep is leeg."}</p>
      )}
      {pending && <div ref={placeholder} className="mb-table-placeholder" aria-busy="true"
        style={tall ? undefined : { height: tableHeight(rows.length + placed.total, canAdd, summary) }} />}
      {open && !pending && (
        <div ref={container} className={tall ? "mb-scroll is-tall" : "mb-scroll"}
          style={{ "--mb-frozen": `calc(${HANDLE_W}px + ${titleWidth})` } as CSSProperties}>
          <table className="mb-table" style={{ minWidth: tableMin }} aria-rowcount={tableRows} {...grid.tableProps}>
            <colgroup>
              <col className="mb-c-handle" style={{ width: HANDLE_W }} />
              <col className="mb-c-title" style={{ width: titleWidth }} />
              {columns.map((c) => <col key={c.id} className={`mb-c-${c.type}`} style={{ width: columnWidth(widths, c) }} />)}
              <PrivateCols />
              <col className="mb-c-add" />
            </colgroup>
            <thead>
              <tr aria-rowindex={tall ? 1 : undefined}>
                <th className="mb-edge">
                  {editable && shown.length > 0 && (
                    <input
                      type="checkbox"
                      className="mb-select"
                      aria-label={t("bulk.selecteerGroep", { groep: group.name || t("item.naamloos") })}
                      checked={rows.every((r) => selected.has(r.id))}
                      ref={(el) => {
                        if (el) el.indeterminate = !rows.every((r) => selected.has(r.id)) && rows.some((r) => selected.has(r.id));
                      }}
                      onChange={(e) => onSelect(rows.map((r) => r.id), e.target.checked)}
                    />
                  )}
                </th>
                <th className="mb-title-h">
                  <ItemNameHeader api={api} schema={schema} editable={Boolean(api.data?.canEditSchema) && manage} />
                  <SortToggle name={itemNameOf(schema).cap} dir={sortDir(sorts, "title")} onSort={() => onSort("title")} />
                  <ResizeHandle col="title" onResize={onResize} />
                </th>
                {columns.map((c) => (
                  <th key={c.id}>
                    <ResizeHandle col={c.id} onResize={onResize} />
                    <ColumnHeader api={api} schema={schema} column={c} editable={Boolean(api.data?.canEditSchema) && (manage || !lockedCols.has(c.id))} locked={lockedCols.has(c.id)} readOnly={roCols.has(c.id)} manage={manage} onRules={onRules} hasSubitems={hasSubitems} />
                    <SortToggle name={c.name} dir={sortDir(sorts, c.id)} onSort={() => onSort(c.id)} />
                  </th>
                ))}
                <PrivateHeaders />
                <th className="mb-add-col">{api.data?.canEditSchema && <AddColumn api={api} schema={schema} level={hasSubitems ? "item" : undefined} />}</th>
              </tr>
            </thead>
            <tbody
              onDragOver={(e) => {
                if (acceptsDrop && e.dataTransfer.types.includes(DRAG)) e.preventDefault();
              }}
              onDrop={(e) => drop(e, null)}
            >
              {shown.map(({ row, index: r, gap }) => (
                <Fragment key={stableKey(row.id)}>
                  {gap > 0 && <RowSpace height={gap} colSpan={colSpan} />}
                  {placed.render(r, placedCtx)}
                  <ItemRow
                    row={row}
                    r={r}
                    lijn={vanItem[r]!}
                    rowNumber={rowNumbers?.[r]}
                    h={h}
                    columns={columns}
                    colsKey={colsKey}
                    schema={schema}
                    people={people}
                    editable={editable}
                    roKey={roKey}
                    dueId={dueId}
                    statusId={statusCol?.id}
                    today={today}
                    selected={selected.has(row.id)}
                    over={over === row.id}
                    into={over === INTO + row.id}
                    expanded={expanded.has(row.id)}
                    subCount={subitems.get(row.id)?.length ?? 0}
                    gridKey={grid.rowKey(vanItem[r]!)}
                    menuKey={menuKey}
                  />
                  {expanded.has(row.id) && (
                    <SubitemRows
                      parent={row}
                      rowNumber={rowNumbers && rowNumbers[r]! + 1}
                      rows={subitems.get(row.id) ?? []}
                      cellProps={grid.cellProps}
                      vanaf={vanItem[r]! + 1}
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
                      onAdd={(items) => onAddSubitem(row, items)}
                      leest={leestSub}
                      onMove={acceptsDrop ? (id, before) => onMoveSubitem(id, row, before) : undefined}
                      onDelete={onDelete}
                    />
                  )}
                </Fragment>
              ))}
              {bottom > 0 && <RowSpace height={bottom} colSpan={colSpan} />}
              {placed.render(rows.length, placedCtx)}
              {canAdd && (
                <tr className="mb-add-row" aria-rowindex={rowCount && rowCount + 1}>
                  <td className="mb-edge" />
                  <td colSpan={colSpan - 1}>
                    <AddItemInput
                      placeholder={t("itemnaam.toevoegen", { naam: itemNameOf(schema).name })}
                      label={t("itemnaam.toevoegenAan", { naam: itemNameOf(schema).cap, groep: group.name })}
                      onAdd={(items) => toevoegen.voeg({ prop: groupProp, id: group.id }, items.map((i) => ({ titel: i.titel, props: i.regel && waardenUit(i.regel, toevoegen.kolommen) })))}
                      similar={similar}
                      leest={toevoegen}
                      plakken
                    />
                  </td>
                </tr>
              )}
            </tbody>
            {summary && (
              <tfoot>
                <tr aria-rowindex={tableRows}>
                  <td className="mb-edge" />
                  <td />
                  {columns.map((c) => (
                    <td key={c.id}>
                      {c.id === dueShown ? <DueSummary rows={dueRows} today={today} /> : <Summary column={c} rows={rows} />}
                    </td>
                  ))}
                  {privateCount > 0 && <td colSpan={privateCount} />}
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
});

// ---------------------------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------------------------

/**
 * De kop van de eerste kolom: hoe een item op dit bord heet (2.1). Wie het bord volledig mag inrichten, kan het
 * hier aanpassen ("campagne"); de knop Nieuw en "+ … toevoegen" gaan mee.
 */
function ItemNameHeader({ api, schema, editable }: { api: DatabaseApi; schema: DbSchema; editable: boolean }) {
  const { cap, custom } = itemNameOf(schema);
  const [draft, setDraft] = useState(custom ? cap : "");
  if (!editable || !schema.board) return <>{cap}</>;
  const save = (value: string) => {
    const name = value.trim().toLowerCase().slice(0, 30);
    const { itemName: _old, ...rest } = schema.board!;
    void api.saveSchema({ ...schema, board: name && name !== "item" ? { ...rest, itemName: name } : rest });
  };
  return (
    <Popover label={t("itemnaam.wijzigen")} trigger={cap} triggerClassName="mb-itemname" width={260} onClose={() => setDraft(custom ? cap : "")}>
      {(close) => (
        <form
          className="pop-form"
          onSubmit={(e) => {
            e.preventDefault();
            save(draft);
            close();
          }}
        >
          <label>
            {t("itemnaam.vraag")}
            <input autoComplete="off" data-1p-ignore className="pop-input" maxLength={30} placeholder="item" value={draft} autoFocus onChange={(e) => setDraft(e.target.value)} />
          </label>
          <p className="muted small">{t("itemnaam.uitleg")}</p>
          <button type="submit" className="btn primary small">{t("weergave.opslaan")}</button>
        </form>
      )}
    </Popover>
  );
}

export function ItemTitle({ row, editable, onRename, leest }: {
  row: Row;
  editable: boolean;
  onRename: (t: string, undo?: UndoTarget, props?: Props) => void;
  /** Wat de eerste naam van een nieuw item mag invullen (een dag, @naam). */
  leest?: Toevoegen;
}) {
  // Net gemaakt met "+ Nieuw item" (besluit 28): meteen in bewerkstand, met de naam geselecteerd om overheen te typen.
  const key = stableKey(row.id);
  const [nieuw, setNieuw] = useState(() => editable && isTeBenoemen(key));
  const [editing, setEditing] = useState(nieuw);
  if (editing && nieuw && leest) {
    return (
      <NieuweNaam
        naam={row.title}
        leest={leest}
        onKlaar={(uit) => {
          setEditing(false);
          setNieuw(false);
          // Naam, dag en persoon horen bij dezelfde stap als het maken.
          const stap = benoemd(key);
          if (uit) void Promise.resolve(uit).then(({ titel, props }) => onRename(titel, stap, props));
        }}
        // Verder met het toetsenbord: de celfocus op de naam van het nieuwe item.
        onToets={() => window.dispatchEvent(new CustomEvent(KIES_ITEM, { detail: { rowId: row.id } }))}
      />
    );
  }
  if (editing) {
    return (
      <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
        className="cell-input"
        autoFocus
        defaultValue={row.title}
        aria-label={nieuw ? t("bordInvoer.naam") : "Naam van het item"}
        onFocus={nieuw ? (e) => e.currentTarget.select() : undefined}
        onBlur={(e) => {
          setEditing(false);
          setNieuw(false);
          const stap = nieuw ? benoemd(key) : undefined;
          // Een nieuw item houdt zijn naam als je het veld leeg laat: nooit een naamloze rij.
          if (e.target.value !== row.title && (!nieuw || e.target.value.trim())) onRename(e.target.value, stap);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && nieuw) e.currentTarget.value = row.title;
          if (e.key === "Enter" || (e.key === "Escape" && nieuw)) {
            const id = row.id;
            e.currentTarget.blur();
            // Verder met het toetsenbord: de celfocus op de naam van het nieuwe item.
            if (nieuw) window.dispatchEvent(new CustomEvent(KIES_ITEM, { detail: { rowId: id } }));
          } else if (e.key === "Escape") setEditing(false);
        }}
      />
    );
  }
  return (
    <span className="mb-title-inner">
      <ItemLink id={row.id} className="row-link" title={t("item.paneel")}>{row.title || t("item.naamloos")}</ItemLink>
      <CommentCount rowId={row.id} />
      {editable && (
        <button type="button" className="icon-btn rename" aria-label={t("item.hernoemen", { naam: row.title || t("item.naamloos") })} onClick={() => setEditing(true)}>
          <Pencil aria-hidden />
        </button>
      )}
    </span>
  );
}

function ItemMenu({ row, groups, editable, buttons, onButton, onMove, onArchive, onDelete }: { row: Row; groups: Option[]; editable: boolean; buttons: { id: string; label: string }[]; onButton: (b: { id: string; label: string }) => void; onMove: (groupId: string) => void; onArchive?: () => void; onDelete: () => void }) {
  if (!editable) return null;
  return (
    <Popover label={`Menu van ${row.title || "item"}`} triggerClassName="icon-btn mb-item-menu" trigger={<MoreHorizontal aria-hidden />} width={230}>
      {(close) => (
        <div className="menu">
          <ItemLink id={row.id} className="menu-item" onClick={close}>{t("inbox.openenItem")}</ItemLink>
          <Link href={`/p/${row.id}`} className="menu-item">{t("item.alsPagina")}</Link>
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
          {onArchive && (
            <button type="button" className="menu-item" onClick={() => { close(); onArchive(); }}>
              <Archive aria-hidden /> {t("archief.item")}
            </button>
          )}
          <button type="button" className="menu-item danger" onClick={() => { close(); onDelete(); }}>
            <Trash2 aria-hidden /> Verwijderen
          </button>
        </div>
      )}
    </Popover>
  );
}

// ---------------------------------------------------------------------------------------------
// Eén regel
// ---------------------------------------------------------------------------------------------

/** Voorvoegsel in `over` als er een subitem boven een item hangt (erin loslaten), in plaats van een item (ervoor). */
const INTO = "in:";

interface RowHandlers {
  toevoegen: Toevoegen;
  api: DatabaseApi;
  cellProps: ReturnType<typeof useGrid>["cellProps"];
  roCols: Set<string>;
  onSelect: (rowIds: string[], on: boolean) => void;
  onExpand: (rowId: string) => void;
  onDelete: (row: Row) => void;
  archiveItem?: (row: Row) => void;
  buttons: { id: string; label: string }[];
  moveTargets: Option[];
  groupProp: Property;
  allGroups: Option[];
  acceptsDrop: boolean;
  setOver: React.Dispatch<React.SetStateAction<string | null>>;
  setDragging: (id: string | null) => void;
  drop: (e: React.DragEvent, beforeId: string | null) => void;
  onMoveSubitem: (subId: string, parent: Row, beforeId?: string | null) => void;
}

interface ItemRowProps {
  row: Row;
  r: number;
  /** De regel in het raster: ook subitems en geplaatste items tellen daarin mee. */
  lijn: number;
  rowNumber?: number;
  h: MutableRefObject<RowHandlers>;
  columns: Property[];
  /** Welke kolommen er staan; samen met `schema` genoeg om te weten of de kolommen veranderden. */
  colsKey: string;
  schema: DbSchema;
  people: People;
  editable: boolean;
  roKey: string;
  dueId?: string;
  statusId?: string;
  today: string;
  selected: boolean;
  over: boolean;
  /** Er hangt een gesleept subitem boven deze regel: loslaten maakt het een subitem van dit item. */
  into: boolean;
  expanded: boolean;
  subCount: number;
  /** De actieve cel en selectie in het raster, voor zover ze deze regel raken. */
  gridKey: string;
  /** Knoppen, groepen om naartoe te verplaatsen en of dit de archiefgroep is (voor het menu). */
  menuKey: string;
}

const sameRow = (a: Row, b: Row) => a === b || (a.title === b.title && a.updatedAt === b.updatedAt && JSON.stringify(a.props) === JSON.stringify(b.props));

const ItemRow = memo(
  function ItemRow({ row, r, lijn, rowNumber, h, columns, schema, people, editable, dueId, statusId, today, selected, over, into, expanded, subCount }: ItemRowProps) {
    const { api, cellProps, roCols, groupProp, allGroups } = h.current;
    const statusCol = statusId ? columns.find((c) => c.id === statusId) : undefined;
    const due = dueId ? dueClass(row.props[dueId], statusGroupOf(statusCol, row.props[statusId ?? ""] ?? null), today) : "";
    const missing = new Set(missingRequired(schema, row).map((c) => c.id));
    return (
      <tr
        data-row={r}
        data-item={row.id}
        aria-rowindex={rowNumber}
        className={[over ? "mb-drop-before" : "", into ? "mb-drop-into" : "", selected ? "is-selected" : ""].filter(Boolean).join(" ") || undefined}
        onDragOver={(e) => {
          const types = e.dataTransfer.types;
          const sub = types.includes(SUB_DRAG);
          if (!h.current.acceptsDrop || !(sub || types.includes(DRAG))) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "move";
          h.current.setOver(sub ? INTO + row.id : row.id);
        }}
        onDragLeave={() => h.current.setOver((o) => (o === row.id || o === INTO + row.id ? null : o))}
        onDrop={(e) => {
          e.stopPropagation();
          const sub = e.dataTransfer.getData(SUB_DRAG);
          if (sub) {
            e.preventDefault();
            h.current.setOver(null);
            if (h.current.acceptsDrop) h.current.onMoveSubitem(sub, row);
            return;
          }
          h.current.drop(e, row.id);
        }}
      >
        <td className="mb-edge">
          {editable && (
            <input
              type="checkbox"
              className="mb-select"
              aria-label={t("bulk.selecteer", { item: row.title || t("item.naamloos") })}
              checked={selected}
              onChange={(e) => h.current.onSelect([row.id], e.target.checked)}
            />
          )}
          {editable && (
            <span
              className="mb-handle"
              draggable
              title="Slepen om te verplaatsen"
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG, row.id);
                e.dataTransfer.effectAllowed = "move";
                h.current.setDragging(row.id);
              }}
              onDragEnd={() => h.current.setDragging(null)}
            >
              <GripVertical aria-hidden />
            </span>
          )}
        </td>
        <td {...cellProps(lijn, 0, "mb-title")}>
          <div className="mb-title-wrap">
            <SubitemToggle count={subCount} open={expanded} canAdd={editable} onClick={() => h.current.onExpand(row.id)} />
            <ItemTitle row={row} editable={editable} leest={h.current.toevoegen} onRename={(title, undo, props) => void h.current.api.updateRow(row.id, { title, ...(props && Object.keys(props).length ? { props } : {}) }, { undo })} />
          </div>
          <ItemMenu
            row={row}
            buttons={h.current.buttons}
            onButton={async (b) => {
              const res = await runButtonAction(b.id, row.id);
              showToast(res.ok ? (res.ran ? `${b.label}: gedaan` : res.message) : res.error, { error: !res.ok || !res.ran });
              void h.current.api.reload();
            }}
            groups={h.current.moveTargets}
            editable={editable}
            onMove={(gid) => {
              const { stepId } = api.batch(t("ongedaanBord.verplaatst"), () => void api.updateRow(row.id, { props: { [groupProp.id]: gid } }));
              const to = allGroups.find((g) => g.id === gid)?.name ?? "";
              showToast(t("archief.verplaatst", { item: row.title || t("item.naamloos"), groep: to }), {
                action: { label: t("ongedaan"), run: () => undoStep(h.current.api, stepId) },
              });
            }}
            onArchive={h.current.archiveItem ? () => void h.current.archiveItem?.(row) : undefined}
            onDelete={() => h.current.onDelete(row)}
          />
        </td>
        {columns.map((c, i) => (
          <td
            key={c.id}
            {...cellProps(lijn, i + 1, `mb-cell mb-t-${c.type}` + (c.id === dueId && due ? ` ${due}` : "") + (missing.has(c.id) ? " is-required-missing" : ""))}
            title={missing.has(c.id) ? t("verplicht.leeg", { veld: c.name }) : undefined}
          >
            <BoardCell
              rowId={row.id}
              column={c}
              value={row.props[c.id] ?? null}
              people={people}
              editable={editable && !roCols.has(c.id)}
              onChange={(value) => void h.current.api.updateRow(row.id, { props: { [c.id]: value } })}
              onCreateOption={(name) => h.current.api.createOption(c.id, name)}
            />
          </td>
        ))}
        <PrivateCells rowId={row.id} cel={(n, cls) => cellProps(lijn, columns.length + 1 + n, cls)} />
        <td />
      </tr>
    );
  },
  (a, b) =>
    a.r === b.r &&
    a.lijn === b.lijn &&
    a.rowNumber === b.rowNumber &&
    a.colsKey === b.colsKey &&
    a.schema === b.schema &&
    a.people === b.people &&
    a.editable === b.editable &&
    a.roKey === b.roKey &&
    a.dueId === b.dueId &&
    a.statusId === b.statusId &&
    a.today === b.today &&
    a.selected === b.selected &&
    a.over === b.over &&
    a.into === b.into &&
    a.expanded === b.expanded &&
    a.subCount === b.subCount &&
    a.gridKey === b.gridKey &&
    a.menuKey === b.menuKey &&
    sameRow(a.row, b.row),
);
