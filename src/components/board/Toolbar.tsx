"use client";

import { lazy, startTransition, Suspense, useLayoutEffect, useRef, useState } from "react";
import { ArrowDownUp, CalendarDays, ChartGantt, ClipboardList, EyeOff, Filter as FilterIcon, Kanban, Layers, Link2, MoreHorizontal, Plus, Save, Search, Table2, Undo2, UserRound, X } from "lucide-react";
import { columnFits, subitemSorts, type DbSchema, type Property, type View, type ViewType } from "@/lib/db-model";
import type { People } from "@/components/database/cells";
import { FilterRow } from "@/components/database/menus";
import { TYPE_ICONS } from "@/components/database/property-icons";
import { Popover } from "@/components/database/Popover";
import { t } from "@/lib/teksten";
import { showToast } from "@/components/Toast";
import { useCommando } from "@/components/Toetsen";
import { inVenster } from "@/components/useLijstFocus";
import { BOARD_VIEW_LABELS, regroupOptions, type BoardTab } from "./board-model";
import { AvatarFace } from "@/components/Avatar";
import { initials } from "./BoardView";

/**
 * De bovenkant van een bord (plan 2.1): de opgeslagen weergaven als tabbladen, en de werkbalk van Monday:
 * Persoon, Filter, Sorteren, Verbergen en Groeperen op. Wat je in de werkbalk aanpast, geldt eerst alleen voor jou;
 * wie het bord mag inrichten, kan het opslaan in de weergave (voor iedereen).
 */

/** Een echt invoerveld vanaf de eerste HTML. Ook op een trage verbinding kun je meteen
 * typen. Zodra de code geladen is nemen we de eventuele zoektekst van de browser over. */
export function BoardSearch({ onQuery, toets = false }: { onQuery: (query: string) => void; /** Op een zelfstandig bord zet / de cursor hier; BoardView zet daarvoor de scope "lijst" aan. */ toets?: boolean }) {
  const field = useRef<HTMLInputElement>(null);
  const [hasText, setHasText] = useState(false);
  useCommando(
    "lijst.zoeken",
    (e) => {
      if (!field.current || inVenster(e)) return false;
      field.current.focus();
      field.current.select();
    },
    { enabled: toets },
  );
  useLayoutEffect(() => {
    const value = field.current?.value;
    if (value) {
      setHasText(true);
      onQuery(value);
    }
  }, [onQuery]);
  const clear = () => {
    if (field.current) field.current.value = "";
    setHasText(false);
    onQuery("");
  };
  return (
    <div className="mb-search">
      <label title={t("bordkop.zoeken")}>
        <Search aria-hidden />
        <input
          ref={field}
          autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
          placeholder={t("bordkop.zoeken")}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setHasText(Boolean(value));
            startTransition(() => onQuery(value));
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !e.nativeEvent.isComposing) {
              clear();
              e.currentTarget.blur();
            }
          }}
          aria-label={t("bordkop.zoekenLabel")}
        />
      </label>
      {hasText && <button type="button" className="icon-btn" aria-label={t("bordkop.zoekenWissen")} onClick={clear}><X aria-hidden /></button>}
    </div>
  );
}

const CalendarOptions = lazy(() => import("./CalendarOptions"));

const TAB_ICONS: Partial<Record<ViewType, typeof Table2>> = { table: Table2, board: Kanban, calendar: CalendarDays, timeline: ChartGantt, form: ClipboardList };

function prepareView(type: ViewType) {
  if (type === "timeline" || type === "form") void import("./BoardViews").catch(() => {});
  if (type === "calendar" || type === "board") void import("@/components/database/views").catch(() => {});
}

