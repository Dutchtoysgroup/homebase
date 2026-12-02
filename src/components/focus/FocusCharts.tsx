"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { focusChartAction } from "@/app/focus-actions";
import { chartPeriod, focusChart, formatFocusTime, type ChartList, type ChartRange, type ChartRecord } from "@/lib/focus-model";
import { dayKey } from "@/lib/db-model";

/**
 * Statistieken onder Focus, zoals in TickTick: focustijd per dag (of maand), de beste focustijd per uur en de
 * verdeling over taken. Eén filterrij voor alles (week, maand, jaar). Elke grafiek heeft één kleur (de hoeveelheid
 * staat in de hoogte of lengte), een tooltip bij aanwijzen of focus, en een tabel als alternatief.
 */

const RANGES: { key: ChartRange; label: string }[] = [
  { key: "week", label: "Week" },
  { key: "month", label: "Maand" },
  { key: "year", label: "Jaar" },
];

/** Lokale dag en uur in de browser. */
const localParts = (ms: number) => {
  const d = new Date(ms);
  return { day: dayKey(d), hour: d.getHours() };
};

/** Mooie stappen voor de as: 5 min tot 12 uur. */
const STEPS = [300, 600, 900, 1800, 3600, 7200, 10800, 14400, 21600, 43200, 86400, 172800, 360000];
function axis(max: number): number[] {
  const step = STEPS.find((s) => max / s <= 4) ?? STEPS[STEPS.length - 1];
  const top = Math.max(step, Math.ceil(max / step) * step);
  return Array.from({ length: top / step + 1 }, (_, i) => i * step);
}

export function FocusCharts({ refreshKey }: { refreshKey: string }) {
  const [range, setRange] = useState<ChartRange>("week");
  const [shift, setShift] = useState(0);
  const today = dayKey(new Date());
  const period = useMemo(() => chartPeriod(range, today, shift), [range, today, shift]);
  const [records, setRecords] = useState<ChartRecord[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let stale = false;
    setLoading(true);
    focusChartAction(period.from, period.to).then(
      (r) => !stale && (setRecords(r), setLoading(false)),
      () => !stale && setLoading(false),
    );
    return () => {
      stale = true;
    };
  }, [period.from, period.to, refreshKey]);

  const chart = useMemo(() => (records ? focusChart(records, range, period, localParts) : null), [records, range, period]);
  // Gemiddeld per dag: over de dagen die al geweest zijn (een week die nog loopt, telt tot en met vandaag).
  const daysSoFar = useMemo(() => {
    const end = period.to <= today ? period.to : today;
    const ms = Date.parse(`${end}T12:00:00Z`) - Date.parse(`${period.from}T12:00:00Z`);
    return Math.max(1, Math.round(ms / 86_400_000) + (period.to <= today ? 0 : 1));
  }, [period, today]);

  return (
    <section className="focus-card focus-charts" aria-labelledby="focus-stats-title">
      <div className="focus-charts-head">
        <h2 id="focus-stats-title">Statistieken</h2>
        <div className="focus-filter">
          <div className="tt-seg" role="radiogroup" aria-label="Periode">
            {RANGES.map((r) => (
              <button key={r.key} type="button" role="radio" aria-checked={range === r.key} className={range === r.key ? "on" : ""} onClick={() => (setRange(r.key), setShift(0))}>
                {r.label}
              </button>
            ))}
          </div>
          <button type="button" className="btn ghost small tt-icon-btn" aria-label="Vorige periode" onClick={() => setShift((s) => s - 1)}>
            <ChevronLeft aria-hidden />
          </button>
          <strong className="focus-period" aria-live="polite">{period.label}</strong>
          <button type="button" className="btn ghost small tt-icon-btn" aria-label="Volgende periode" disabled={shift >= 0} onClick={() => setShift((s) => Math.min(0, s + 1))}>
            <ChevronRight aria-hidden />
          </button>
          {shift !== 0 && (
            <button type="button" className="btn ghost small" onClick={() => setShift(0)}>
              Nu
            </button>
          )}
        </div>
      </div>

      <div className={"focus-charts-body" + (loading && chart ? " is-loading" : "")} aria-busy={loading}>
        {chart && (
          <>
            <div className="focus-stats focus-stats-3">
              <div className="focus-stat">
                <span className="focus-stat-label">Focustijd</span>
                <span className="focus-stat-value">{formatFocusTime(chart.totalSeconds)}</span>
              </div>
              <div className="focus-stat">
                <span className="focus-stat-label">Pomo&apos;s</span>
                <span className="focus-stat-value">{chart.totalPomos}</span>
              </div>
              <div className="focus-stat">
                <span className="focus-stat-label">Gemiddeld per dag</span>
                <span className="focus-stat-value">{formatFocusTime(chart.totalSeconds / daysSoFar)}</span>
              </div>
            </div>

            <div className="focus-chart-grid">
              <figure className="focus-chart focus-chart-wide">
                <figcaption>
                  Focustijd per {range === "year" ? "maand" : "dag"}
                  <span className="muted">{chart.activeDays ? ` · ${chart.activeDays} ${chart.activeDays === 1 ? "dag" : "dagen"} met focus` : ""}</span>
                </figcaption>
                <Columns
                  name={`Focustijd per ${range === "year" ? "maand" : "dag"}`}
                  items={chart.buckets.map((b) => ({ key: b.key, label: b.label, long: b.long, value: b.seconds, extra: b.pomos ? `${b.pomos} pomo${b.pomos === 1 ? "" : "'s"}` : "", current: range === "year" ? b.key === today.slice(0, 7) : b.key === today }))}
                  labelEvery={range === "month" ? 5 : 1}
                />
              </figure>
              <figure className="focus-chart">
                <figcaption>Beste focustijd (per uur van de dag)</figcaption>
                <Columns
                  name="Focustijd per uur van de dag"
                  items={chart.hours.map((v, h) => ({ key: String(h), label: String(h), long: `${h}:00 – ${h + 1}:00`, value: v, extra: "" }))}
                  labelEvery={6}
                />
              </figure>
              <figure className="focus-chart">
                <figcaption>Per lijst</figcaption>
                <ListBars lists={chart.lists} withoutTask={chart.withoutTaskSeconds} total={chart.totalSeconds} />
              </figure>
            </div>
          </>
        )}
        {!chart && <p className="muted">Laden…</p>}
      </div>
    </section>
  );
}

