"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { LockKeyhole, Pencil, Trash2 } from "lucide-react";
import { privateColumnsAction, savePrivateColumnAction, deletePrivateColumnAction, setPrivateCellAction } from "@/app/private-columns";
import { Popover } from "@/components/database/Popover";
import { showToast } from "@/components/Toast";
import type { PrivateColumn } from "@/lib/personal-columns";
import type { Row } from "@/lib/db-model";
import { t } from "@/lib/teksten";
import { SortToggle } from "./columns";

const order = new Intl.Collator("nl", { numeric: true, sensitivity: "base" });
const error = () => showToast(t("prive.fout"), { error: true });
export const PRIVATE_WIDTH = 185;

export function usePrivateColumns(boardId: string, initial?: PrivateColumn[]) {
  const [columns, setColumns] = useState<PrivateColumn[]>(initial ?? []);
  const [failed, setFailed] = useState(false);
  const [sort, setSort] = useState<{ id: string; dir: "asc" | "desc" }>();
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
  const save = async (name: string, columnId?: string) => {
    const saved = await savePrivateColumnAction({ name, boardId, columnId });
    revision.current++;
    setColumns(all => columnId ? all.map(c => c.id === columnId ? { ...c, ...saved } : c)
      : [...all.filter(c => c.id !== saved.id), { ...saved, values: {} }]);
  };
  const remove = async (column: PrivateColumn) => {
    if (!confirm(t("prive.wissen", { naam: column.name }))) return;
    try {
      await deletePrivateColumnAction(boardId, column.id);
      revision.current++;
      setColumns(all => all.filter(c => c.id !== column.id));
      setSort(s => s?.id === column.id ? undefined : s);
    } catch { error(); }
  };
  const change = async (columnId: string, rowId: string, value: string) => {
    const saved = await setPrivateCellAction({ boardId, columnId, rowId, value });
    revision.current++;
    setColumns(all => all.map(c => c.id === columnId ? { ...c, values: { ...c.values, [rowId]: saved.value } } : c));
  };
  const sortRows = useMemo(() => {
    const col = columns.find(c => c.id === sort?.id);
    if (!col || !sort) return (rows: Row[]) => rows;
    return (rows: Row[]) => [...rows].sort((a, b) => {
      const l = col.values[a.id], r = col.values[b.id];
      if (!l || !r) return Number(!!r) - Number(!!l);
      return (sort.dir === "asc" ? 1 : -1) * order.compare(l, r);
    });
  }, [columns, sort]);
  const toggle = (id: string) => setSort(prev => prev?.id !== id ? { id, dir: "asc" }
    : prev.dir === "asc" ? { id, dir: "desc" } : undefined);
  return { columns, save, change, remove, sort, toggle, sortRows, failed, load };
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
          <button type="button" className="icon-btn" aria-label={t("prive.verwijder") + " " + c.name} onClick={() => { clear(); void data.remove(c); }}><Trash2 /></button>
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

export function PrivateCells({ rowId }: { rowId: string }) {
  const data = useContext(PrivateContext);
  return data?.columns.map(c => <td key={c.id} className="mb-private">
    <input key={c.values[rowId] ?? ""} defaultValue={c.values[rowId] ?? ""} aria-label={t("prive.titel") + " · " + c.name}
      maxLength={1000} autoComplete="off" onKeyDown={e => {
        e.stopPropagation();
        if (e.key === "Escape") e.currentTarget.value = c.values[rowId] ?? "";
        if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
      }}
      onBlur={async e => {
        const input = e.currentTarget;
        const before = c.values[rowId] ?? "";
        if (input.value.trim() === before) { input.value = before; return; }
        input.readOnly = true;
        try { await data.change(c.id, rowId, input.value); }
        catch { input.value = before; error(); }
        finally { input.readOnly = false; }
      }} />
  </td>);
}
