"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Link2, ListTree, MoreHorizontal, Pencil, X } from "lucide-react";
import { listPlacementsAction, placeItemAction, unplaceItemAction } from "@/app/placements";
import { ItemLink } from "@/components/ItemPanel";
import { ItemPicker } from "@/components/ItemPicker";
import { liveConnected, watchPlacements } from "@/components/database/live-client";
import type { Option, Property, Row } from "@/lib/db-model";
import type { GeplaatsteRegel } from "@/lib/raster-lijnen";
import type { People } from "@/components/database/cells";
import { Popover } from "@/components/database/Popover";
import { ROWS_CHANGED, undoStep, type DatabaseApi } from "@/components/database/useDatabase";
import { showToast } from "@/components/Toast";
import { opslaan } from "@/components/opslaan";
import { isNetworkError } from "@/lib/sync-queue";
import { BoardCell } from "./cells";
import { dueState, type CountedRow } from "./board-model";
import type { Placement } from "@/lib/placements";
import { t } from "@/lib/teksten";

export function usePlacements(boardId: string, initial?: Placement[]) {
  const [links, setLinks] = useState<Placement[]>(initial ?? []);
  const [editing, edit] = useState<Placement | "new" | null>(null);
  const latest = useRef(0);
  const lastRead = useRef(initial ? Date.now() : 0);
  const hasLinks = useRef(Boolean(initial?.length));
  const reload = useCallback(() => {
    if (document.visibilityState === "hidden") return;
    const id = ++latest.current;
    listPlacementsAction(boardId).then(next => {
      if (id !== latest.current) return;
      hasLinks.current = next.length > 0;
      lastRead.current = Date.now();
      setLinks(prev => JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
    }).catch(() => {
      if (id !== latest.current) return;
      lastRead.current = 0;
      setLinks([]);
    });
  }, [boardId]);
  useEffect(() => {
    if (!initial) reload();
    const stop = watchPlacements(boardId, reload);
    // De inhoud van een gekoppeld item kan op een ander bord veranderen. Controleer die
    // elke 30 s. Zonder koppelingen volstaan seintjes, focus en een vangnet voor gemiste wijzigingen.
    const timer = setInterval(() => {
      if (hasLinks.current || !liveConnected(boardId) || Date.now() - lastRead.current >= 120_000) reload();
    }, 30_000);
    window.addEventListener("focus", reload);
    window.addEventListener(ROWS_CHANGED, reload);
    return () => {
      latest.current++;
      stop();
      clearInterval(timer);
      window.removeEventListener("focus", reload);
      window.removeEventListener(ROWS_CHANGED, reload);
    };
  }, [boardId, reload, initial]);
  return { links, edit, editing, reload, change: setLinks };
}

/** Alleen op het scherm (F6): plaatsingen meteen aanpassen terwijl de server nog bezig is. */
type ChangeLinks = (fn: (links: Placement[]) => Placement[]) => void;

/** De plaatsing van één item vervangen of toevoegen, op volgorde van positie (zoals de server ze geeft). */
const withLink = (links: Placement[], link: Placement) =>
  [...links.filter((l) => l.rowId !== link.rowId), link].sort((a, b) => a.position - b.position);

/** Wat de server bij een weigering gooit, is geen tekst voor de gebruiker; dit wel. */
const placeResult = (p: Promise<unknown>) =>
  p.then(
    () => ({ ok: true as const }),
    (e) => (isNetworkError(e) ? Promise.reject(e) : { ok: false as const, error: t("plaats.anders") }),
  );

/** Wat het bord met geplaatste items doet: tonen, de plaatsing aanpassen en weghalen (met Ongedaan maken). */
export const PlacementContext = createContext<(Pick<ReturnType<typeof usePlacements>, "links" | "edit"> & { remove?: (link: Placement) => void }) | null>(null);

/**
 * Alleen hier weghalen, met Ongedaan maken (besluit 27): een melding met knop, en Ctrl+Z op het bord. Terugzetten
 * plaatst het item weer in dezelfde groep op dezelfde plek.
 */
export async function removePlacement(link: Placement, reload: () => void, api?: Pick<DatabaseApi, "remember" | "undo">, change?: ChangeLinks) {
  const name = link.title || t("item.naamloos");
  // Meteen weg (F6); lukt het niet, dan staat hij weer op zijn plek met "Niet opgeslagen · Opnieuw".
  const outcome = await opslaan({
    key: `plaats:${link.boardId}:${link.rowId}`,
    apply: () => change?.((links) => links.filter((l) => l.rowId !== link.rowId)),
    send: () => placeResult(unplaceItemAction(link.boardId, link.rowId)),
    failure: (r) => !r.ok && r.error,
    revert: () => change?.((links) => withLink(links, link)),
  });
  if (!outcome.ok) return false;
  reload();
  const back = async () => {
    await placeItemAction({ boardId: link.boardId, rowId: link.rowId, groupId: link.groupId, position: link.position });
    reload();
  };
  const stepId = api?.remember({ label: t("bordRij.terug", { item: name }), run: async () => { await back(); return { restored: 1, skipped: 0 }; } }) ?? null;
  showToast(t("bordRij.weggehaald", { item: name }), {
    action: {
      label: t("ongedaan"),
      run: () => {
        if (api && stepId) undoStep(api, stepId, true);
        else void back().then(() => showToast(t("bordRij.terug", { item: name })), () => showToast(t("plaats.anders"), { error: true }));
      },
    },
  });
  return true;
}

/** Wat een geplaatste regel van de groep nodig heeft om net zo uit te lijnen als de andere regels. */
export interface PlacedRowContext {
  columns: Property[];
  statusId?: string;
  dueId?: string;
  people: People;
  today: string;
  privateCount: number;
  /** De eigenschappen van een rastercel: de regel loopt mee met de pijltjes (BO-11). */
  cellProps: (r: number, c: number, className: string) => React.TdHTMLAttributes<HTMLTableCellElement>;
  /** Op welke regel van het raster dit item staat. */
  lijn: (rowId: string) => number;
  /** Bewerkbaar bord: de andere regels hebben dan vooraan een knop voor subitems; hier houdt een lege plek de naam op één lijn. */
  editable: boolean;
}

/** Een geplaatst item als getelde regel voor de kop en de voet van de groep (besluit 27). */
export const placedCounted = (link: Placement): CountedRow => ({ group: link.statusGroup ?? null, due: link.dueValue });

export function usePlacedRows(groupId: string, count: number) {
  const data = useContext(PlacementContext);
  const all = data?.links;
  const { slots, links } = useMemo(() => {
    const slots = new Map<number, Placement[]>();
    const links: Placement[] = [];
    for (const link of all ?? []) {
      if (link.groupId !== groupId) continue;
      const index = Math.min(count, link.position);
      slots.set(index, [...(slots.get(index) ?? []), link]);
      links.push(link);
    }
    return { slots, links };
  }, [all, groupId, count]);
  const render = (index: number, ctx: PlacedRowContext) => slots.get(index)?.map(link =>
    <PlacedRow key={link.rowId} link={link} ctx={ctx} onEdit={data?.edit} onRemove={data?.remove} />);
  return { total: links.length, links, slots, render, positions: [...slots.keys()].join(",") };
}

/** De kolommen en waarden van een geplaatst item: de eigenaar, de status (met zijn eigen kleur) en de deadline. */
export function placedCells(link: Placement, columns: Property[], statusId?: string, dueId?: string): GeplaatsteRegel {
  const owner = columns.find((c) => c.type === "person");
  const status: Option | null = link.status ? { id: `placed-${link.rowId}`, name: link.status, color: (link.statusColor ?? "gray") as Option["color"] } : null;
  const props: Row["props"] = {};
  if (statusId && status) props[statusId] = status.id;
  if (dueId) props[dueId] = link.dueValue;
  if (owner) props[owner.id] = link.owners;
  return {
    row: { id: link.rowId, title: link.title, props },
    kolommen: columns.map((c) => (c.id === statusId ? { ...c, options: status ? [status] : [] } : c)),
  };
}

/**
 * Een item van een ander bord als gewone regel (besluit 27, BO-12): dezelfde kolommen en uitlijning als de andere
 * regels. De eigenaar, de status (met zijn eigen kleur) en de deadline komen van het bronbord; aanpassen doe je in het
 * item zelf. In de naamkolom een klein label "van <bord>".
 */
function PlacedRow({ link, ctx, onEdit, onRemove }: { link: Placement; ctx: PlacedRowContext; onEdit?: (link: Placement) => void; onRemove?: (link: Placement) => void }) {
  const { columns, statusId, dueId, people, today, privateCount, editable, cellProps } = ctx;
  const { row, kolommen } = placedCells(link, columns, statusId, dueId);
  const r = ctx.lijn(link.rowId);
  const name = link.title || t("item.naamloos");
  const due = dueState(link.dueValue, link.statusGroup ?? null, today);
  const cell = (c: Property) => {
    if (!(c.id in row.props) && c.id !== statusId) return null;
    return <BoardCell column={c} value={row.props[c.id] ?? null} people={people} editable={false} onChange={noop} onCreateOption={none} />;
  };
  return (
    <tr className="mb-placed">
      <td className="mb-edge"><Link2 size={14} aria-hidden /></td>
      <td {...cellProps(r, 0, "mb-title")}>
        <div className="mb-title-wrap">
          {editable && <span className="mb-sub-toggle mb-sub-space" aria-hidden><ChevronRight /><ListTree /></span>}
          <span className="mb-title-inner" title={t("bordRij.vanUitleg", { bord: link.sourceTitle ?? "" })}>
            <ItemLink id={link.rowId} className="row-link">{name}</ItemLink>
            <span className="mb-from">{t("bordRij.van", { bord: link.sourceTitle ?? "" })}</span>
          </span>
        </div>
        <Popover label={t("bordRij.menu", { item: name })} triggerClassName="icon-btn mb-item-menu" trigger={<MoreHorizontal aria-hidden />} width={230}>
          {(close) => (
            <div className="menu">
              <ItemLink id={link.rowId} className="menu-item" onClick={close}>{t("bordRij.openen")}</ItemLink>
              {/* Net geplaatst (F6): het bronbord is pas bekend als de server antwoordt. */}
              {link.sourceId && <Link href={`/p/${link.sourceId}`} className="menu-item" onClick={close}>{t("bordRij.naarBord", { bord: link.sourceTitle ?? "" })}</Link>}
              {link.editable && onEdit && (
                <button type="button" className="menu-item" onClick={() => { close(); onEdit(link); }}>
                  <Pencil aria-hidden /> {t("plaats.wijzig")}
                </button>
              )}
              {link.editable && onRemove && (
                <button type="button" className="menu-item" onClick={() => { close(); onRemove(link); }}>
                  <X aria-hidden /> {t("plaats.weg")}
                </button>
              )}
            </div>
          )}
        </Popover>
      </td>
      {kolommen.map((c, i) => (
        <td key={c.id} {...cellProps(r, i + 1, `mb-cell mb-t-${c.type}` + (c.id === dueId && due ? ` mb-due-${due}` : ""))}>{cell(c)}</td>
      ))}
      {privateCount > 0 && <td colSpan={privateCount} />}
      <td />
    </tr>
  );
}

const noop = () => {};
const none = () => null;

export function PlacementDialog({ boardId, groups, itemsIn, current, onClose, reload, api, change }: {
  boardId: string;
  /** De eigen items van een groep, zoals ze op het bord staan: daar kies je de plek tussen. */
  itemsIn: (groupId: string) => { id: string; title: string }[]; groups: Option[]; current: Placement | "new"; onClose: () => void; reload: () => void;
  api?: Pick<DatabaseApi, "remember" | "undo">;
  change?: ChangeLinks;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const link = current === "new" ? null : current;
  const [item, setItem] = useState<{ id: string; title: string; board?: string } | null>(link ? { id: link.rowId, title: link.title } : null);
  const [groupId, group] = useState(link?.groupId ?? groups[0]?.id ?? "");
  const [position, setPosition] = useState(link?.position ?? 0);
  const items = itemsIn(groupId);
  useEffect(() => { ref.current?.showModal(); }, []);
  /**
   * Meteen klaar (F6, BO-8): de dialoog gaat dicht en het item staat direct op zijn plek; de server volgt. Lukt het
   * niet, dan gaat het item weer weg (of terug naar waar het stond) met "Niet opgeslagen · Opnieuw".
   */
  const save = (remove: boolean) => {
    if (!item) return;
    onClose();
    if (remove && link) return void removePlacement(link, reload, api, change);
    const draft: Placement = link
      ? { ...link, groupId, position }
      : {
          boardId, rowId: item.id, title: item.title, sourceId: "", sourceTitle: item.board ?? "", groupId, position,
          status: null, due: null, editable: false, statusColor: null, statusGroup: null, dueValue: null, owners: [],
        };
    void opslaan({
      key: `plaats:${boardId}:${item.id}`,
      apply: () => change?.((links) => withLink(links, draft)),
      send: () => placeResult(placeItemAction({ boardId, rowId: item.id, groupId, position })),
      failure: (r) => !r.ok && r.error,
      commit: () => reload(),
      revert: () => change?.((links) => (link ? withLink(links, link) : links.filter((l) => l.rowId !== item.id))),
    });
  };
  return <dialog className="mb-dialog" ref={ref} onClose={onClose} aria-label={t("plaats.titel")}>
    <header><h2>{t("plaats.titel")}</h2><button className="icon-btn" onClick={onClose} aria-label={t("snel.sluit")}><X /></button></header>
    <div className="pop-form">
      <p className="muted pop-note">{t("plaats.uitleg")}</p>
      {!item ? <ItemPicker onPick={setItem} /> : <>
        <strong>{item.title}</strong>
        {!link && <button className="btn ghost small" type="button"
          onClick={() => setItem(null)}>{t("snel.wijzig")}</button>}
        <label>{t("plaats.groep")}<select className="pop-input" value={groupId} onChange={e => { group(e.target.value); setPosition(e.target.value === link?.groupId ? link.position : 0); }}>
          {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select></label>
        <label>{t("plaats.positie")}<select className="pop-input" value={Math.min(position, items.length)} onChange={e => setPosition(Number(e.target.value))}>
          <option value={0}>{t("plaats.bovenaan")}</option>
          {items.map((r, i) => <option key={r.id} value={i + 1}>{t("plaats.onder", { item: r.title || t("item.naamloos") })}</option>)}
        </select></label>
        <button type="button" className="btn primary" disabled={!groupId} onClick={() => save(false)}>{t("plaats.bewaar")}</button>
        {link && <button type="button" className="btn ghost" onClick={() => save(true)}>{t("plaats.weg")}</button>}
      </>}
    </div>
  </dialog>;
}
