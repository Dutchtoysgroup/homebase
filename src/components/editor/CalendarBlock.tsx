"use client";

import { ItemLink } from "@/components/ItemPanel";
import { useLab } from "@/components/Labs";
import { bewaarVenster, leesVenster } from "@/lib/bord-venster";
import { useBijnaInBeeld } from "./BordVenster";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Settings2, X } from "lucide-react";
import { addDatabaseRow, getRelationTargets, updateDatabaseRow } from "@/app/actions";
import {
  allowedGroups,
  boardGroups,
  calendarDays,
  calendarEvents,
  dateColumns,
  defaultDateColumn,
  eventsOn,
  hasSubitems,
  MONTH_NAMES,
  parseSources,
  weekNumber,
  WEEKDAYS,
  type CalendarBoard,
  type CalendarEvent,
  type CalendarSource,
  type ColorBy,
  type LabelBy,
} from "@/lib/calendar-block";
import { loadBlockDatabase, type BlockSource } from "./board-sources";
import { addDays, diffDays, shiftDate } from "@/lib/db-model";
import { t } from "@/lib/teksten";
import type { CalendarProps } from "./schema";
import { filterPageRows, pageFilterActive } from "@/lib/page-filter";
import { pageFilterStore, usePageFilter } from "./page-filter-store";

/**
 * Kalenderblok over borden (plan 4.8). Haalt elk bord op met jouw rechten (wat je niet mag zien, staat er niet in) en
 * ververst elke minuut. Klik op een item en het itempaneel opent; slepen verzet de datum; met + maak je een item op
 * die dag. Instellen kan wie de pagina mag bewerken.
 */

type Targets = { id: string; title: string; spaceName: string }[];
type Loaded = Record<string, BlockSource | "error">;

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
const MAX_PER_DAY = 4;
const GEEN: CalendarSource[] = [];
const DRAG_TYPE = "application/x-homebase-kalender";

function useBoards(sources: CalendarSource[]) {
  const [loaded, setLoaded] = useState<Loaded>({});
  const ids = useMemo(() => [...new Set(sources.map((s) => s.databaseId))], [sources]);
  const key = ids.join(",");

  const load = useCallback((id: string) => loadBlockDatabase(id).then((d) => setLoaded((l) => ({ ...l, [id]: d })), () => setLoaded((l) => ({ ...l, [id]: "error" }))), []);

  useEffect(() => {
    if (!key) return;
    const list = key.split(",");
    list.forEach((id) => void load(id));
    const timer = setInterval(() => document.visibilityState === "visible" && list.forEach((id) => void load(id)), 60_000);
    return () => clearInterval(timer);
  }, [key, load]);

  return { loaded, reload: load };
}

