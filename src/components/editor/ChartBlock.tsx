"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChartColumn, Settings2, X } from "lucide-react";
import { getRelationTargets, getStatusChangesAction } from "@/app/actions";
import {
  BY_BOARD,
  BY_STATUS_GROUP,
  CHART_KINDS,
  CHART_KIND_LABELS,
  MAX_CHART_BOARDS,
  TREND_MEASURES,
  TREND_WEEKS,
  boardColor,
  boardsWithout,
  chartDataMulti,
  chartFields,
  metricLabel,
  trendSeries,
  trendWeeks,
  type ChartKind,
  type ChartSource,
  type StatusChange,
  type TrendMeasure,
} from "@/lib/chart-model";
import { useLab } from "@/components/Labs";
import { useBijnaInBeeld } from "./BordVenster";
import { loadBlockDatabase, type BlockSource } from "./board-sources";
import { dayKey } from "@/lib/db-model";
import type { ChartProps } from "./schema";
import { t } from "@/lib/teksten";
import { chartBoards, filterPageRows, pageFilterActive } from "@/lib/page-filter";
import { pageFilterStore, usePageFilter } from "./page-filter-store";

/**
 * Grafiekblok voor dashboards. Haalt de borden op met jouw rechten (wat je niet mag zien, telt niet mee) en ververst
 * elke minuut. Over een of meer borden (plan 4.8 punt 2), ook als verloop per week uit het activiteitenlog. Instellen
 * kan wie de pagina mag bewerken.
 */

type Targets = { id: string; title: string; spaceName: string }[];

const kindOf = (k: string): ChartKind => ((CHART_KINDS as readonly string[]).includes(k) ? (k as ChartKind) : "bar");
const measureOf = (m: string): TrendMeasure => ((TREND_MEASURES as readonly string[]).includes(m) ? (m as TrendMeasure) : "open");
const weeksOf = (w: unknown): number => ((TREND_WEEKS as readonly number[]).includes(Number(w)) ? Number(w) : 12);
const nl = (n: number) => n.toLocaleString("nl-NL");

