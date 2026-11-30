"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { showToast } from "@/components/Toast";
import { CalendarPlus, ChevronLeft, ChevronRight, Link2 } from "lucide-react";
import {
  addDays,
  cascadeDependencies,
  defaultsFromView,
  dependencyConflicts,
  dependencyProperty,
  newId,
  diffDays,
  shiftDate,
  TIMELINE_DAY_PX,
  TIMELINE_SCALE_LABELS,
  TIMELINE_SCALES,
  weekStart,
  type Color,
  type DateValue,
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
 */

const MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const MONTHS_LONG = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const WEEKDAYS = ["zo", "ma", "di", "wo", "do", "vr", "za"];

/** Hoeveel dagen het venster beslaat, per zoomniveau. */
const SPAN: Record<TimelineScale, number> = { day: 35, week: 112, month: 365 };
/** Waar het venster begint ten opzichte van het ankerpunt. */
const LEAD: Record<TimelineScale, number> = { day: 7, week: 21, month: 45 };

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
  const [anchor, setAnchor] = useState(ctx.today);
  const [drag, setDragState] = useState<Drag | null>(null);
  // Ook in een ref: pointer-events van rand en balk lopen door elkaar heen, en de state is pas na een render bij.
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const scroller = useRef<HTMLDivElement>(null);
  const px = TIMELINE_DAY_PX[scale];

  useEffect(() => setScale(view.timelineScale ?? "week"), [view.timelineScale]);

  const start = useMemo(() => {
    const s = addDays(anchor, -LEAD[scale]);
    return scale === "day" ? s : scale === "week" ? weekStart(s) : s.slice(0, 8) + "01";
  }, [anchor, scale]);
  const span = SPAN[scale];
  const days = useMemo(() => Array.from({ length: span }, (_, i) => addDays(start, i)), [start, span]);
  const end = days[days.length - 1]!;

  // Bij openen en bij "Vandaag": vandaag in beeld, iets van links.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, diffDays(start, anchor) * px - 120);
  }, [start, anchor, px]);

  if (!dateProp) return <p className="muted empty-db">Kies bij Weergave een datumveld voor de tijdlijn.</p>;

  const dateOf = (r: Row) => (r.props[dateProp.id] as DateValue | null) ?? null;
  const depProp = dependencyProperty(schema, databaseId);
  const conflicts = depProp ? dependencyConflicts(rows, dateProp.id, depProp.id) : new Set<string>();
  const dated = rows.filter((r) => dateOf(r));
  const undated = rows.filter((r) => !dateOf(r));
  const canDrag = editable && dateProp.type === "date";

  const colorOf = (r: Row): Color | null => {
    if (colorOverride) return colorOverride(r);
    if (!colorProp) return null;
    const v = r.props[colorProp.id];
    return colorProp.options?.find((o) => o.id === v)?.color ?? null;
  };

  const preview = (r: Row): DateValue => {
    const v = dateOf(r)!;
    return drag && drag.rowId === r.id && drag.days !== 0 ? shiftDate(v, drag.mode, drag.days) : v;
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
    const next = shiftDate(dateOf(r)!, d.mode, d.days);
    api.updateRow(r.id, { props: { [dateProp.id]: next } });
    // Wat erop wacht, schuift mee (alleen als het anders te vroeg zou beginnen).
    if (depProp && d.mode !== "start") {
      const moved = cascadeDependencies(rows, dateProp.id, depProp.id, r.id, next);
      for (const [id, v] of moved) api.updateRow(id, { props: { [dateProp.id]: v } });
      if (moved.size) showToast(`${moved.size} ${moved.size === 1 ? "item schoof" : "items schoven"} mee.`);
    }
  };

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
      <div className="cal-bar">
        <strong className="cal-label">{MONTHS_LONG[Number(anchor.slice(5, 7)) - 1]} {anchor.slice(0, 4)}</strong>
        <div className="row">
          <div className="segmented" role="group" aria-label="Zoomen">
            {TIMELINE_SCALES.map((s) => (
              <button key={s} type="button" className={"btn ghost small" + (s === scale ? " active" : "")} aria-pressed={s === scale} onClick={() => setScale(s)}>
                {TIMELINE_SCALE_LABELS[s]}
              </button>
            ))}
          </div>
          {!depProp && schemaEditable && dateProp.type === "date" && (
            <button
              type="button"
              className="btn ghost small"
              title="Voegt het veld Wacht op toe: daarmee zeg je dat een item pas kan beginnen als een ander klaar is"
              onClick={() =>
                void api.saveSchema({
                  ...schema,
                  properties: [...schema.properties, { id: newId("p"), name: "Wacht op", type: "relation", relation: { databaseId }, dependsOn: true }],
                })
              }
            >
              <Link2 aria-hidden /> Afhankelijkheden
            </button>
          )}
          <button type="button" className="btn ghost small" aria-label="Eerder" onClick={() => step(-1)}><ChevronLeft aria-hidden /></button>
          <button type="button" className="btn ghost small" onClick={() => setAnchor(ctx.today)}>Vandaag</button>
          <button type="button" className="btn ghost small" aria-label="Later" onClick={() => step(1)}><ChevronRight aria-hidden /></button>
        </div>
      </div>

      <div className="tl-frame">
        <div className="tl-names" aria-hidden>
          <div className="tl-head-spacer" />
          {dated.map((r) => (
            <div key={r.id} className="tl-name">
              <Link href={`/p/${r.id}`} tabIndex={-1}>{r.title || "Naamloos"}</Link>
            </div>
          ))}
        </div>
        <div className="tl-scroll" ref={scroller}>
          <div className="tl-canvas" style={{ width }}>
            <div className="tl-head">
              <div className="tl-months">
                {monthCells.map((m) => (
                  <div key={m.key} className="tl-month" style={{ width: m.days * px }}>
                    <span>{m.days * px > 60 ? m.label : MONTHS[Number(m.key.slice(5, 7)) - 1]}</span>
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
                  days.filter((d, i) => i === 0 || new Date(d + "T12:00").getDay() === 1).map((d) => {
                    const left = diffDays(start, d) * px;
                    return (
                      <div key={d} className="tl-tick abs" style={{ left }}>
                        {Number(d.slice(8))} {MONTHS[Number(d.slice(5, 7)) - 1]}
                      </div>
                    );
                  })}
              </div>
            </div>
            <div className="tl-body" style={{ backgroundSize: scale === "month" ? undefined : `${scale === "day" ? px : px * 7}px 100%` }}>
              {depProp && <DependencyArrows rows={dated} dateOf={dateOf} depProp={depProp.id} start={start} px={px} preview={preview} />}
              {todayOffset >= 0 && todayOffset < span && <div className="tl-today" style={{ left: todayOffset * px + px / 2 }} title="Vandaag" />}
              {dated.map((r) => {
                const v = preview(r);
                const s = v.start.slice(0, 10);
                const e = (v.end ?? v.start).slice(0, 10);
                const outside = e < start || s > end;
                const left = Math.max(diffDays(start, s), -1) * px;
                const right = Math.min(diffDays(start, e) + 1, span + 1) * px;
                const color = colorOf(r);
                const active = drag?.rowId === r.id;
                return (
                  <div key={r.id} className="tl-row">
                    {outside ? (
                      <button type="button" className="tl-offscreen muted" onClick={() => setAnchor(s)} title="Ga naar dit item">
                        {s < start ? "←" : "→"} {r.title || "Naamloos"}
                      </button>
                    ) : (
                      <div
                        className={"tl-bar" + (active ? " dragging" : "") + (canDrag ? " draggable" : "") + (conflicts.has(r.id) ? " conflict" : "")}
                        title={conflicts.has(r.id) ? "Begint voordat iets waarop dit item wacht klaar is" : undefined}
                        style={{
                          left,
                          width: Math.max(right - left, px),
                          ...(color ? { background: `var(--c-${color}-bg)`, color: `var(--c-${color}-fg)`, borderColor: `var(--c-${color}-fg)` } : {}),
                        }}
                        role="link"
                        tabIndex={0}
                        aria-label={`${r.title || "Naamloos"}, ${s}${e !== s ? ` tot ${e}` : ""}`}
                        onKeyDown={(ev) => ev.key === "Enter" && router.push(`/p/${r.id}`)}
                        onPointerDown={(ev) => (canDrag ? begin(ev, r, "move") : undefined)}
                        onPointerMove={onMove}
                        onPointerUp={(ev) => finish(ev, r)}
                        onPointerCancel={() => setDrag(null)}
                        onClick={() => !canDrag && router.push(`/p/${r.id}`)}
                      >
                        {canDrag && <span className="tl-handle start" onPointerDown={(ev) => begin(ev, r, "start")} onPointerMove={onMove} onPointerUp={(ev) => finish(ev, r)} aria-hidden />}
                        <span className="tl-bar-label">{r.title || "Naamloos"}</span>
                        {canDrag && <span className="tl-handle end" onPointerDown={(ev) => begin(ev, r, "end")} onPointerMove={onMove} onPointerUp={(ev) => finish(ev, r)} aria-hidden />}
                      </div>
                    )}
                  </div>
                );
              })}
              {dated.length === 0 && <p className="muted tl-empty">Nog geen items met een datum.</p>}
            </div>
          </div>
        </div>
      </div>

      {depProp && <p className="muted tl-note">Afhankelijkheden zet je in het veld <b>{depProp.name}</b> van een item. Verschuif je een item, dan schuift wat erop wacht mee.</p>}
      {undated.length > 0 && (
        <details className="tl-undated">
          <summary className="muted">{undated.length} {undated.length === 1 ? "item" : "items"} zonder datum</summary>
          <ul>
            {undated.map((r) => (
              <li key={r.id}>
                <Link href={`/p/${r.id}`}>{r.title || "Naamloos"}</Link>
                {canDrag && (
                  <button type="button" className="btn ghost small" onClick={() => api.updateRow(r.id, { props: { [dateProp.id]: { start: ctx.today, end: addDays(ctx.today, 6) } } })}>
                    <CalendarPlus aria-hidden /> Inplannen vanaf vandaag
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
          onClick={() => void api.addRow({ title: "Nieuw item", props: { ...defaultsFromView(view, schema, ctx), ...newRowProps, [dateProp.id]: { start: ctx.today, end: addDays(ctx.today, 4) } } })}
        >
          + Nieuw item vanaf vandaag
        </button>
      )}
    </div>
  );
}

/** Pijlen van het eind van een item naar het begin van wat erop wacht. */
function DependencyArrows({
  rows,
  dateOf,
  depProp,
  start,
  px,
  preview,
}: {
  rows: Row[];
  dateOf: (r: Row) => DateValue | null;
  depProp: string;
  start: string;
  px: number;
  preview: (r: Row) => DateValue;
}) {
  const ROW = 36;
  const index = new Map(rows.map((r, i) => [r.id, i]));
  const paths: { key: string; d: string; late: boolean }[] = [];
  for (const r of rows) {
    const deps = r.props[depProp];
    if (!Array.isArray(deps) || !dateOf(r)) continue;
    const v = preview(r);
    for (const depId of deps as string[]) {
      const i = index.get(depId);
      const dep = i === undefined ? null : rows[i];
      if (!dep || !dateOf(dep)) continue;
      const dv = preview(dep);
      const x1 = (diffDays(start, (dv.end ?? dv.start).slice(0, 10)) + 1) * px;
      const x2 = diffDays(start, v.start.slice(0, 10)) * px;
      const y1 = i! * ROW + ROW / 2;
      const y2 = index.get(r.id)! * ROW + ROW / 2;
      const mid = Math.max(x1 + 6, Math.min(x2 - 6, x1 + 10));
      paths.push({ key: `${depId}-${r.id}`, d: `M ${x1} ${y1} H ${mid} V ${y2} H ${x2 - 1}`, late: x2 < x1 });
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
        <path key={p.key} d={p.d} className={p.late ? "late" : undefined} markerEnd="url(#tl-arrow)" />
      ))}
    </svg>
  );
}
