"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";
import { showToast } from "@/components/Toast";
import { CalendarPlus, ChevronLeft, ChevronRight, Link2, SlidersHorizontal } from "lucide-react";
import { baselineAction, clearBaselineAction, closureDaysAction, saveBaselineAction } from "@/app/actions";
import { Popover } from "./Popover";
import { useInToolbar, ViewTools } from "./toolbar-slot";
import { t } from "@/lib/teksten";
import {
  calendarFor,
  cascade,
  criticalPath,
  isWorkday,
  moveTo,
  planItems,
  scheduleConflicts,
  scheduleSetup,
  toWorkday,
  unitLabel,
  workDiff,
  baselineVariance,
  type PlanItem,
  type WorkCalendar,
} from "@/lib/schedule-model";
import type { Baseline } from "@/lib/schedule";
import {
  addDays,
  defaultsFromView,
  newId,
  diffDays,
  isDeadlineColumn,
  shiftDate,
  TIMELINE_DAY_PX,
  TIMELINE_SCALE_LABELS,
  TIMELINE_SCALES,
  weekStart,
  type Color,
  type DateValue,
  type DbSchema,
  type Props,
  type Row,
  type TimelineScale,
} from "@/lib/db-model";
import type { ViewProps } from "./views";
import { useDbExt } from "./context";

/**
 * Tijdlijn (Gantt), zoals in Notion en Monday: elk item is een balk van begin- tot einddatum. Balken sleep je om ze te
 * verplaatsen; aan de randen trek je om het begin of eind te verschuiven. Klikken opent het item.
 *
 * Alles in lokale kalenderdagen ("JJJJ-MM-DD"); een tijd in de datum blijft bij verplaatsen staan.
 *
 * Waterval (fase 2b, src/lib/schedule-model.ts): afhankelijkheden met wachttijd, mijlpalen als ruit, werkdagen (weekend
 * en sluitingsdagen grijs, en ze tellen niet mee), het kritieke pad en de basislijn. Verschuif je een item waar iets op
 * wacht, dan vraagt de tijdlijn of dat mee moet schuiven.
 */

/** Wat de tijdlijn per bekijker onthoudt (niet gedeeld): kritieke pad en basislijn tonen. */
function useLocalToggle(key: string): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    try {
      setOn(localStorage.getItem(key) === "1");
    } catch {}
  }, [key]);
  return [
    on,
    (v: boolean) => {
      setOn(v);
      try {
        localStorage.setItem(key, v ? "1" : "0");
      } catch {}
    },
  ];
}

let closureCache: Promise<{ date: string; name: string }[]> | null = null;
const loadClosures = () => (closureCache ??= closureDaysAction().catch(() => []));

interface Confirm {
  title: string;
  moved: Map<string, { start: string; end: string }>;
  shift: number;
  same: boolean;
}

const MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const MONTHS_LONG = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const WEEKDAYS = ["zo", "ma", "di", "wo", "do", "vr", "za"];

/** Hoeveel dagen het venster beslaat, per zoomniveau. */
const SPAN: Record<TimelineScale, number> = { day: 35, week: 112, month: 365 };
/** Waar het venster begint ten opzichte van het ankerpunt. */
const LEAD: Record<TimelineScale, number> = { day: 7, week: 21, month: 45 };

const ROW = 36;
const BUFFER = 10;

/** Alleen balken rond het zichtbare deel tekenen. Tijdens slepen of toetsenbordbediening
 * moet de actieve rij in de DOM blijven, ook als iemand ver weg scrolt. */
function useBarWindow(scroller: RefObject<HTMLDivElement | null>, count: number, activeIndex: number | undefined) {
  const [range, setRange] = useState({ from: 0, size: 50 });
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !count) return;
    const measure = () => {
      const top = Math.floor(el.scrollTop / (ROW * BUFFER)) * BUFFER;
      const from = Math.max(0, top - BUFFER);
      const size = Math.ceil(el.clientHeight / ROW) + 3 * BUFFER;
      setRange((r) => r.from === from && r.size === size ? r : { from, size });
    };
    measure();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    resize?.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      resize?.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [scroller, count]);
  const from = Math.min(range.from, Math.max(0, count - range.size));
  const end = Math.min(count, from + range.size);
  const indexes = Array.from({ length: end - from }, (_, i) => from + i);
  if (activeIndex !== undefined && activeIndex >= 0 && activeIndex < count && (activeIndex < from || activeIndex >= end)) {
    if (activeIndex < from) indexes.unshift(activeIndex);
    else indexes.push(activeIndex);
  }
  return indexes;
}