export function CalendarBlockView({ props, update, editable }: { props: CalendarProps; update: (p: Partial<CalendarProps>) => void; editable: boolean }) {
  const sources = useMemo(() => parseSources(props.sources), [props.sources]);
  const [setup, setSetup] = useState(!sources.length);
  const [anchor, setAnchor] = useState(today);
  // Labs (bord-venster): begin met één week, en onthoud op dit apparaat of je de maand koos.
  const venster = useLab("bord-venster");
  const plek = `kalender:${sources.map((s) => s.databaseId.slice(0, 8)).join("-")}`;
  const [range, kiesRange] = useState<"month" | "week">(() => (props.range === "week" || (venster && !leesVenster(plek)) ? "week" : "month"));
  const setRange = (r: "month" | "week") => {
    kiesRange(r);
    if (venster) bewaarVenster(plek, r === "month");
  };
  const { ref: inBeeld, zichtbaar } = useBijnaInBeeld(venster);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const { loaded, reload } = useBoards(zichtbaar ? sources : GEEN);
  const [error, setError] = useState<string | null>(null);
  const dragging = useRef<CalendarEvent | null>(null);
  const now = today();
  // Gedeelde filters uit de kopregel van de pagina (4.8 punt 4).
  const pageFilter = usePageFilter();
  useEffect(() => {
    for (const v of Object.values(loaded)) if (v !== "error") pageFilterStore.report({ id: v.id, title: v.title, people: v.people });
  }, [loaded]);
  // Een periode in de kopregel: de kalender springt naar het begin ervan.
  useEffect(() => {
    if (pageFilter.from) setAnchor(pageFilter.from);
  }, [pageFilter.from]);

  const boards: CalendarBoard[] = useMemo(
    () =>
      sources.flatMap((source) => {
        const d = loaded[source.databaseId];
        if (!d || d === "error") return [];
        const { rows, names: people } = d;
        return [{ source, id: d.id, title: d.title, schema: d.schema, rows: filterPageRows(rows, d.schema, d.id, pageFilter), people, canEdit: d.canEdit }];
      }),
    [sources, loaded, pageFilter],
  );
  const { events, legend, undated } = useMemo(() => calendarEvents(boards, { colorBy: props.colorBy as ColorBy, label: props.label as LabelBy, lowest: props.lowest === true }), [boards, props.colorBy, props.label, props.lowest]);
  const days = useMemo(() => calendarDays(anchor, range, props.weekends !== false), [anchor, range, props.weekends]);
  const failed = sources.filter((s) => loaded[s.databaseId] === "error");
  const writable = boards.filter((b) => b.canEdit && (b.source.dateProperty ?? defaultDateColumn(b.schema, false)));

  const step = (dir: number) => {
    if (range === "week") setAnchor(addDays(anchor, 7 * dir));
    else {
      const [y, m] = anchor.split("-").map(Number);
      setAnchor(`${new Date(y, m - 1 + dir, 1).getFullYear()}-${String(new Date(y, m - 1 + dir, 1).getMonth() + 1).padStart(2, "0")}-01`);
    }
  };
  const [ay, am] = anchor.split("-").map(Number);
  const label = range === "week" ? `Week ${weekNumber(anchor)} · ${MONTH_NAMES[am - 1]} ${ay}` : `${MONTH_NAMES[am - 1]} ${ay}`;

  const moveTo = async (ev: CalendarEvent, day: string) => {
    if (!ev.moveProperty || day === ev.start) return;
    try {
      await updateDatabaseRow(ev.rowId, { props: { [ev.moveProperty]: shiftDate(ev.value, "move", diffDays(ev.start, day)) } });
      setError(null);
    } catch {
      setError(t("kalenderblok.verzetFout"));
    }
    void reload(ev.databaseId);
  };

  const create = async (boardId: string, day: string, title: string) => {
    const b = boards.find((x) => x.id === boardId);
    const dateId = b ? (b.source.dateProperty ?? defaultDateColumn(b.schema, false)?.id) : undefined;
    if (!b || !dateId) return;
    const allowed = allowedGroups(b.schema, b.source.groups);
    const group = allowed ? boardGroups(b.schema).find((g) => allowed.has(g.id)) : undefined;
    try {
      await addDatabaseRow(b.id, { title, props: { [dateId]: { start: day }, ...(group && b.schema.board ? { [b.schema.board.groupProperty]: group.id } : {}) } });
      setError(null);
    } catch {
      setError(t("kalenderblok.maakFout"));
    }
    void reload(b.id);
  };

  const cols = props.weekends !== false ? 7 : 5;
  const weekdayNames = props.weekends !== false ? WEEKDAYS : WEEKDAYS.slice(0, 5);

  return (
    <div ref={inBeeld} className="chart-block calblock" contentEditable={false} onKeyDown={(e) => e.stopPropagation()}>
      <header className="chart-head">
        <CalendarDays aria-hidden />
        <span className="chart-title">{props.title || t("kalenderblok.titelLeeg")}</span>
        <span className="muted chart-metric">
          {boards.map((b) => b.title).join(" · ")}
          {pageFilterActive(pageFilter) && <span className="pf-note"> · {t("paginafilter.actief")}</span>}
        </span>
        {editable && (
          <button type="button" className="icon-btn" aria-label={t("kalenderblok.instellen")} aria-expanded={setup} onClick={() => setSetup((s) => !s)}>
            <Settings2 aria-hidden />
          </button>
        )}
      </header>
      {setup && editable && <CalendarSettings props={props} sources={sources} loaded={loaded} update={update} />}
      {failed.length > 0 && <p className="db-error">{t("kalenderblok.geenToegang", { aantal: failed.length })}</p>}
      {error && <p className="db-error" role="alert">{error}</p>}
      {!sources.length && <p className="muted">{editable ? t("kalenderblok.leeg") : t("kalenderblok.nietIngesteld")}</p>}
      {sources.length > 0 && (
        <div className={`calendar cal-${range}`}>
          <div className="cal-bar">
            <strong className="cal-label">{label}</strong>
            <div className="row">
              <div className="segmented" role="group">
                <button type="button" className={"btn ghost small" + (range === "month" ? " active" : "")} aria-pressed={range === "month"} onClick={() => setRange("month")}>{t("kalenderblok.maand")}</button>
                <button type="button" className={"btn ghost small" + (range === "week" ? " active" : "")} aria-pressed={range === "week"} onClick={() => setRange("week")}>{t("kalenderblok.week")}</button>
              </div>
              <button type="button" className="btn ghost small" aria-label={t("kalenderblok.vorige")} onClick={() => step(-1)}><ChevronLeft aria-hidden /></button>
              <button type="button" className="btn ghost small" onClick={() => setAnchor(now)}>{t("kalenderblok.vandaag")}</button>
              <button type="button" className="btn ghost small" aria-label={t("kalenderblok.volgende")} onClick={() => step(1)}><ChevronRight aria-hidden /></button>
            </div>
          </div>
          <div className="cal-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {weekdayNames.map((d) => <div key={d} className="cal-weekday">{d}</div>)}
            {days.map((day) => {
              const items = eventsOn(events, day);
              const inMonth = range === "week" || day.slice(5, 7) === anchor.slice(5, 7);
              const all = range === "week" || open === day;
              const shown = all ? items : items.slice(0, MAX_PER_DAY);
              return (
                <div
                  key={day}
                  className={"cal-day" + (day === now ? " today" : "") + (inMonth ? "" : " other-month") + (over === day ? " drop-over" : "")}
                  onDragOver={(e) => {
                    if (!dragging.current) return;
                    e.preventDefault();
                    setOver(day);
                  }}
                  onDragLeave={() => setOver(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setOver(null);
                    const ev = dragging.current;
                    dragging.current = null;
                    if (ev) void moveTo(ev, day);
                  }}
                >
                  <div className="cal-date">
                    <span>{Number(day.slice(8))}{range === "week" ? ` ${MONTH_NAMES[Number(day.slice(5, 7)) - 1]!.slice(0, 3)}` : ""}</span>
                    {writable.length > 0 && (
                      <button type="button" className="icon-btn cal-add" aria-label={t("kalenderblok.nieuw", { dag: `${Number(day.slice(8))} ${MONTH_NAMES[Number(day.slice(5, 7)) - 1]}` })} onClick={() => setAdding(day)}><Plus aria-hidden /></button>
                    )}
                  </div>
                  {shown.map((ev) => (
                    <ItemLink
                      key={ev.key}
                      id={ev.rowId}
                      className={"cal-item calblock-item" + (ev.subitem ? " is-sub" : "")}
                      style={{ background: `var(--c-${ev.color}-bg)`, color: `var(--c-${ev.color}-fg)` }}
                      title={[ev.title, ev.label].filter(Boolean).join(" | ")}
                      draggable={!!ev.moveProperty}
                      onDragStart={(e) => {
                        dragging.current = ev;
                        e.dataTransfer.setData(DRAG_TYPE, ev.key);
                      }}
                      onDragEnd={() => (dragging.current = null)}
                    >
                      {props.times !== false && ev.time && ev.start === day && <span className="cal-time">{ev.time}{ev.endTime ? `–${ev.endTime}` : ""}</span>}
                      {props.hideNames ? <span className="sr-only">{ev.title}</span> : ev.title}
                      {ev.label && <span className="calblock-label">{props.hideNames ? ev.label : ` | ${ev.label}`}</span>}
                      {props.hideNames && !ev.label && <span aria-hidden>&nbsp;</span>}
                    </ItemLink>
                  ))}
                  {!all && items.length > MAX_PER_DAY && (
                    <button type="button" className="calblock-more" onClick={() => setOpen(day)}>{t("kalenderblok.meer", { aantal: items.length - MAX_PER_DAY })}</button>
                  )}
                  {range === "month" && open === day && items.length > MAX_PER_DAY && (
                    <button type="button" className="calblock-more" onClick={() => setOpen(null)}>{t("kalenderblok.minder")}</button>
                  )}
                  {adding === day && <NewItem day={day} boards={writable} onCreate={(b, title) => { setAdding(null); void create(b, day, title); }} onCancel={() => setAdding(null)} />}
                </div>
              );
            })}
          </div>
          {legend.length > 1 && (
            <ul className="chart-legend calblock-legend">
              {legend.map((l) => (
                <li key={l.key}>
                  <span className="swatch" style={{ background: `var(--c-${l.color}-bg)`, border: `1px solid var(--c-${l.color}-fg)` }} aria-hidden />
                  {l.label}
                </li>
              ))}
            </ul>
          )}
          {undated > 0 && <p className="muted cal-note">{t("kalenderblok.zonderDatum", { aantal: undated })}</p>}
        </div>
      )}
    </div>
  );
}

