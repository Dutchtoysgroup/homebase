"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { LockKeyhole, Pencil, Trash2 } from "lucide-react";
import { privateColumnsAction, restorePrivateColumnAction, savePrivateColumnAction, deletePrivateColumnAction, setPrivateCellAction } from "@/app/private-columns";
import { Cell } from "@/components/database/cells";
import { Popover } from "@/components/database/Popover";
import { opslaan } from "@/components/opslaan";
import { showToast } from "@/components/Toast";
import { offerUndo, rememberUndo, useUndoScope } from "@/components/UndoLayer";
import type { PrivateColumn } from "@/lib/personal-columns";
import type { Property, Row } from "@/lib/db-model";
import { withRealId } from "@/lib/optimistisch";
import { t } from "@/lib/teksten";
import { SortToggle } from "./columns";
import { PRIVE, PRIVE_MAX, type PriveCellen } from "./grid";

const order = new Intl.Collator("nl", { numeric: true, sensitivity: "base" });
export const PRIVATE_WIDTH = 185;
type Sorting = { id: string; dir: "asc" | "desc" };
const SORT_KEY = (boardId: string) => `homebase:bord:prive-sortering:${boardId}`;

/**
 * Je eigen privékolommen op een bord. In het raster zijn het gewone tekstkolommen achteraan (BO-13): pijltjes, typen,
 * kopiëren en plakken. Invullen is meteen te zien en gaat op de ongedaan-stapel; de sortering onthoudt deze browser.
 */
export function usePrivateColumns(boardId: string, initial?: PrivateColumn[]) {
  const [columns, setColumns] = useState<PrivateColumn[]>(initial ?? []);
  const [failed, setFailed] = useState(false);
  const [sort, setSort] = useState<Sorting>();
  const latest = useRef(columns);
  latest.current = columns;
  const revision = useRef(0);
  const load = useCallback(() => {
    const n = ++revision.current;
    privateColumnsAction(boardId).then(cols => {
      if (revision.current !== n) return;
      setFailed(false);
      setColumns(prev => JSON.stringify(prev) === JSON.stringify(cols) ? prev : cols);
    }).catch(() => { if (revision.current === n) { setFailed(true); setColumns([]); } });
  }, [boardId]);
  useEffect(() => {
    if (!initial) load();
    window.addEventListener("focus", load);
    return () => { revision.current++; window.removeEventListener("focus", load); };
  }, [load, initial]);
  // Terugdraaien kan ook als je intussen op een ander bord bent; staat dit bord open, dan haalt het de waarden op.
  const undoScope = `prive:${boardId}`;
  useUndoScope(undoScope, { reload: load });

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SORT_KEY(boardId));
      setSort(saved ? JSON.parse(saved) : undefined);
    } catch { /* geen opslag */ }
  }, [boardId]);
  const keepSort = (next: Sorting | undefined) => {
    setSort(next);
    try {
      if (next) localStorage.setItem(SORT_KEY(boardId), JSON.stringify(next));
      else localStorage.removeItem(SORT_KEY(boardId));
    } catch { /* geen opslag */ }
  };

  const save = async (name: string, columnId?: string) => {
    const saved = await savePrivateColumnAction({ name, boardId, columnId });
    revision.current++;
    setColumns(all => columnId ? all.map(c => c.id === columnId ? { ...c, ...saved } : c)
      : [...all.filter(c => c.id !== saved.id), { ...saved, values: {} }]);
  };
  /** Meteen weg, met Ongedaan maken: de kolom komt terug op zijn plek, met al je waarden. */
  const remove = (column: PrivateColumn) => {
    const at = latest.current.findIndex(c => c.id === column.id);
    void opslaan({
      key: `prive:${column.id}`,
      apply: () => { revision.current++; setColumns(all => all.filter(c => c.id !== column.id)); },
      send: () => deletePrivateColumnAction(boardId, column.id),
      commit: (gone) => {
        revision.current++;
        offerUndo(t("prive.weg", { naam: column.name }), {
          label: t("prive.terug", { naam: column.name }),
          scope: undoScope,
          run: async () => {
            await restorePrivateColumnAction(boardId, gone);
            return { restored: 1, skipped: 0, reload: true };
          },
        });
      },
      revert: () => setColumns(all => all.some(c => c.id === column.id) ? all : [...all.slice(0, at), column, ...all.slice(at)]),
    });
  };
  const change = useCallback((columnId: string, rowId: string, raw: string, opts: { undo?: false } = {}) => {
    const value = raw.trim();
    const was = latest.current.find(c => c.id === columnId)?.values[rowId] ?? "";
    if (value === was) return;
    const put = (next: string, onlyIf?: string) => {
      revision.current++;
      const fn = (all: PrivateColumn[]) => all.map(c => c.id === columnId && (onlyIf === undefined || (c.values[rowId] ?? "") === onlyIf)
        ? { ...c, values: { ...c.values, [rowId]: next } } : c);
      latest.current = fn(latest.current);
      setColumns(fn);
    };
    let lost = false;
    const send = (next: string, expected?: string) => withRealId(rowId, id => setPrivateCellAction({ boardId, columnId, rowId: id, value: next, expected }));
    const remember = () => {
      lost = false;
      if (opts.undo === false) return;
      rememberUndo({
        label: t("ongedaanBord.veld", { veld: latest.current.find(c => c.id === columnId)?.name ?? t("opslaan.veld") }),
        scope: undoScope,
        isEmpty: () => lost,
        run: async () => {
          const r = await send(was, value);
          return r?.changed ? { restored: 1, skipped: 0, reload: true } : { restored: 0, skipped: 1, reload: true };
        },
      });
    };
    void opslaan({
      key: `prive:${columnId}:${rowId}`,
      apply: () => { remember(); put(value); },
      send: () => send(value),
      commit: (r) => {
        revision.current++;
        // Een net toegevoegd item heeft nu zijn echte id: de waarde verhuist mee.
        if (r && r.rowId !== rowId) setColumns(all => all.map(c => c.id === columnId ? { ...c, values: { ...c.values, [r.rowId]: r.value } } : c));
      },
      revert: () => { lost = true; put(was, value); },
    });
  }, [boardId, undoScope]);
  /** De kolommen voor het raster, en hoe het de waarden leest en schrijft. */
  const shape = JSON.stringify(columns.map(c => [c.id, c.name]));
  const grid = useMemo(() => (JSON.parse(shape) as [string, string][]).map(([id, name]): Property => ({ id: PRIVE + id, name, type: "text" })), [shape]);
  const cells: PriveCellen = useMemo(() => ({
    waarde: (rowId, id) => latest.current.find(c => PRIVE + c.id === id)?.values[rowId] ?? "",
    zet: (rowId, id, value, opts) => change(id.slice(PRIVE.length), rowId, value, opts),
  }), [change]);
  const sortRows = useMemo(() => {
    const col = columns.find(c => c.id === sort?.id);
    if (!col || !sort) return (rows: Row[]) => rows;
    return (rows: Row[]) => [...rows].sort((a, b) => {
      const l = col.values[a.id], r = col.values[b.id];
      if (!l || !r) return Number(!!r) - Number(!!l);
      return (sort.dir === "asc" ? 1 : -1) * order.compare(l, r);
    });
  }, [columns, sort]);
  const toggle = (id: string) => keepSort(sort?.id !== id ? { id, dir: "asc" }
    : sort.dir === "asc" ? { id, dir: "desc" } : undefined);
  return { columns, save, remove, sort, toggle, sortRows, failed, load, grid, cells };
}

