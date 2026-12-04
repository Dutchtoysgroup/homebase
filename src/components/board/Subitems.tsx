"use client";

import { useState } from "react";
import { ListTree, ChevronDown, ChevronRight, Trash2 } from "lucide-react";
import { type DbSchema, type Property, type Row } from "@/lib/db-model";
import { type People } from "@/components/database/cells";
import { type DatabaseApi } from "@/components/database/useDatabase";
import { type RuleTarget } from "./RulesDialog";
import { AddColumn, ColumnHeader } from "./columns";
import { ItemTitle } from "./Group";
import { BoardCell } from "./cells";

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