interface ColumnItem {
  key: string;
  label: string;
  long: string;
  value: number;
  extra: string;
  current?: boolean;
}

/** Staafdiagram (kolommen): één reeks, waarde in de hoogte; de hoogste kolom krijgt zijn waarde erboven. */
function Columns({ name, items, labelEvery }: { name: string; items: ColumnItem[]; labelEvery: number }) {
  const max = Math.max(0, ...items.map((i) => i.value));
  const ticks = axis(max || 3600);
  const top = ticks[ticks.length - 1];
  const peak = max > 0 ? items.findIndex((i) => i.value === max) : -1;
  const [tip, setTip] = useState<{ i: number; x: number } | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const show = (i: number, el: HTMLElement) => {
    const box = plot.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    // Binnen de grafiek houden (de tooltip is zo'n 120 px breed).
    if (box) setTip({ i, x: Math.min(box.width - 60, Math.max(60, r.left - box.left + r.width / 2)) });
  };
  return (
    <div className="fc-columns">
      <div className="fc-plot" ref={plot} onPointerLeave={() => setTip(null)}>
        <div className="fc-grid" aria-hidden>
          {ticks.map((t) => (
            <div key={t} className="fc-gridline" style={{ bottom: `${(t / top) * 100}%` }}>
              <span>{t === 0 ? "0" : formatFocusTime(t)}</span>
            </div>
          ))}
        </div>
        <div className="fc-bars" role="list" aria-label={name}>
          {items.map((it, i) => (
            <div
              key={it.key}
              role="listitem"
              tabIndex={0}
              className={"fc-col" + (it.current ? " current" : "") + (tip?.i === i ? " hover" : "")}
              aria-label={`${it.long}: ${formatFocusTime(it.value)}${it.extra ? `, ${it.extra}` : ""}`}
              onPointerEnter={(e) => show(i, e.currentTarget)}
              onFocus={(e) => show(i, e.currentTarget)}
              onBlur={() => setTip(null)}
            >
              {it.value > 0 && (
                <span className="fc-bar" style={{ height: `${Math.max(1.5, (it.value / top) * 100)}%` }}>
                  {i === peak && <span className="fc-peak">{formatFocusTime(it.value)}</span>}
                </span>
              )}
            </div>
          ))}
        </div>
        {tip && items[tip.i] && (
          <div className="fc-tip" role="presentation" style={{ left: tip.x, bottom: `calc(${Math.min(100, (items[tip.i].value / top) * 100)}% + 8px)` }}>
            <strong>{formatFocusTime(items[tip.i].value)}</strong>
            <span>{items[tip.i].long}</span>
            {items[tip.i].extra && <span>{items[tip.i].extra}</span>}
          </div>
        )}
      </div>
      <div className="fc-labels" aria-hidden>
        {items.map((it, i) => (
          <span key={it.key} className={it.current ? "current" : undefined}>
            {i % labelEvery === 0 || (labelEvery > 1 && i === items.length - 1 && i % labelEvery > labelEvery / 2) ? it.label : ""}
          </span>
        ))}
      </div>
      <details className="fc-table">
        <summary>Als tabel</summary>
        <table>
          <tbody>
            {items
              .filter((it) => it.value > 0)
              .map((it) => (
                <tr key={it.key}>
                  <th scope="row">{it.long}</th>
                  <td>{formatFocusTime(it.value)}</td>
                  {items.some((x) => x.extra) && <td>{it.extra}</td>}
                </tr>
              ))}
            {!items.some((it) => it.value > 0) && (
              <tr>
                <td>Geen focus in deze periode.</td>
              </tr>
            )}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** Liggende staven per taak; de waarde staat aan het eind van de staaf. Overig en Zonder taak in grijs. */
/**
 * Liggende staven per lijst (de lijst van de gekoppelde taak); de waarde staat aan het eind van de staaf. De taken van
 * een lijst staan in de tooltip en de tabel. Focus zonder taak is één regel eronder, geen staaf.
 */
function ListBars({ lists, withoutTask, total }: { lists: ChartList[]; withoutTask: number; total: number }) {
  const max = Math.max(1, ...lists.map((l) => l.seconds));
  const [tip, setTip] = useState<string | null>(null);
  const without = withoutTask > 0 && total > 0 && (
    <p className="fc-without muted">
      {lists.length ? `${Math.round((withoutTask / total) * 100)}% zonder taak (${formatFocusTime(withoutTask)})` : `Nog geen focus met een taak (${formatFocusTime(withoutTask)} zonder taak). Kies een taak bij de timer om dit te vullen.`}
    </p>
  );
  if (!lists.length) return without || <p className="muted fc-empty">Geen focus in deze periode.</p>;
  const tasksText = (l: ChartList) => l.tasks.map((t) => `${t.title} ${formatFocusTime(t.seconds)}`).join(", ");
  return (
    <>
      <ul className="fc-tasks" aria-label="Focustijd per lijst" onPointerLeave={() => setTip(null)}>
        {lists.map((l) => (
          <li
            key={l.key}
            tabIndex={0}
            className={(l.other ? "muted-bar" : "") + (tip === l.key ? " hover" : "")}
            aria-label={`${l.name}: ${formatFocusTime(l.seconds)}${l.tasks.length ? `. ${tasksText(l)}` : ""}`}
            onPointerEnter={() => setTip(l.key)}
            onFocus={() => setTip(l.key)}
            onBlur={() => setTip(null)}
          >
            <span className="fc-task-name" title={l.name}>
              <span className={"tt-dot" + (l.color ? ` c-${l.color}` : " fc-dot-none")} aria-hidden />
              {l.name}
            </span>
            <span className="fc-task-track">
              {/* De waarde staat naast de staaf; de staaf houdt daar ruimte voor. */}
              <span className="fc-task-bar" style={{ width: `max(3px, calc((100% - 64px) * ${(l.seconds / max).toFixed(4)}))` }} />
              <span className="fc-task-value">{formatFocusTime(l.seconds)}</span>
            </span>
            {tip === l.key && l.tasks.length > 0 && (
              <span className="fc-list-tip" role="presentation">
                {l.tasks.map((t) => (
                  <span key={t.title}>
                    <strong>{formatFocusTime(t.seconds)}</strong> {t.title}
                  </span>
                ))}
              </span>
            )}
          </li>
        ))}
      </ul>
      {without}
      <details className="fc-table">
        <summary>Als tabel</summary>
        <table>
          <tbody>
            {lists.map((l) => (
              <Fragment key={l.key}>
                <tr>
                  <th scope="row"><b>{l.name}</b></th>
                  <td><b>{formatFocusTime(l.seconds)}</b></td>
                </tr>
                {l.tasks.map((t) => (
                  <tr key={`${l.key}-${t.title}`}>
                    <th scope="row" className="fc-sub">{t.title}</th>
                    <td>{formatFocusTime(t.seconds)}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
            {withoutTask > 0 && (
              <tr>
                <th scope="row">Zonder taak</th>
                <td>{formatFocusTime(withoutTask)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </details>
    </>
  );
}