export const PrivateContext = createContext<ReturnType<typeof usePrivateColumns> | null>(null);
export const usePrivateCount = () => useContext(PrivateContext)?.columns.length ?? 0;

export function PrivateMenu() {
  const data = useContext(PrivateContext)!;
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string>();
  const [busy, setBusy] = useState(false);
  const clear = () => { setName(""); setEditing(undefined); };
  return (
    <Popover label={t("prive.titel")} triggerClassName="btn ghost small" onClose={clear} width={315}
      trigger={<><LockKeyhole aria-hidden /> {t("prive.titel")}</>}>
      {close => <div className="pop-form">
        <p className="muted pop-note">{t("prive.hint")}</p>
        {data.failed ? <button className="btn" type="button" onClick={data.load}>{t("terug.opnieuw")}</button> :
          <form className="pop-form" onSubmit={async e => {
            e.preventDefault();
            if (busy || !name.trim()) return;
            setBusy(true);
            try { await data.save(name, editing); clear(); close(); }
            catch { showToast(t("prive.naamFout"), { error: true }); }
            finally { setBusy(false); }
          }}>
            <input autoFocus className="pop-input" aria-label={t("prive.naam")} placeholder={t("prive.naam")} value={name}
              onChange={e => setName(e.target.value)} maxLength={64} autoComplete="off" />
            <button type="submit" className="btn primary small" disabled={busy || !name.trim()}>{t(editing ? "prive.hernoem" : "prive.nieuw")}</button>
          </form>}
        {data.columns.map(c => <div key={c.id} className="filter-row">
          <span style={{ flex: 1, overflowWrap: "anywhere" }}>{c.name}</span>
          <button type="button" className="icon-btn" aria-label={t("prive.hernoem") + " " + c.name} onClick={() => { setEditing(c.id); setName(c.name); }}><Pencil /></button>
          <button type="button" className="icon-btn" aria-label={t("prive.verwijder") + " " + c.name} onClick={() => { clear(); data.remove(c); }}><Trash2 /></button>
        </div>)}
      </div>}
    </Popover>
  );
}

export function PrivateCols() {
  return useContext(PrivateContext)?.columns.map(c => <col key={c.id} style={{ width: PRIVATE_WIDTH }} />);
}

export function PrivateHeaders() {
  const data = useContext(PrivateContext);
  return data?.columns.map(c => <th key={c.id} className="mb-private" title={t("prive.hint")}>
    <span className="mb-private-label"><LockKeyhole size={13} aria-label={t("prive.titel")} /> <span>{c.name}</span></span>
    <SortToggle name={c.name} dir={data.sort?.id === c.id ? data.sort.dir : null} onSort={() => data.toggle(c.id)} />
  </th>);
}

/** De privécellen van een regel; `cel` geeft de rastereigenschappen van de n-de privékolom. */
export function PrivateCells({ rowId, cel }: { rowId: string; cel: (n: number, className: string) => React.TdHTMLAttributes<HTMLTableCellElement> }) {
  const data = useContext(PrivateContext);
  return data?.columns.map((c, n) => <td key={c.id} {...cel(n, "mb-cell mb-t-text mb-private")}>
    <Cell property={data.grid[n]!} value={c.values[rowId] || null} people={NOBODY} editable maxLength={PRIVE_MAX}
      onChange={value => data.cells.zet(rowId, PRIVE + c.id, String(value ?? ""))} fit />
  </td>);
}
const NOBODY: [] = [];