/** Namen blijven vindbaar met Ctrl+F. Eén klikhandler voor de lijst, geen voorladen per rij. */
const TimelineNames = memo(function TimelineNames({ rows, label }: { rows: Row[]; label: string }) {
  const router = useRouter();
  const open = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    router.push(e.currentTarget.pathname);
  };
  return (
    <div className="tl-names">
      <div className="tl-head-spacer"><span>{label}</span><span className="tl-count">{rows.length}</span></div>
      {rows.map((r) => (
        <a key={r.id} className="tl-name" href={`/p/${r.id}`} onClick={open} title={r.title || undefined} tabIndex={-1}>
          {r.title || t("tijdlijn.naamloos")}
        </a>
      ))}
    </div>
  );
});

function shortDate(day: string, withYear = false) {
  return `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}${withYear ? " " + day.slice(0, 4) : ""}`;
}

interface Drag {
  rowId: string;
  mode: "move" | "start" | "end";
  x0: number;
  days: number;
  moved: boolean;
}

export function TimelineView({
  api,
  schema,
  view,
  rows,
  editable,
  ctx,
  colorOf: colorOverride,
  newRowProps,
}: ViewProps & {
  /** Kleur per item (een bord kleurt naar groep); anders naar het keuzeveld van de weergave. */
  colorOf?: (row: Row) => Color | null;
  /** Waarden voor een nieuw item (een bord zet de eerste groep). */
  newRowProps?: Props;
}) {
  const router = useRouter();
  const { databaseId, schemaEditable } = useDbExt();
  const dateProp = schema.properties.find((p) => p.id === view.dateProperty);
  const colorProp = schema.properties.find((p) => p.id === view.groupBy && (p.type === "select" || p.type === "status"));
  const [scale, setScale] = useState<TimelineScale>(view.timelineScale ?? "week");
  const inToolbar = useInToolbar();
  const [anchor, setAnchor] = useState(ctx.today);
  const [drag, setDragState] = useState<Drag | null>(null);
  // Ook in een ref: pointer-events van rand en balk lopen door elkaar heen, en de state is pas na een render bij.
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const scroller = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const px = TIMELINE_DAY_PX[scale];
  const [showCritical, setShowCritical] = useLocalToggle(`tl-critical:${view.id}`);
  const [showBaseline, setShowBaseline] = useLocalToggle(`tl-baseline:${view.id}`);
  const [closures, setClosures] = useState<{ date: string; name: string }[]>([]);
  const [baseline, setBaseline] = useState<Baseline | null>(null);
  const [baselineBusy, setBaselineBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const workdays = Boolean(schema.schedule?.workdays);

  useEffect(() => {
    if (workdays) void loadClosures().then(setClosures);
  }, [workdays]);
  useEffect(() => {
    if (showBaseline) void baselineAction(databaseId).then(setBaseline);
  }, [showBaseline, databaseId]);

  useEffect(() => setScale(view.timelineScale ?? "week"), [view.timelineScale]);

  const start = useMemo(() => {
    const s = addDays(anchor, -LEAD[scale]);
    return scale === "day" ? s : scale === "week" ? weekStart(s) : s.slice(0, 8) + "01";
  }, [anchor, scale]);
  const span = SPAN[scale];
  const days = useMemo(() => Array.from({ length: span }, (_, i) => addDays(start, i)), [start, span]);
  const end = days[days.length - 1]!;

  // Plaats het anker direct goed, ook wanneer iemand na zijwaarts scrollen nog eens Vandaag kiest.
  const centerAnchor = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const viewport = el.clientWidth - (el.firstElementChild?.clientWidth ?? 0);
    // Begin op een hele dag, zodat de vaste naamkolom niet door een datum heen valt.
    const lead = Math.round(Math.min(120, viewport * .32) / px);
    let first = Math.max(0, diffDays(start, anchor) - lead);
    if (scale === "week" && first % 7 < 3) first -= first % 7;
    el.scrollLeft = first * px;
  }, [start, anchor, px, scale]);
  useLayoutEffect(centerAnchor, [centerAnchor, dateProp]);

  const dateOf = useCallback((r: Row) => dateProp ? (r.props[dateProp.id] as DateValue | null) ?? null : null, [dateProp]);
  const setup = useMemo(() => dateProp?.type === "date" ? scheduleSetup(schema, databaseId, dateProp.id) : null, [schema, databaseId, dateProp]);
  const depProp = setup?.depProp ?? null;
  const cal = useMemo(() => calendarFor(setup, closures.map((c) => c.date)), [setup, closures]);
  const closureName = useMemo(() => new Map(closures.map((c) => [c.date, c.name])), [closures]);
  const items = useMemo(() => setup ? planItems(rows, setup) : [], [rows, setup]);
  const plan = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const conflicts = useMemo(() => depProp ? scheduleConflicts(items, cal) : new Set<string>(), [items, cal, depProp]);
  const cp = useMemo(() => showCritical && setup ? criticalPath(items, cal) : null, [showCritical, setup, items, cal]);
  const { dated, undated, index } = useMemo(() => {
    const dated: Row[] = [];
    const undated: Row[] = [];
    const index = new Map<string, number>();
    for (const row of rows) {
      if (!dateOf(row)) undated.push(row);
      else {
        index.set(row.id, dated.length);
        dated.push(row);
      }
    }
    return { dated, undated, index };
  }, [rows, dateOf]);
  const activeId = drag?.rowId ?? focused;
  const barIndexes = useBarWindow(scroller, dated.length, activeId ? index.get(activeId) : undefined);
  const preview = useCallback((r: Row): DateValue => {
    const v = dateOf(r)!;
    return drag && drag.rowId === r.id && drag.days !== 0 ? snap(v, shiftDate(v, drag.mode, drag.days), drag.mode, cal) : v;
  }, [dateOf, drag, cal]);

  if (!dateProp) return <p className="muted empty-db">{t("tijdlijn.kiesDatum")}</p>;
  // Een deadline is één dag (#52): wel verplaatsen, niet uitrekken tot een periode.
  const oneDay = isDeadlineColumn(dateProp);
  const canDrag = editable && dateProp.type === "date";

  const colorOf = (r: Row): Color | null => {
    if (colorOverride) return colorOverride(r);
    if (!colorProp) return null;
    const v = r.props[colorProp.id];
    return colorProp.options?.find((o) => o.id === v)?.color ?? null;
  };

  const begin = (e: React.PointerEvent, r: Row, mode: Drag["mode"]) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ rowId: r.id, mode, x0: e.clientX, days: 0, moved: false });
  };
  const onMove = (e: React.PointerEvent) => {
    const cur = dragRef.current;
    if (!cur) return;
    e.stopPropagation();
    const dx = e.clientX - cur.x0;
    const d = Math.round(dx / px);
    if (d !== cur.days || (!cur.moved && Math.abs(dx) > 3)) setDrag({ ...cur, days: d, moved: cur.moved || Math.abs(dx) > 3 });
  };
  const finish = (e: React.PointerEvent, r: Row) => {
    e.stopPropagation();
    const d = dragRef.current;
    if (!d) return;
    setDrag(null);
    if (!d.moved) {
      if (d.mode === "move") router.push(`/p/${r.id}`);
      return;
    }
    if (d.days === 0) return;
    const before = dateOf(r)!;
    const next = snap(before, shiftDate(before, d.mode, d.days), d.mode, cal);
    api.updateRow(r.id, { props: { [dateProp.id]: next } });
    // Wat erop wacht en anders te vroeg zou beginnen: eerst vragen of dat mee moet (R36).
    if (depProp && d.mode !== "start") {
      const span = { start: next.start.slice(0, 10), end: (next.end ?? next.start).slice(0, 10) };
      const moved = cascade(items, cal, r.id, span);
      if (moved.size) {
        const shifts = [...moved].map(([id, v]) => workDiff(plan.get(id)!.start, v.start, cal));
        setConfirm({ title: r.title || t("tijdlijn.naamloos"), moved, shift: Math.max(...shifts), same: shifts.every((x) => x === shifts[0]) });
      }
    }
  };

  const applyConfirm = () => {
    if (!confirm) return;
    // Alles wat meeschuift: samen één stap voor Ctrl+Z.
    api.batch(t("ongedaanBord.bulk", { n: confirm.moved.size }), () => {
      for (const [id, v] of confirm.moved) void api.updateRow(id, { props: { [dateProp.id]: v.end === v.start ? { start: v.start } : v } });
    });
    showToast(t(confirm.moved.size === 1 ? "tijdlijn.geschovenEen" : "tijdlijn.geschoven", { n: confirm.moved.size }));
    setConfirm(null);
  };

  const saveSchedule = (patch: NonNullable<DbSchema["schedule"]>, extra: DbSchema["properties"] = []) =>
    void api.saveSchema({ ...schema, properties: [...schema.properties, ...extra], schedule: { ...schema.schedule, ...patch } });

  const step = (dir: number) => setAnchor(addDays(anchor, dir * Math.round(span / 3)));

  // Kopregel: maanden, en daaronder dagen (dagzoom) of weken (weekzoom).
  const monthCells: { key: string; label: string; days: number }[] = [];
  for (const d of days) {
    const key = d.slice(0, 7);
    const last = monthCells[monthCells.length - 1];
    if (last?.key === key) last.days++;
    else monthCells.push({ key, label: `${MONTHS_LONG[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`, days: 1 });
  }
  const todayOffset = diffDays(start, ctx.today);
  const width = span * px;

  return (
    <div className="timeline">
      <ViewTools
        fallback={(tools) => (
          <div className="cal-bar">
            <strong className="cal-label">{MONTHS_LONG[Number(anchor.slice(5, 7)) - 1]} {anchor.slice(0, 4)}</strong>
            {tools}
          </div>
        )}
      >
        <div className="row">
          {inToolbar ? (
            <select className="mb-zoom" aria-label={t("tijdlijn.zoomen")} value={scale} onChange={(e) => setScale(e.target.value as typeof scale)}>
              {TIMELINE_SCALES.map((s) => <option key={s} value={s}>{TIMELINE_SCALE_LABELS[s]}</option>)}
            </select>
          ) : (
            <div className="segmented" role="group" aria-label={t("tijdlijn.zoomen")}>
              {TIMELINE_SCALES.map((s) => (
                <button key={s} type="button" className={"btn ghost small" + (s === scale ? " active" : "")} aria-pressed={s === scale} onClick={() => setScale(s)}>
                  {TIMELINE_SCALE_LABELS[s]}
                </button>
              ))}
            </div>
          )}
          {setup && (
            <Popover
              label={t("tijdlijn.planning")}
              triggerClassName="btn ghost small"
              width={320}
              trigger={<><SlidersHorizontal aria-hidden /> <span className="lbl">{t("tijdlijn.planning")}</span></>}
            >
              <div className="tl-settings">
                {depProp && (
                  <p className="muted tl-note">
                    {t("tijdlijn.uitlegVeld", { veld: depProp.name })}
                    {setup?.lagProp ? ` ${t("tijdlijn.uitlegWachttijd", { veld: setup.lagProp.name })}` : ""}
                    {cal.workdays ? ` ${t("tijdlijn.uitlegWerkdagen")}` : ""}
                  </p>
                )}
                <label className="tl-setting">
                  <input type="checkbox" checked={showCritical} onChange={(e) => setShowCritical(e.target.checked)} />
                  <span>
                    <b>{t("tijdlijn.kritiek")}</b>
                    <span className="muted">{t("tijdlijn.kritiekUitleg")}</span>
                  </span>
                </label>
                <label className="tl-setting">
                  <input type="checkbox" checked={showBaseline} onChange={(e) => setShowBaseline(e.target.checked)} />
                  <span>
                    <b>{t("tijdlijn.basislijn")}</b>
                    <span className="muted">
                      {baseline ? t("tijdlijn.basislijnVan", { datum: new Date(baseline.takenAt).toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "short", year: "numeric" }), naam: baseline.takenBy }) : t("tijdlijn.basislijnUitleg")}
                    </span>
                  </span>
                </label>
                {editable && (
                  <div className="tl-setting-actions">
                    <button
                      type="button"
                      className="btn small"
                      disabled={baselineBusy}
                      onClick={() => {
                        setBaselineBusy(true);
                        void saveBaselineAction(databaseId, dateProp.id).then((r) => {
                          setBaselineBusy(false);
                          if (!r.ok) return showToast(r.error, { error: true });
                          setBaseline(r.baseline);
                          setShowBaseline(true);
                          showToast(t("tijdlijn.basislijnVastgelegd", { n: r.items }));
                        });
                      }}
                    >
                      {baseline ? t("tijdlijn.basislijnOpnieuw") : t("tijdlijn.basislijnVastleggen")}
                    </button>
                    {baseline && schemaEditable && (
                      <button
                        type="button"
                        className="btn ghost small"
                        disabled={baselineBusy}
                        onClick={() =>
                          void clearBaselineAction(databaseId).then((r) => {
                            if (!r.ok) return showToast(r.error, { error: true });
                            setBaseline(null);
                            setShowBaseline(false);
                          })
                        }
                      >
                        {t("tijdlijn.basislijnWeg")}
                      </button>
                    )}
                  </div>
                )}
                {schemaEditable && (
                  <>
                    <label className="tl-setting">
                      <input type="checkbox" checked={workdays} onChange={(e) => saveSchedule({ workdays: e.target.checked })} />
                      <span>
                        <b>{t("tijdlijn.werkdagen")}</b>
                        <span className="muted">{t("tijdlijn.werkdagenUitleg")}</span>
                      </span>
                    </label>
                    {!setup.milestoneProp && (
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => {
                          const p = { id: newId("p"), name: t("tijdlijn.kolomMijlpaal"), type: "checkbox" as const };
                          saveSchedule({ milestoneProperty: p.id }, [p]);
                        }}
                      >
                        {t("tijdlijn.mijlpalenAan")}
                      </button>
                    )}
                    {depProp && !setup.lagProp && (
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => {
                          const p = { id: newId("p"), name: t("tijdlijn.kolomWachttijd"), type: "number" as const, numberUnit: workdays ? "werkdagen" : "dagen" };
                          saveSchedule({ lagProperty: p.id }, [p]);
                        }}
                      >
                        {t("tijdlijn.wachttijdAan")}
                      </button>
                    )}
                  </>
                )}
              </div>
            </Popover>
          )}
          {!depProp && schemaEditable && dateProp.type === "date" && (
            <button
              type="button"
              className="btn ghost small"
              title={t("tijdlijn.afhankelijkhedenUitleg")}
              onClick={() =>
                void api.saveSchema({
                  ...schema,
                  properties: [...schema.properties, { id: newId("p"), name: t("tijdlijn.kolomWachtOp"), type: "relation", relation: { databaseId }, dependsOn: true }],
                })
              }
            >
              <Link2 aria-hidden /> <span className="lbl">{t("tijdlijn.afhankelijkheden")}</span>
            </button>
          )}
          <button type="button" className="btn ghost small" aria-label={t("tijdlijn.eerder")} onClick={() => step(-1)}><ChevronLeft aria-hidden /></button>
          <button type="button" className="btn ghost small" onClick={() => anchor === ctx.today ? centerAnchor() : setAnchor(ctx.today)}>{t("tijdlijn.vandaag")}</button>
          <button type="button" className="btn ghost small" aria-label={t("tijdlijn.later")} onClick={() => step(1)}><ChevronRight aria-hidden /></button>
        </div>
      </ViewTools>

      {confirm && (
        <div className="tl-confirm" role="alertdialog" aria-live="polite">
          <span>
            {t(confirm.moved.size === 1 ? "tijdlijn.meeschuivenEen" : "tijdlijn.meeschuiven", {
              n: confirm.moved.size,
              hoeveel: (confirm.same ? "" : t("tijdlijn.tot")) + unitLabel(confirm.shift, cal),
              titel: confirm.title,
            })}
            <span className="muted tl-confirm-names">
              {[...confirm.moved.keys()].slice(0, 4).map((id) => plan.get(id)?.title || t("tijdlijn.naamloos")).join(", ")}
              {confirm.moved.size > 4 ? ` ${t("tijdlijn.enMeer", { n: confirm.moved.size - 4 })}` : ""}
            </span>
          </span>
          <button type="button" className="btn primary small" onClick={applyConfirm}>{t("tijdlijn.jaMee")}</button>
          <button type="button" className="btn ghost small" onClick={() => setConfirm(null)}>{t("tijdlijn.neeAlleen")}</button>
        </div>
      )}

      <div className="tl-frame tl-scroll" ref={scroller} style={{ "--tl-row": `${ROW}px` } as React.CSSProperties}>
        <TimelineNames rows={dated} label={dateProp.name} />
        <div className="tl-canvas" style={{ width }}>
          <div className="tl-head">
            <div className="tl-months">
              {monthCells.map((m) => (
                <div key={m.key} className="tl-month" style={{ width: m.days * px }} title={m.label}>
                  <span>{m.days * px >= 125 ? m.label : MONTHS[Number(m.key.slice(5, 7)) - 1]}</span>
                </div>
              ))}
            </div>
            <div className="tl-ticks">
              {scale === "day" &&
                days.map((d) => {
                  const wd = new Date(d + "T12:00").getDay();
                  return (
                    <div key={d} className={"tl-tick" + (wd === 0 || wd === 6 ? " weekend" : "") + (d === ctx.today ? " today" : "")} style={{ width: px }}>
                      <span className="muted">{WEEKDAYS[wd]}</span> {Number(d.slice(8))}
                    </div>
                  );
                })}
              {scale === "week" &&
                days.filter((_, i) => i % 7 === 0).map((d, i) => {
                  const left = i * 7 * px;
                  return (
                    <div key={d} className="tl-tick abs" style={{ left, width: 7 * px }}>
                      {todayOffset >= i * 7 && todayOffset < i * 7 + 3 ? "" : shortDate(d)}
                    </div>
                  );
                })}
              {scale !== "day" && todayOffset >= 0 && todayOffset < span && (
                <span className="tl-now" style={{ left: (todayOffset + .5) * px }} title={t("tijdlijn.vandaag")}>
                  {Number(ctx.today.slice(8))}
                </span>
              )}
            </div>
          </div>
          <div className="tl-body" style={{ height: dated.length ? dated.length * ROW : undefined, backgroundSize: scale === "month" ? undefined : `${scale === "day" ? px : px * 7}px 100%` }}>
            {cal.workdays && scale !== "month" &&
              days.map((d, i) =>
                isWorkday(d, cal) ? null : (
                  <div key={`off-${d}`} className={"tl-off" + (closureName.has(d) ? " closed" : "")} style={{ left: i * px, width: px }} title={closureName.get(d) || undefined} />
                ),
              )}
            {depProp && (
              <DependencyArrows rows={dated} index={index} plan={plan} start={start} px={px} preview={preview} criticalEdges={cp?.edges ?? null} />
            )}
            {todayOffset >= 0 && todayOffset < span && <div className="tl-today" style={{ left: todayOffset * px + px / 2 }} title={t("tijdlijn.vandaag")} />}
            {barIndexes.map((rowIndex) => {
              const r = dated[rowIndex]!;
              const v = preview(r);
              const s = v.start.slice(0, 10);
              const e = (v.end ?? v.start).slice(0, 10);
              const outside = e < start || s > end;
              const left = Math.max(diffDays(start, s), -1) * px;
              const right = Math.min(diffDays(start, e) + 1, span + 1) * px;
              const color = colorOf(r);
              const active = drag?.rowId === r.id;
              const it = plan.get(r.id);
              const milestone = Boolean(it?.milestone);
              const narrow = !milestone && right - left < 80;
              const nextYear = s.slice(0, 4) !== e.slice(0, 4);
              const dates = s === e ? shortDate(s, outside) : `${shortDate(s, outside && nextYear)} – ${shortDate(e, outside)}`;
              const title = r.title || t("tijdlijn.naamloos");
              const critical = Boolean(cp?.critical.has(r.id));
              const slack = cp?.slack.get(r.id);
              const base = showBaseline ? baseline?.rows[r.id] : undefined;
              const late = it && base ? baselineVariance(it, base, cal) : null;
              const hints = [
                conflicts.has(r.id) ? t("tijdlijn.teVroeg") : null,
                critical ? t("tijdlijn.isKritiek") : slack !== undefined && slack > 0 ? t("tijdlijn.speling", { hoeveel: unitLabel(slack, cal) }) : null,
                late ? t(late > 0 ? "tijdlijn.laterDanBasis" : "tijdlijn.eerderDanBasis", { hoeveel: unitLabel(late, cal) }) : null,
              ].filter(Boolean);
              return (
                <div key={r.id} className="tl-row" style={{ top: rowIndex * ROW }} onFocus={() => setFocused(r.id)} onBlur={() => setFocused(null)}>
                  {outside ? (
                    <button type="button" className="tl-offscreen muted" onClick={() => setAnchor(s)} title={t("tijdlijn.gaNaar")} aria-label={`${title}, ${dates}. ${t("tijdlijn.gaNaar")}`}>
                      {s < start ? "←" : "→"} {dates}
                    </button>
                  ) : (
                    <div
                      className={
                        "tl-bar" +
                        (active ? " dragging" : "") +
                        (canDrag ? " draggable" : "") +
                        (narrow ? " narrow" : "") +
                        (conflicts.has(r.id) ? " conflict" : "") +
                        (critical ? " critical" : "") +
                        (milestone ? " milestone" : "")
                      }
                      title={[title, dates, ...hints].join(" · ")}
                      style={
                        milestone
                          ? { left: (diffDays(start, e) + 0.5) * px - 11, ...(color ? { color: `var(--c-${color}-fg)` } : {}) }
                          : {
                              left,
                              width: Math.max(right - left, px),
                              ...(color ? { backgroundColor: `var(--c-${color}-bg)`, color: `var(--c-${color}-fg)` } : {}),
                            }
                      }
                      role="link"
                      tabIndex={0}
                      aria-label={`${r.title || t("tijdlijn.naamloos")}, ${s}${e !== s ? ` ${t("tijdlijn.tot")}${e}` : ""}${hints.length ? `. ${hints.join(". ")}` : ""}`}
                      onKeyDown={(ev) => ev.key === "Enter" && router.push(`/p/${r.id}`)}
                      onPointerDown={(ev) => (canDrag ? begin(ev, r, "move") : undefined)}
                      onPointerMove={onMove}
                      onPointerUp={(ev) => finish(ev, r)}
                      onPointerCancel={() => setDrag(null)}
                      onClick={() => !canDrag && router.push(`/p/${r.id}`)}
                    >
                      {canDrag && !milestone && !oneDay && <span className="tl-handle start" onPointerDown={(ev) => begin(ev, r, "start")} onPointerMove={onMove} onPointerUp={(ev) => finish(ev, r)} aria-hidden />}
                      {milestone ? <span className="tl-diamond" aria-hidden /> : null}
                      {narrow ? (
                        (!depProp || active) && <span aria-hidden className={"tl-date" + (right > width - 110 ? " before" : "")}>{dates}</span>
                      ) : <span className="tl-bar-label">{title}</span>}
                      {canDrag && !milestone && !oneDay && <span className="tl-handle end" onPointerDown={(ev) => begin(ev, r, "end")} onPointerMove={onMove} onPointerUp={(ev) => finish(ev, r)} aria-hidden />}
                    </div>
                  )}
                  {base && (
                    <div
                      className="tl-base"
                      style={{
                        left: Math.max(diffDays(start, base.start), -1) * px,
                        width: Math.max((Math.min(diffDays(start, base.end) + 1, span + 1) - Math.max(diffDays(start, base.start), -1)) * px, 4),
                      }}
                      title={t("tijdlijn.basislijnBalk", { van: base.start, tot: base.end })}
                      aria-hidden
                    />
                  )}
                </div>
              );
            })}
            {dated.length === 0 && <p className="muted tl-empty">{t("tijdlijn.leeg")}</p>}
          </div>
        </div>
      </div>

      {cp && (
        <p className="tl-legend muted">
          <span className="tl-key critical" aria-hidden /> {t("tijdlijn.legendaKritiek", { eind: cp.end ?? "" })}
        </p>
      )}
      {undated.length > 0 && (
        <details className="tl-undated">
          <summary className="muted">{t(undated.length === 1 ? "tijdlijn.zonderDatumEen" : "tijdlijn.zonderDatum", { n: undated.length })}</summary>
          <ul>
            {undated.map((r) => (
              <li key={r.id}>
                <Link prefetch={false} href={`/p/${r.id}`}>{r.title || t("tijdlijn.naamloos")}</Link>
                {canDrag && (
                  <button type="button" className="btn ghost small" onClick={() => api.updateRow(r.id, { props: { [dateProp.id]: oneDay ? { start: ctx.today } : { start: ctx.today, end: addDays(ctx.today, 6) } } })}>
                    <CalendarPlus aria-hidden /> {t("tijdlijn.inplannen")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {canDrag && (
        <button
          type="button"
          className="btn ghost small tl-add"
          onClick={() => void api.addRow({ title: t("bordkop.nieuwItem"), props: { ...defaultsFromView(view, schema, ctx), ...newRowProps, [dateProp.id]: oneDay ? { start: ctx.today } : { start: ctx.today, end: addDays(ctx.today, 4) } } })}
        >
          + {t("tijdlijn.nieuw")}
        </button>
      )}
    </div>
  );
}

/**
 * Datum na slepen, met werkdagen: een begin valt op de eerstvolgende werkdag, een eind op de vorige, en verplaatsen
 * houdt de duur in werkdagen.
 */
function snap(before: DateValue, next: DateValue, mode: "move" | "start" | "end", cal: WorkCalendar): DateValue {
  if (!cal.workdays) return next;
  const s0 = before.start.slice(0, 10);
  const e0 = (before.end ?? before.start).slice(0, 10);
  let s = next.start.slice(0, 10);
  let e = (next.end ?? next.start).slice(0, 10);
  if (mode === "move") ({ start: s, end: e } = moveTo({ start: s0, end: e0 }, s, cal));
  else if (mode === "start") s = toWorkday(s, cal) > e ? e : toWorkday(s, cal);
  else e = toWorkday(e, cal, -1) < s ? s : toWorkday(e, cal, -1);
  return e === s ? { start: s } : { start: s, end: e };
}

/** Pijlen van het eind van een item naar het begin van wat erop wacht, met de wachttijd erbij. */
const DependencyArrows = memo(function DependencyArrows({
  rows,
  index,
  plan,
  start,
  px,
  preview,
  criticalEdges,
}: {
  rows: Row[];
  index: Map<string, number>;
  plan: Map<string, PlanItem>;
  start: string;
  px: number;
  preview: (r: Row) => DateValue;
  criticalEdges: Set<string> | null;
}) {
  const paths: { key: string; d: string; late: boolean; critical: boolean; lag: number; x: number; y: number }[] = [];
  for (const r of rows) {
    const it = plan.get(r.id);
    if (!it?.deps.length) continue;
    const v = preview(r);
    for (const depId of it.deps) {
      const i = index.get(depId);
      const dep = i === undefined ? null : rows[i];
      if (!dep) continue;
      const dv = preview(dep);
      const x1 = (diffDays(start, (dv.end ?? dv.start).slice(0, 10)) + 1) * px;
      const x2 = diffDays(start, v.start.slice(0, 10)) * px;
      const y1 = i! * ROW + ROW / 2;
      const y2 = index.get(r.id)! * ROW + ROW / 2;
      const mid = Math.max(x1 + 6, Math.min(x2 - 6, x1 + 10));
      paths.push({ key: `${depId}-${r.id}`, d: `M ${x1} ${y1} H ${mid} V ${y2} H ${x2 - 1}`, late: x2 < x1, critical: Boolean(criticalEdges?.has(`${depId}>${r.id}`)), lag: it.lag, x: mid + 3, y: y2 - 4 });
    }
  }
  if (!paths.length) return null;
  return (
    <svg className="tl-arrows" aria-hidden style={{ height: rows.length * ROW }}>
      <defs>
        <marker id="tl-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L8,4 L0,8 z" fill="currentColor" />
        </marker>
      </defs>
      {paths.map((p) => (
        <g key={p.key} className={(p.late ? "late" : "") + (p.critical ? " critical" : "")}>
          <path d={p.d} markerEnd="url(#tl-arrow)" />
          {p.lag !== 0 && (
            <text x={p.x} y={p.y} className="tl-lag">
              {p.lag > 0 ? `+${p.lag}` : p.lag}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
});
