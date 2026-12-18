"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Link2, Pencil, X } from "lucide-react";
import { listPlacementsAction, placeItemAction, unplaceItemAction } from "@/app/placements";
import { ItemLink } from "@/components/ItemPanel";
import { ItemPicker } from "@/components/ItemPicker";
import { ROWS_CHANGED } from "@/components/database/useDatabase";
import type { Option } from "@/lib/db-model";
import type { Placement } from "@/lib/placements";
import { t } from "@/lib/teksten";

export function usePlacements(boardId: string, initial?: Placement[]) {
  const [links, setLinks] = useState<Placement[]>(initial ?? []);
  const [editing, edit] = useState<Placement | "new" | null>(null);
  const latest = useRef(0);
  const reload = useCallback(() => {
    if (document.visibilityState === "hidden") return;
    const id = ++latest.current;
    listPlacementsAction(boardId).then(next => { if (id === latest.current) setLinks(next); })
      .catch(() => { if (id === latest.current) setLinks([]); });
  }, [boardId]);
  useEffect(() => {
    if (!initial) reload();
    const timer = setInterval(reload, 30000);
    window.addEventListener("focus", reload);
    window.addEventListener(ROWS_CHANGED, reload);
    return () => {
      latest.current++;
      clearInterval(timer);
      window.removeEventListener("focus", reload);
      window.removeEventListener(ROWS_CHANGED, reload);
    };
  }, [reload, initial]);
  return { links, edit, editing, reload };
}

export const PlacementContext = createContext<Pick<ReturnType<typeof usePlacements>, "links" | "edit"> | null>(null);
export function usePlacedRows(groupId: string, count: number) {
  const data = useContext(PlacementContext);
  const slots = new Map<number, Placement[]>();
  let total = 0;
  for (const link of data?.links ?? []) {
    if (link.groupId !== groupId) continue;
    const index = Math.min(count, link.position);
    slots.set(index, [...(slots.get(index) ?? []), link]);
    total++;
  }
  const render = (index: number, span: number) => slots.get(index)?.map(link =>
    <tr key={link.rowId} className="mb-linked">
      <td className="mb-edge"><Link2 size={14} aria-label={t("plaats.titel")} /></td>
      <td className="mb-title"><ItemLink id={link.rowId} updates>{link.title || t("item.naamloos")}</ItemLink></td>
      <td colSpan={span - 2}><div className="mb-link-body">
        <span className="muted">{link.sourceTitle}</span>
        {link.status && <span className="tag neutral">{link.status}</span>}
        {link.due && <time dateTime={link.due}>{link.due.replace(/^(\d{4})-(\d{2})-(\d{2})/, "$3-$2-$1").replace("T", " ")}</time>}
        {link.editable && <button className="icon-btn" type="button" aria-label={t("plaats.wijzig")} title={t("plaats.wijzig")}
          onClick={() => data?.edit(link)}><Pencil size={14} /></button>}
      </div></td>
    </tr>);
  return { total, render, positions: [...slots.keys()].join(",") };
}

export function PlacementDialog({ boardId, groups, current, onClose, reload }: {
  boardId: string; groups: Option[]; current: Placement | "new"; onClose: () => void; reload: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const link = current === "new" ? null : current;
  const [item, setItem] = useState(link ? { id: link.rowId, title: link.title } : null);
  const [groupId, group] = useState(link?.groupId ?? groups[0]?.id ?? "");
  const [position, setPosition] = useState(link?.position ?? 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);
  const save = async (remove: boolean) => {
    if (!item || busy) return;
    setError(false);
    setBusy(true);
    try {
      if (remove) await unplaceItemAction(boardId, item.id);
      else await placeItemAction({ boardId, rowId: item.id, groupId, position });
      reload();
      onClose();
    } catch { setError(true); }
    finally { setBusy(false); }
  };
  return <dialog className="mb-dialog" ref={ref} onClose={onClose} aria-label={t("plaats.titel")}>
    <header><h2>{t("plaats.titel")}</h2><button className="icon-btn" onClick={onClose} aria-label={t("snel.sluit")}><X /></button></header>
    <div className="pop-form">
      <p className="muted pop-note">{t("plaats.uitleg")}</p>
      {!item ? <ItemPicker onPick={setItem} /> : <>
        <strong>{item.title}</strong>
        {!link && <button className="btn ghost small" type="button" disabled={busy}
          onClick={() => { setItem(null); setError(false); }}>{t("snel.wijzig")}</button>}
        {error && <span role="alert">{t("plaats.anders")}</span>}
        <label>{t("plaats.groep")}<select className="pop-input" value={groupId} onChange={e => group(e.target.value)}>
          {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select></label>
        <label>{t("plaats.positie")}<input className="pop-input" type="number" min={0} step={1} value={position}
          onChange={e => setPosition(Number(e.target.value))} /></label>
        <button type="button" className="btn primary" disabled={!groupId || busy || position < 0 || position > 1000000 || !Number.isInteger(position)} onClick={() => save(false)}>{t("plaats.bewaar")}</button>
        {link && <button type="button" className="btn ghost" disabled={busy} onClick={() => save(true)}>{t("plaats.weg")}</button>}
      </>}
    </div>
  </dialog>;
}