export function ViewTabs({
  tabs,
  active,
  onPick,
  canEdit,
  onAdd,
  onRename,
  onDelete,
}: {
  tabs: BoardTab[];
  active: BoardTab;
  onPick: (tab: BoardTab) => void;
  canEdit: boolean;
  onAdd: (type: ViewType) => void;
  onRename: (tab: BoardTab, name: string) => void;
  onDelete: (tab: BoardTab) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = rail.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const selected = el.querySelector(".mb-tab.active")?.getBoundingClientRect();
    if (!selected) return;
    const bounds = el.getBoundingClientRect();
    // Alleen de tabbladen zelf verschuiven. Ook bij openen via een gedeelde link
    // blijft de actieve weergave leesbaar, zonder de hele pagina te verplaatsen.
    if (selected.left < bounds.left) el.scrollLeft += selected.left - bounds.left - 10;
    else if (selected.right > bounds.right) el.scrollLeft += selected.right - bounds.right + 10;
  }, [active.key]);
  return (
    <div ref={rail} className="mb-tabs" role="tablist" aria-label={t("weergave.tabbladen")}>
      {tabs.map((tab) => {
        const Icon = TAB_ICONS[tab.type] ?? Table2;
        const on = tab.key === active.key;
        return (
          <span key={tab.key} className={"mb-tab" + (on ? " active" : "")}>
            <button type="button" role="tab" aria-selected={on} className="mb-tab-btn"
              onPointerEnter={() => prepareView(tab.type)} onFocus={() => prepareView(tab.type)} onClick={() => onPick(tab)}>
              <Icon aria-hidden /> {tab.label}
            </button>
            {on && <TabMenu tab={tab} canEdit={canEdit && Boolean(tab.view)} onRename={onRename} onDelete={onDelete} canDelete={tabs.filter((x) => x.view).length > 1 || tab.type !== "table"} />}
          </span>
        );
      })}
      {canEdit && (
        <Popover label={t("weergave.toevoegen")} trigger={<Plus aria-hidden />} triggerClassName="icon-btn mb-tab-add" width={220}>
          {(close) => (
            <div className="menu">
              {(["table", "board", "calendar", "timeline"] as ViewType[]).map((type) => {
                const Icon = TAB_ICONS[type] ?? Table2;
                return (
                  <button key={type} type="button" className="menu-item" onClick={() => { close(); onAdd(type); }}>
                    <Icon aria-hidden /> {BOARD_VIEW_LABELS[type]}
                  </button>
                );
              })}
            </div>
          )}
        </Popover>
      )}
    </div>
  );
}

function TabMenu({ tab, canEdit, onRename, onDelete, canDelete }: { tab: BoardTab; canEdit: boolean; onRename: (tab: BoardTab, name: string) => void; onDelete: (tab: BoardTab) => void; canDelete: boolean }) {
  /** Een link naar dit bord die meteen dit tabblad opent. Bij Mijn weergave ziet de ontvanger zijn eigen items. */
  const copyLink = async (close: () => void) => {
    const url = new URL(window.location.href);
    url.search = "";
    url.hash = "";
    url.searchParams.set("weergave", tab.key);
    close();
    try {
      await navigator.clipboard.writeText(url.toString());
      showToast(tab.mine || tab.view?.mine ? t("weergave.linkMijn") : t("weergave.linkGekopieerd"));
    } catch {
      showToast(url.toString());
    }
  };
  const [name, setName] = useState(tab.label);
  return (
    <Popover label={t("weergave.menu", { naam: tab.label })} trigger={<MoreHorizontal aria-hidden />} triggerClassName="icon-btn mb-tab-menu" width={240} onClose={() => setName(tab.label)}>
      {(close) => (
        <div className="pop-form">
          <button type="button" className="btn ghost small" onClick={() => void copyLink(close)}>
            <Link2 aria-hidden /> {t("weergave.linkKopieren")}
          </button>
          {canEdit && (
            <form
              className="pop-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim() && name.trim() !== tab.label) onRename(tab, name.trim().slice(0, 60));
                close();
              }}
            >
              <label>
                {t("weergave.naam")}
                <input autoComplete="off" data-1p-ignore data-lpignore="true" className="pop-input" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
              </label>
              <button type="submit" className="btn primary small">{t("weergave.opslaan")}</button>
              {canDelete && (
                <button type="button" className="btn ghost small danger" onClick={() => { close(); onDelete(tab); }}>
                  {t("weergave.verwijderen")}
                </button>
              )}
            </form>
          )}
        </div>
      )}
    </Popover>
  );
}