function Settings({ props, update, targets, data }: { props: ChartProps; update: (p: Partial<ChartProps>) => void; targets: Targets | null; data: (BlockSource | null)[] }) {
  const first = data[0] ?? null;
  const fields = first ? chartFields(first.schema) : { groupable: [], numeric: [] };
  const extra = chartBoards(props.boards);
  const kind = kindOf(props.kind);
  const multi = extra.length > 0;
  const setExtra = (ids: string[]) => update({ boards: JSON.stringify(ids) });
  const titleOf = (id: string) => targets?.find((x) => x.id === id)?.title ?? data.find((d) => d?.id === id)?.title ?? "…";
  return (
    <div className="chart-settings" onKeyDown={(e) => e.stopPropagation()}>
      <label>
        {t("grafiek.bord")}
        <select value={props.databaseId} onChange={(e) => update({ databaseId: e.target.value, groupBy: "", metric: "count", boards: JSON.stringify(extra.filter((x) => x !== e.target.value)) })}>
          <option value="">{t("grafiek.kiesBord")}</option>
          {(targets ?? []).map((x) => (
            <option key={x.id} value={x.id}>{x.title} · {x.spaceName}</option>
          ))}
        </select>
      </label>
      {first && (
        <>
          <label>
            {t("grafiek.soort")}
            <select value={kind} onChange={(e) => update({ kind: e.target.value })}>
              {CHART_KINDS.map((k) => <option key={k} value={k}>{CHART_KIND_LABELS[k]}</option>)}
            </select>
          </label>
          {kind === "trend" ? (
            <>
              <label>
                {t("grafiek.meten")}
                <select value={measureOf(props.measure)} onChange={(e) => update({ measure: e.target.value })}>
                  {TREND_MEASURES.map((m) => <option key={m} value={m}>{t(`grafiek.trend.${m}`)}</option>)}
                </select>
              </label>
              <label>
                {t("grafiek.weken")}
                <select value={weeksOf(props.weeks)} onChange={(e) => update({ weeks: Number(e.target.value) })}>
                  {TREND_WEEKS.map((w) => <option key={w} value={w}>{t("grafiek.wekenAantal", { n: w })}</option>)}
                </select>
              </label>
            </>
          ) : (
            <>
              {kind !== "number" && (
                <label>
                  {t("grafiek.per")}
                  <select value={props.groupBy} onChange={(e) => update({ groupBy: e.target.value })}>
                    <option value="">{t("grafiek.kiesVeld")}</option>
                    <option value={BY_STATUS_GROUP}>{t("grafiek.perStatusgroep")}</option>
                    {multi && <option value={BY_BOARD}>{t("grafiek.perBord")}</option>}
                    {fields.groupable.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
              )}
              <label>
                {t("grafiek.waarde")}
                <select value={props.metric} onChange={(e) => update({ metric: e.target.value })}>
                  <option value="count">{t("grafiek.aantal")}</option>
                  {fields.numeric.flatMap((p) => [
                    <option key={`sum:${p.id}`} value={`sum:${p.id}`}>{t("grafiek.som", { naam: p.name })}</option>,
                    <option key={`avg:${p.id}`} value={`avg:${p.id}`}>{t("grafiek.gemiddelde", { naam: p.name })}</option>,
                  ])}
                </select>
              </label>
            </>
          )}
          <label>
            {t("grafiek.naam")}
            <input defaultValue={props.title} placeholder={first.title} maxLength={100} onBlur={(e) => e.target.value !== props.title && update({ title: e.target.value })} />
          </label>
          {kind !== "trend" && (
            <label className="row-check">
              <input type="checkbox" checked={props.onlyOpen} onChange={(e) => update({ onlyOpen: e.target.checked })} /> {t("grafiek.alleenOpen")}
            </label>
          )}
          {kind === "bar" && multi && props.groupBy !== BY_BOARD && (
            <label className="row-check">
              <input type="checkbox" checked={props.split} onChange={(e) => update({ split: e.target.checked })} /> {t("grafiek.splitsen")}
            </label>
          )}
          <div className="chart-boards">
            <span className="chart-boards-label">{t("grafiek.meerBorden")}</span>
            {extra.map((id) => (
              <span key={id} className="chart-board-chip">
                {titleOf(id)}
                <button type="button" aria-label={t("grafiek.weghalen", { naam: titleOf(id) })} onClick={() => setExtra(extra.filter((x) => x !== id))}>
                  <X aria-hidden />
                </button>
              </span>
            ))}
            {extra.length < MAX_CHART_BOARDS - 1 && (
              <select aria-label={t("grafiek.bordErbij")} value="" onChange={(e) => e.target.value && setExtra([...extra, e.target.value])}>
                <option value="">{t("grafiek.bordErbij")}</option>
                {(targets ?? [])
                  .filter((x) => x.id !== props.databaseId && !extra.includes(x.id))
                  .map((x) => (
                    <option key={x.id} value={x.id}>{x.title} · {x.spaceName}</option>
                  ))}
              </select>
            )}
            <span className="muted chart-boards-help">{t("grafiek.meerBordenUitleg")}</span>
          </div>
        </>
      )}
    </div>
  );
}

function Donut({ points, total }: { points: { key: string; label: string; color: string; value: number }[]; total: number }) {
  const sum = points.reduce((a, p) => a + Math.max(p.value, 0), 0) || 1;
  const R = 42;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="chart-donut">
      <svg viewBox="0 0 100 100" role="img" aria-label={CHART_KIND_LABELS.donut}>
        <circle cx="50" cy="50" r={R} fill="none" stroke="var(--secondary)" strokeWidth="14" />
        {points.map((p) => {
          const len = (Math.max(p.value, 0) / sum) * C;
          const el = (
            <circle
              key={p.key}
              cx="50"
              cy="50"
              r={R}
              fill="none"
              stroke={`var(--c-${p.color}-fg)`}
              strokeWidth="14"
              strokeDasharray={`${len} ${C - len}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 50 50)"
            >
              <title>{`${p.label}: ${p.value}`}</title>
            </circle>
          );
          offset += len;
          return el;
        })}
        <text x="50" y="50" textAnchor="middle" dominantBaseline="central" className="chart-donut-total">{total}</text>
      </svg>
      <ul className="chart-legend">
        {points.map((p) => (
          <li key={p.key}>
            <span className="swatch" style={{ background: `var(--c-${p.color}-fg)` }} aria-hidden />
            {p.label} <b>{p.value}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Mooie stappen voor de as van het verloop. */
function axis(max: number): number[] {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((s) => max / s <= 4) ?? Math.ceil(max / 4);
  const top = Math.max(step, Math.ceil(max / step) * step);
  return Array.from({ length: top / step + 1 }, (_, i) => i * step);
}

const shortDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("nl-NL", { day: "numeric", month: "short" });

/** Het verloop per week als kolommen (dezelfde vormgeving als de focusgrafieken). */
function Trend({ points, name }: { points: { week: string; value: number; current: boolean }[]; name: string }) {
  const max = Math.max(0, ...points.map((p) => p.value));
  const ticks = axis(max || 4);
  const top = ticks[ticks.length - 1];
  const [tip, setTip] = useState<{ i: number; x: number } | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const every = points.length > 13 ? 4 : points.length > 8 ? 2 : 1;
  const long = (p: { week: string; current: boolean }) => (p.current ? t("grafiek.dezeWeek") : t("grafiek.weekVan", { datum: shortDate(p.week) }));
  const show = (i: number, el: HTMLElement) => {
    const box = plot.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (box) setTip({ i, x: Math.min(box.width - 60, Math.max(60, r.left - box.left + r.width / 2)) });
  };
  return (
    <div className="fc-columns chart-trend">
      <div className="fc-plot" ref={plot} onPointerLeave={() => setTip(null)}>
        <div className="fc-grid" aria-hidden>
          {ticks.map((v) => (
            <div key={v} className="fc-gridline" style={{ bottom: `${(v / top) * 100}%` }}>
              <span>{nl(v)}</span>
            </div>
          ))}
        </div>
        <div className="fc-bars" role="list" aria-label={name}>
          {points.map((p, i) => (
            <div
              key={p.week}
              role="listitem"
              tabIndex={0}
              className={"fc-col" + (tip?.i === i ? " hover" : "")}
              aria-label={`${long(p)}: ${nl(p.value)}`}
              onPointerEnter={(e) => show(i, e.currentTarget)}
              onFocus={(e) => show(i, e.currentTarget)}
              onBlur={() => setTip(null)}
            >
              {p.value > 0 && <span className="fc-bar" style={{ height: `${Math.max(1.5, (p.value / top) * 100)}%` }} />}
            </div>
          ))}
        </div>
        {tip && points[tip.i] && (
          <div className="fc-tip" role="presentation" style={{ left: tip.x, bottom: `calc(${Math.min(100, (points[tip.i].value / top) * 100)}% + 8px)` }}>
            <strong>{nl(points[tip.i].value)}</strong>
            <span>{long(points[tip.i])}</span>
          </div>
        )}
      </div>
      <div className="fc-labels" aria-hidden>
        {points.map((p, i) => (
          <span key={p.week} className={p.current ? "current" : undefined}>
            {(points.length - 1 - i) % every === 0 ? shortDate(p.week) : ""}
          </span>
        ))}
      </div>
      <details className="fc-table">
        <summary>{t("grafiek.alsTabel")}</summary>
        <table>
          <tbody>
            {points.map((p) => (
              <tr key={p.week}>
                <th scope="row">{long(p)}</th>
                <td>{nl(p.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

export function ChartBlockView({ props, update, editable }: { props: ChartProps; update: (p: Partial<ChartProps>) => void; editable: boolean }) {
  const ids = useMemo(() => [...new Set([props.databaseId, ...chartBoards(props.boards)])].filter(Boolean).slice(0, MAX_CHART_BOARDS), [props.databaseId, props.boards]);
  const idsKey = ids.join(",");
  const kind = kindOf(props.kind);
  const weeks = weeksOf(props.weeks);
  const [data, setData] = useState<(BlockSource | null)[]>([]);
  const [changes, setChanges] = useState<Record<string, Record<string, StatusChange[]>>>({});
  const [failed, setFailed] = useState<string[]>([]);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [setup, setSetup] = useState(!props.databaseId);

  // Labs (bord-venster): de borden pas ophalen als het blok bijna in beeld is, net als bij een bord en een kalender.
  const { ref: inBeeld, zichtbaar } = useBijnaInBeeld(useLab("bord-venster"));
  useEffect(() => {
    if (!idsKey) return setData([]);
    if (!zichtbaar) return;
    let stale = false;
    const list = idsKey.split(",");
    const load = async () => {
      const got = await Promise.all(list.map((id) => loadBlockDatabase(id).catch(() => null)));
      if (stale) return;
      setData(got);
      setFailed(list.filter((_, i) => !got[i]));
    };
    void load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [idsKey, zichtbaar]);

  // Het verloop heeft de statuswijzigingen uit het activiteitenlog nodig.
  useEffect(() => {
    if (kind !== "trend" || !idsKey || !zichtbaar) return;
    let stale = false;
    const since = new Date(`${trendWeeks(weeks, dayKey(new Date()))[0]}T00:00:00`);
    since.setDate(since.getDate() - 1);
    const list = idsKey.split(",");
    const load = () =>
      getStatusChangesAction(list, since.toISOString()).catch(() => ({})).then((got) => {
        if (!stale) setChanges(got);
      });
    void load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 5 * 60_000);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [kind, idsKey, weeks, zichtbaar]);

  useEffect(() => {
    if (setup && editable && !targets) getRelationTargets().then(setTargets, () => setTargets([]));
  }, [setup, editable, targets]);

  // Gedeelde filters uit de kopregel van de pagina (4.8 punt 4).
  const pageFilter = usePageFilter();
  useEffect(() => {
    for (const d of data) if (d) pageFilterStore.report({ id: d.id, title: d.title, people: d.people });
  }, [data]);

  const sources = useMemo<ChartSource[]>(
    () =>
      data
        .filter((d): d is BlockSource => Boolean(d))
        .map((d) => {
          const { rows, names: people } = d;
          return { id: d.id, title: d.title, schema: d.schema, rows: filterPageRows(rows, d.schema, d.id, pageFilter), people };
        }),
    [data, pageFilter],
  );

  const cfg = useMemo(() => ({ groupBy: kind === "number" ? "" : props.groupBy, metric: props.metric, onlyOpen: props.onlyOpen }), [kind, props.groupBy, props.metric, props.onlyOpen]);
  const result = useMemo(() => (sources.length && kind !== "trend" ? chartDataMulti(sources, cfg) : null), [sources, cfg, kind]);
  const trend = useMemo(
    () => (sources.length && kind === "trend" ? trendSeries(sources.map((s) => ({ schema: s.schema, rows: s.rows, changes: changes[s.id] ?? {} })), measureOf(props.measure), weeks, dayKey(new Date())) : null),
    [sources, kind, changes, props.measure, weeks],
  );
  const skipped = useMemo(() => (kind === "trend" ? [] : boardsWithout(sources, cfg)), [sources, cfg, kind]);

  const first = data[0] ?? null;
  const multi = sources.length > 1;
  const split = kind === "bar" && multi && props.split && props.groupBy !== BY_BOARD;
  const max = Math.max(1, ...(result?.points ?? []).map((p) => p.value));
  const what =
    kind === "trend"
      ? t(`grafiek.trend.${measureOf(props.measure)}`)
      : first
        ? `${metricLabel(first.schema, props.metric)}${props.onlyOpen ? ` · ${t("grafiek.open")}` : ""}`
        : "";
  const title = props.title || first?.title || t("grafiek.titel");

  return (
    <div ref={inBeeld} className="chart-block" contentEditable={false} onKeyDown={(e) => e.stopPropagation()}>
      <header className="chart-head">
        <ChartColumn aria-hidden />
        {first && !multi ? <Link href={`/p/${props.databaseId}`} className="chart-title">{title}</Link> : <span className="chart-title">{title}</span>}
        {first && (
          <span className="muted chart-metric">
            {multi ? `${t("grafiek.borden", { n: sources.length })} · ` : ""}
            {what}
            {pageFilterActive(pageFilter) ? ` · ${t("paginafilter.actief")}` : ""}
          </span>
        )}
        {editable && (
          <button type="button" className="icon-btn" aria-label={t("grafiek.instellen")} aria-expanded={setup} onClick={() => setSetup((s) => !s)}>
            <Settings2 aria-hidden />
          </button>
        )}
      </header>
      {setup && editable && <Settings props={props} update={update} targets={targets} data={data} />}
      {failed.length > 0 && <p className="db-error">{t("grafiek.kanNiet")}</p>}
      {!props.databaseId && !editable && <p className="muted">{t("grafiek.nietIngesteld")}</p>}
      {multi && !(kind !== "trend" && kind !== "number" && props.groupBy === BY_BOARD) && (
        <ul className="chart-board-legend">
          {sources.map((s, i) => (
            <li key={s.id}>
              {split && <span className="swatch" style={{ background: `var(--c-${boardColor(i)}-fg)` }} aria-hidden />}
              <Link href={`/p/${s.id}`}>{s.title || "Naamloos"}</Link>
            </li>
          ))}
        </ul>
      )}
      {result && kind === "number" && <p className="chart-number">{nl(result.total)}</p>}
      {result && kind !== "number" && !props.groupBy && <p className="muted">{t("grafiek.kiesPer")}</p>}
      {result && kind === "bar" && props.groupBy && (
        <ul className="chart-bars">
          {result.points.map((p) => (
            <li key={p.key}>
              <span className="chart-label" title={p.label}>{p.label}</span>
              <span className="chart-track">
                {split && p.parts ? (
                  <span className="chart-stack" style={{ width: `${(Math.max(p.value, 0) / max) * 100}%` }}>
                    {p.parts.map((v, i) =>
                      v > 0 ? (
                        <span key={i} className="chart-seg" style={{ flexGrow: v, background: `var(--c-${boardColor(i)}-fg)` }} title={`${sources[i]?.title ?? ""}: ${nl(v)}`} />
                      ) : null,
                    )}
                  </span>
                ) : (
                  <span className="chart-fill" style={{ width: `${(Math.max(p.value, 0) / max) * 100}%`, background: `var(--c-${p.color}-fg)` }} />
                )}
              </span>
              <span className="chart-value">{nl(p.value)}</span>
            </li>
          ))}
        </ul>
      )}
      {result && kind === "donut" && props.groupBy && <Donut points={result.points} total={result.total} />}
      {trend && (
        <>
          <Trend points={trend} name={what} />
          <p className="muted chart-note">{t("grafiek.uitLog")}</p>
        </>
      )}
      {skipped.length > 0 && <p className="muted chart-note">{t("grafiek.nietMee", { namen: skipped.join(", ") })}</p>}
    </div>
  );
}