function NewItem({ day, boards, onCreate, onCancel }: { day: string; boards: CalendarBoard[]; onCreate: (boardId: string, title: string) => void; onCancel: () => void }) {
  const [board, setBoard] = useState(boards[0]?.id ?? "");
  const [title, setTitle] = useState("");
  return (
    <form
      className="calblock-new"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim() && board) onCreate(board, title.trim().slice(0, 300));
      }}
    >
      {boards.length > 1 && (
        <select aria-label={t("kalenderblok.nieuwOp")} value={board} onChange={(e) => setBoard(e.target.value)}>
          {boards.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
        </select>
      )}
      <input
        autoFocus
        autoComplete="off"
        data-1p-ignore
        data-lpignore="true"
        aria-label={t("kalenderblok.nieuwNaam")}
        placeholder={t("kalenderblok.nieuwNaam")}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        onBlur={() => !title.trim() && onCancel()}
        data-day={day}
      />
    </form>
  );
}

function CalendarSettings({ props, sources, loaded, update }: { props: CalendarProps; sources: CalendarSource[]; loaded: Loaded; update: (p: Partial<CalendarProps>) => void }) {
  const [targets, setTargets] = useState<Targets | null>(null);
  useEffect(() => {
    getRelationTargets().then(setTargets, () => setTargets([]));
  }, []);
  const save = (next: CalendarSource[]) => update({ sources: JSON.stringify(next) });
  const patch = (i: number, p: Partial<CalendarSource>) => save(sources.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const used = new Set(sources.map((s) => s.databaseId));

  return (
    <div className="chart-settings calblock-settings">
      <label>
        {t("kalenderblok.titel")}
        <input defaultValue={props.title} placeholder={t("kalenderblok.titelLeeg")} maxLength={100} onBlur={(e) => e.target.value !== props.title && update({ title: e.target.value })} />
      </label>
      <label>
        {t("kalenderblok.kleur")}
        <select value={props.colorBy} onChange={(e) => update({ colorBy: e.target.value })}>
          <option value="board">{t("kalenderblok.kleurBord")}</option>
          <option value="person">{t("kalenderblok.kleurPersoon")}</option>
          <option value="status">{t("kalenderblok.kleurStatus")}</option>
          <option value="group">{t("kalenderblok.kleurGroep")}</option>
        </select>
      </label>
      <label>
        {t("kalenderblok.label")}
        <select value={props.label} onChange={(e) => update({ label: e.target.value })}>
          <option value="none">{t("kalenderblok.labelNiets")}</option>
          <option value="owner">{t("kalenderblok.labelEigenaar")}</option>
          <option value="parent">{t("kalenderblok.labelHoofditem")}</option>
        </select>
      </label>
      <label>
        {t("kalenderblok.maand")} / {t("kalenderblok.week")}
        <select value={props.range} onChange={(e) => update({ range: e.target.value })}>
          <option value="month">{t("kalenderblok.maand")}</option>
          <option value="week">{t("kalenderblok.week")}</option>
        </select>
      </label>
      <label className="row-check">
        <input type="checkbox" checked={props.weekends !== false} onChange={(e) => update({ weekends: e.target.checked })} /> {t("kalenderblok.weekenden")}
      </label>
      <label className="row-check">
        <input type="checkbox" checked={props.times !== false} onChange={(e) => update({ times: e.target.checked })} /> {t("kalenderblok.tijden")}
      </label>
      <label className="row-check">
        <input type="checkbox" checked={props.hideNames === true} onChange={(e) => update({ hideNames: e.target.checked })} /> {t("kalenderblok.namenVerbergen")}
      </label>
      <label className="row-check">
        <input type="checkbox" checked={props.lowest === true} onChange={(e) => update({ lowest: e.target.checked })} /> {t("kalenderblok.laagste")}
      </label>

      <fieldset className="calblock-sources">
        <legend>{t("kalenderblok.borden")}</legend>
        {sources.map((s, i) => {
          const d = loaded[s.databaseId];
          const data = d && d !== "error" ? d : null;
          const name = data?.title ?? targets?.find((x) => x.id === s.databaseId)?.title ?? "…";
          const groups = data ? boardGroups(data.schema) : [];
          const mode = Array.isArray(s.groups) ? "custom" : (s.groups ?? "all");
          const itemDefault = data ? defaultDateColumn(data.schema, false) : null;
          const subDefault = data ? defaultDateColumn(data.schema, true) : null;
          return (
            <div key={s.databaseId} className="calblock-source">
              <div className="calblock-source-head">
                <strong>{name}</strong>
                <button type="button" className="icon-btn" aria-label={t("kalenderblok.bordWeg", { naam: name })} onClick={() => save(sources.filter((_, j) => j !== i))}><X aria-hidden /></button>
              </div>
              {data && (
                <>
                  <label>
                    {t("kalenderblok.datum")}
                    <select value={s.dateProperty ?? ""} onChange={(e) => patch(i, { dateProperty: e.target.value || undefined })}>
                      <option value="">{t("kalenderblok.deadlineBord", { naam: itemDefault?.name ?? "—" })}</option>
                      {dateColumns(data.schema, false).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                  {hasSubitems(data.schema, data.id) && (
                    <label>
                      {t("kalenderblok.datumSub")}
                      <select value={s.subitemDateProperty === null ? "-" : (s.subitemDateProperty ?? "")} onChange={(e) => patch(i, { subitemDateProperty: e.target.value === "-" ? null : e.target.value || undefined })}>
                        <option value="">{t("kalenderblok.deadlineBord", { naam: subDefault?.name ?? "—" })}</option>
                        {dateColumns(data.schema, true).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        <option value="-">{t("kalenderblok.geenSubitems")}</option>
                      </select>
                    </label>
                  )}
                  {groups.length > 0 && (
                    <label>
                      {t("kalenderblok.groepen")}
                      <select value={mode} onChange={(e) => patch(i, { groups: e.target.value === "custom" ? groups.filter((g) => !g.archive).map((g) => g.id) : (e.target.value as "all" | "top") })}>
                        <option value="all">{t("kalenderblok.alleGroepen")}</option>
                        <option value="top">{t("kalenderblok.bovensteGroep")}</option>
                        <option value="custom">{t("kalenderblok.eigenKeuze")}</option>
                      </select>
                    </label>
                  )}
                  {Array.isArray(s.groups) && (
                    <div className="calblock-groups">
                      {groups.map((g) => (
                        <label key={g.id} className="check-row">
                          <input
                            type="checkbox"
                            checked={(s.groups as string[]).includes(g.id)}
                            onChange={(e) => patch(i, { groups: e.target.checked ? [...(s.groups as string[]), g.id] : (s.groups as string[]).filter((x) => x !== g.id) })}
                          />
                          {g.name}
                        </label>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
        {sources.length < 10 && (
          <label>
            {t("kalenderblok.bordToevoegen")}
            <select value="" onChange={(e) => e.target.value && save([...sources, { databaseId: e.target.value }])}>
              <option value="">{t("kalenderblok.kiesBord")}</option>
              {(targets ?? []).filter((x) => !used.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.title} · {x.spaceName}</option>)}
            </select>
          </label>
        )}
      </fieldset>
    </div>
  );
}
