"use client";

import { t } from "@/lib/teksten";
import { AddItemInput } from "./AddItemInput";
import { useState } from "react";
import { ListTree, ChevronDown, ChevronRight, GripVertical, Trash2 } from "lucide-react";
import { type DbSchema, type Property, type Row } from "@/lib/db-model";
import { type People } from "@/components/database/cells";
import { type DatabaseApi } from "@/components/database/useDatabase";
import { type RuleTarget } from "./RulesDialog";
import { AddColumn, ColumnHeader } from "./columns";
import { ItemTitle } from "./Group";
import { PrivateCells, PrivateCols, PrivateHeaders, usePrivateCount } from "./PrivateColumns";
import { BoardCell } from "./cells";
import { SUB_DRAG } from "./board-model";
import type { Toevoegen } from "./nieuw-item";
import type { Regel } from "@/lib/invoer-model";
import { stableKey } from "@/lib/optimistisch";

/** Subitems onder een item: het knopje met het aantal en de tabel met eigen kolommen. */

/** Knopje vóór de naam: aantal subitems, en klikken klapt ze uit (of opent "subitem toevoegen"). */
export function SubitemToggle({ count, open, canAdd, onClick }: { count: number; open: boolean; canAdd: boolean; onClick: () => void }) {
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
export function SubitemRows({
  parent,
  rowNumber,
  rows,
  cellProps,
  vanaf,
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
  leest,
  onMove,
  onDelete,
}: {
  parent: Row;
  rowNumber?: number;
  rows: Row[];
  /** De subitems doen mee in het raster van de groep (BO-11): de eerste staat op regel `vanaf`. */
  cellProps: (r: number, c: number, className: string) => React.TdHTMLAttributes<HTMLTableCellElement>;
  vanaf: number;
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
  /** Eén of meer subitems, met wat er uit de regel gelezen is (een dag, @naam). */
  onAdd: (items: { titel: string; regel?: Regel }[]) => void;
  leest: Pick<Toevoegen, "kolommen" | "personen" | "haalPersonen">;
  /** Een gesleept subitem hier loslaten (vóór `beforeId`, of achteraan). Niet gegeven = deze groep neemt niets aan. */
  onMove?: (subId: string, beforeId: string | null) => void;
  onDelete: (row: Row) => void;
}) {
  const privateCount = usePrivateCount();
  const [over, setOver] = useState<string | null>(null);
  const accepts = (e: React.DragEvent) => Boolean(onMove) && e.dataTransfer.types.includes(SUB_DRAG);
  const dropAt = (beforeId: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!accepts(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      setOver(beforeId ?? "");
    },
    onDragLeave: () => setOver((o) => (o === (beforeId ?? "") ? null : o)),
    onDrop: (e: React.DragEvent) => {
      if (!accepts(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(null);
      const id = e.dataTransfer.getData(SUB_DRAG);
      if (id && id !== beforeId) onMove!(id, beforeId);
    },
  });
  // Slepen aan de greep of aan de naam (die is ook een link: zo blijft hij als link in een pagina te zetten).
  const dragStart = (r: Row) => (e: React.DragEvent) => {
    const el = e.target;
    if (!editable || !(el instanceof Element) || !el.closest(".mb-sub-grip, a.row-link")) return;
    e.dataTransfer.setData(SUB_DRAG, r.id);
    e.dataTransfer.effectAllowed = "all";
  };
  const canEditSchema = Boolean(api.data?.canEditSchema);
  return (
    <tr className="mb-sub-wrap" aria-rowindex={rowNumber}>
      <td className="mb-edge" />
      <td colSpan={colSpan - 1} className="mb-sub-cell">
        <div className="mb-sub-scroll">
          <table className="mb-table mb-subtable" aria-label={`Subitems van ${parent.title || "Naamloos"}`}>
            <colgroup>
              <col className="mb-c-title" />
              {columns.map((c) => <col key={c.id} className={`mb-c-${c.type}`} />)}
              <PrivateCols />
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
                <PrivateHeaders />
                <th className="mb-add-col">{canEditSchema && <AddColumn api={api} schema={schema} level="subitem" />}</th>
              </tr>
            </thead>
            <tbody {...dropAt(null)}>
              {rows.map((r, i) => (
                <tr key={stableKey(r.id)} className={"mb-sub-row" + (over === r.id ? " mb-drop-before" : "")} onDragStart={dragStart(r)} {...dropAt(r.id)}>
                  <td {...cellProps(vanaf + i, 0, "mb-title")}>
                    <div className="mb-title-wrap">
                      {editable && (
                        <span className="mb-handle mb-sub-grip" draggable title={t("subitem.slepen")}>
                          <GripVertical aria-hidden />
                        </span>
                      )}
                      <ItemTitle row={r} editable={editable} onRename={(title) => void api.updateRow(r.id, { title })} />
                      {editable && (
                        <button type="button" className="icon-btn mb-sub-delete" aria-label={`Subitem ${r.title || "Naamloos"} verwijderen`} onClick={() => onDelete(r)}>
                          <Trash2 aria-hidden />
                        </button>
                      )}
                    </div>
                  </td>
                  {columns.map((c, k) => (
                    <td key={c.id} {...cellProps(vanaf + i, k + 1, `mb-cell mb-t-${c.type}`)}>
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
                  <PrivateCells rowId={r.id} cel={(n, cls) => cellProps(vanaf + i, columns.length + 1 + n, cls)} />
                  <td />
                </tr>
              ))}
              {editable && (
                <tr className={"mb-sub-row mb-add-row" + (over === "" ? " mb-drop-before" : "")}>
                  <td colSpan={columns.length + 2 + privateCount}>
                    <AddItemInput
                      placeholder={t("item.subitemNieuw")}
                      label={t("item.subitemToevoegenAan", { naam: parent.title || t("item.naamloos") })}
                      autoFocus={rows.length === 0}
                      onAdd={onAdd}
                      similar={rows}
                      leest={leest}
                      plakken
                      subitems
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