export function Werkbalk({
  databaseId,
  schema,
  view,
  columns,
  people,
  personIds,
  me,
  person,
  onPerson,
  onChange,
  dirty,
  canSave,
  onSave,
  onReset,
  regroupBlocked,
}: {
  schema: DbSchema;
  /** De weergave zoals je hem nu ziet (met jouw aanpassingen). */
  view: View;
  /** De kolommen van de items (om te verbergen, te filteren en op te groeperen). */
  columns: Property[];
  people: People;
  /** Wie er op dit bord als persoon staat. */
  personIds: string[];
  me: string;
  person: string | null;
  onPerson: (id: string | null) => void;
  onChange: (patch: Partial<View>) => void;
  dirty: boolean;
  canSave: boolean;
  onSave: () => void;
  onReset: () => void;
  /** Rechten per groep: dan niet groeperen op een andere kolom. */
  regroupBlocked: boolean;
  databaseId: string;
}) {
  const hidden = new Set(view.hidden ?? []);
  const subColumns = schema.properties.some(p => p.subitems)
    ? schema.properties.filter(p => columnFits(p, true) && !p.subitems && p.id !== schema.board?.groupProperty) : [];
  const regroup = regroupOptions(schema, columns);
  const groupBy = view.groupBy && regroup.some((p) => p.id === view.groupBy) ? view.groupBy : "";
  const filterSchema: DbSchema = { ...schema, properties: columns };
  const name = (id: string) => people.find((p) => p.id === id)?.name ?? "Onbekend";
  const count = (n: number) => (n ? <span className="mb-badge">{n}</span> : null);
  return (
    <>
      <Popover label={t("werkbalk.persoon")} trigger={<>{person ? <span className="mb-avatar small"><AvatarFace userId={person}>{initials(name(person))}</AvatarFace></span> : <UserRound aria-hidden />} <span className="lbl">{person === me ? t("werkbalk.mijnItems") : t("werkbalk.persoon")}</span></>} triggerClassName={"btn ghost small" + (person ? " active" : "")} width={260}>
        {(close) => (
          <div className="pop-form">
            <button type="button" className={"btn small mb-mine" + (person === me ? " active" : " ghost")} aria-pressed={person === me} onClick={() => { onPerson(person === me ? null : me); close(); }}>
              <UserRound aria-hidden /> {t("werkbalk.mijnItems")}
            </button>
            <p className="muted pop-note">{t("werkbalk.persoonUitleg")}</p>
            <div className="mb-person-pick">
              {personIds.map((id) => (
                <button key={id} type="button" className={"mb-avatar" + (person === id ? " on" : "")} title={name(id)} aria-label={name(id)} aria-pressed={person === id} onClick={() => { onPerson(person === id ? null : id); close(); }}>
                  <AvatarFace userId={id}>{initials(name(id))}</AvatarFace>
                </button>
              ))}
              {!personIds.length && <span className="muted">{t("werkbalk.niemand")}</span>}
            </div>
            {person && <button type="button" className="btn ghost small" onClick={() => { onPerson(null); close(); }}><X aria-hidden /> {t("werkbalk.wissen")}</button>}
          </div>
        )}
      </Popover>

      {view.type === "calendar" && (
        <Popover label={t("werkbalk.kalender")} trigger={<><CalendarDays aria-hidden /> <span className="lbl">{t("werkbalk.kalender")}</span> {count(view.calendarSources?.length ?? 0)}</>} triggerClassName={"btn ghost small" + (view.calendarSources?.length ? " active" : "")} width={440}>
          <Suspense fallback={<p className="muted pop-note">{t("werkbalk.laden")}</p>}>
            <CalendarOptions databaseId={databaseId} schema={schema} view={view} onChange={onChange} />
          </Suspense>
        </Popover>
      )}

      <Popover label={t("werkbalk.filter")} trigger={<><FilterIcon aria-hidden /> <span className="lbl">{t("werkbalk.filter")}</span> {count(view.filters.length)}</>} triggerClassName={"btn ghost small" + (view.filters.length ? " active" : "")} width={420}>
        <div className="pop-form">
          {view.filters.map((f, i) => (
            <FilterRow key={i} filter={f} schema={filterSchema} people={people} onChange={(nf) => onChange({ filters: view.filters.map((x, j) => (j === i ? nf : x)) })} onRemove={() => onChange({ filters: view.filters.filter((_, j) => j !== i) })} />
          ))}
          {!view.filters.length && <p className="muted pop-note">{t("werkbalk.geenFilter")}</p>}
          <button type="button" className="btn ghost small" disabled={view.filters.length >= 10} onClick={() => onChange({ filters: [...view.filters, { property: "title", op: "contains", value: "" }] })}>+ {t("werkbalk.filterToevoegen")}</button>
        </div>
      </Popover>

      <Popover label={t("werkbalk.sorteren")} trigger={<><ArrowDownUp aria-hidden /> <span className="lbl">{t("werkbalk.sorteren")}</span> {count(view.sorts.length)}</>} triggerClassName={"btn ghost small" + (view.sorts.length ? " active" : "")} width={340}>
        <div className="pop-form">
          {view.sorts.map((s, i) => (
            <div key={i} className="pop-form">
            <div className="filter-row">
              <select aria-label={t("werkbalk.sorterenOp")} value={s.property} onChange={(e) => onChange({ sorts: view.sorts.map((x, j) => (j === i ? { dir: x.dir, property: e.target.value } : x)) })}>
                <option value="title">{t("werkbalk.naamItem")}</option>
                {columns.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <select aria-label={t("werkbalk.richting")} value={s.dir} onChange={(e) => onChange({ sorts: view.sorts.map((x, j) => (j === i ? { ...x, dir: e.target.value as "asc" | "desc" } : x)) })}>
                <option value="asc">{t("werkbalk.oplopend")}</option>
                <option value="desc">{t("werkbalk.aflopend")}</option>
              </select>
              <button type="button" className="icon-btn" aria-label={t("werkbalk.sorteringWeg")} onClick={() => onChange({ sorts: view.sorts.filter((_, j) => j !== i) })}><X aria-hidden /></button>
            </div>
            {subColumns.length > 0 && (
              <label className="filter-row">
                {t("sort.subitems")}
                <select value={s.subitemProperty ?? ""} onChange={e => onChange({
                  sorts: view.sorts.map((x, j) => i === j ? { ...x, subitemProperty: e.target.value || undefined } : x),
                })}>
                  <option value="">{t("sort.auto", { kolom: s.property === "title" ? t("sort.naam") :
                    subColumns.find(p => p.id === subitemSorts(schema, [{ property: s.property, dir: s.dir }])[0]?.property)?.name ?? t("sort.volgorde") })}</option>
                  <option value="title">{t("sort.naam")}</option>
                  {subColumns.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            )}
            </div>
          ))}
          {!view.sorts.length && <p className="muted pop-note">{t("werkbalk.geenSortering")}</p>}
          <button type="button" className="btn ghost small" disabled={view.sorts.length >= 5} onClick={() => onChange({ sorts: [...view.sorts, { property: columns.find((c) => c.type === "date")?.id ?? "title", dir: "asc" }] })}>+ {t("werkbalk.sorteringToevoegen")}</button>
        </div>
      </Popover>

      <Popover label={t("werkbalk.verbergen")} trigger={<><EyeOff aria-hidden /> <span className="lbl">{t("werkbalk.verbergen")}</span> {count(hidden.size)}</>} triggerClassName={"btn ghost small" + (hidden.size ? " active" : "")} width={260}>
        <div className="pop-form mb-hide-list">
          {columns.map((c) => {
            const Icon = TYPE_ICONS[c.type];
            return (
              <label key={c.id} className="check-row">
                <input type="checkbox" checked={!hidden.has(c.id)} onChange={(e) => onChange({ hidden: e.target.checked ? [...hidden].filter((x) => x !== c.id) : [...hidden, c.id] })} />
                <Icon aria-hidden /> {c.name}
              </label>
            );
          })}
          {hidden.size > 0 && <button type="button" className="btn ghost small" onClick={() => onChange({ hidden: [] })}>{t("werkbalk.allesTonen")}</button>}
        </div>
      </Popover>

      <Popover label={t("werkbalk.groeperen")} trigger={<><Layers aria-hidden /> <span className="lbl">{t("werkbalk.groeperen")}</span></>} triggerClassName={"btn ghost small" + (groupBy ? " active" : "")} width={280}>
        <div className="pop-form">
          <label>
            {t("werkbalk.groeperenOp")}
            <select value={groupBy} disabled={regroupBlocked} onChange={(e) => onChange({ groupBy: e.target.value || schema.board?.groupProperty || null })}>
              <option value="">{t("werkbalk.groepenVanBord")}</option>
              {regroup.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          {regroupBlocked && <p className="muted pop-note">{t("werkbalk.groeperenRechten")}</p>}
          {!regroupBlocked && !regroup.length && <p className="muted pop-note">{t("werkbalk.groeperenKan")}</p>}
        </div>
      </Popover>

      {dirty && (
        <span className="mb-draft">
          {canSave && (
            <button type="button" className="btn primary small" onClick={onSave} title={t("werkbalk.opslaanUitleg")}>
              <Save aria-hidden /> <span className="lbl">{t("werkbalk.opslaan")}</span>
            </button>
          )}
          <button type="button" className="btn ghost small" onClick={onReset} title={t("werkbalk.terugUitleg")}>
            <Undo2 aria-hidden /> <span className="lbl">{t("werkbalk.terug")}</span>
          </button>
        </span>
      )}
    </>
  );
}
