"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChartColumn, Settings2 } from "lucide-react";
import { getDatabaseData, getRelationTargets } from "@/app/actions";
import { CHART_KINDS, CHART_KIND_LABELS, chartData, chartFields, metricLabel, type ChartKind } from "@/lib/chart-model";
import { computeRows } from "@/lib/db-compute";
import type { DatabaseData } from "@/lib/databases";
import type { ChartProps } from "./schema";
import { t } from "@/lib/teksten";
import { filterPageRows, pageFilterActive } from "@/lib/page-filter";
import { pageFilterStore, usePageFilter } from "./page-filter-store";

/**
 * Grafiekblok voor dashboards. Haalt de database op met jouw rechten (wat je niet mag zien, telt niet mee) en ververst
 * elke minuut. Instellen kan wie de pagina mag bewerken.
 */

type Targets = { id: string; title: string; spaceName: string }[];

function Settings({ props, update, targets, data }: { props: ChartProps; update: (p: Partial<ChartProps>) => void; targets: Targets | null; data: DatabaseData | null }) {
  const fields = data ? chartFields(data.schema) : { groupable: [], numeric: [] };
  return (
    <div className="chart-settings" onKeyDown={(e) => e.stopPropagation()}>
      <label>
        Database
        <select value={props.databaseId} onChange={(e) => update({ databaseId: e.target.value, groupBy: "", metric: "count" })}>
          <option value="">Kies een database…</option>
          {(targets ?? []).map((x) => (
            <option key={x.id} value={x.id}>{x.title} · {x.spaceName}</option>
          ))}
        </select>
      </label>
      {data && (
        <>
          <label>
            Soort
            <select value={props.kind} onChange={(e) => update({ kind: e.target.value })}>
              {CHART_KINDS.map((k) => <option key={k} value={k}>{CHART_KIND_LABELS[k]}</option>)}
            </select>
          </label>
          {props.kind !== "number" && (
            <label>
              Per
              <select value={props.groupBy} onChange={(e) => update({ groupBy: e.target.value })}>
                <option value="">Kies een veld…</option>
                {fields.groupable.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          <label>
            Waarde
            <select value={props.metric} onChange={(e) => update({ metric: e.target.value })}>
              <option value="count">Aantal rijen</option>
              {fields.numeric.flatMap((p) => [
                <option key={`sum:${p.id}`} value={`sum:${p.id}`}>Som van {p.name}</option>,
                <option key={`avg:${p.id}`} value={`avg:${p.id}`}>Gemiddelde van {p.name}</option>,
              ])}
            </select>
          </label>
          <label>
            Titel
            <input defaultValue={props.title} placeholder={data.title} maxLength={100} onBlur={(e) => e.target.value !== props.title && update({ title: e.target.value })} />
          </label>
          <label className="row-check">
            <input type="checkbox" checked={props.onlyOpen} onChange={(e) => update({ onlyOpen: e.target.checked })} /> Alleen wat nog niet klaar is
          </label>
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
      <svg viewBox="0 0 100 100" role="img" aria-label="Taartdiagram">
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

export function ChartBlockView({ props, update, editable }: { props: ChartProps; update: (p: Partial<ChartProps>) => void; editable: boolean }) {
  const [data, setData] = useState<DatabaseData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [setup, setSetup] = useState(!props.databaseId);

  useEffect(() => {
    if (!props.databaseId) return setData(null);
    let stale = false;
    const load = () =>
      getDatabaseData(props.databaseId).then(
        (d) => !stale && (setData(d), setError(null)),
        () => !stale && setError("Deze database kun je niet (meer) openen."),
      );
    void load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [props.databaseId]);

  useEffect(() => {
    if (setup && editable && !targets) getRelationTargets().then(setTargets, () => setTargets([]));
  }, [setup, editable, targets]);

  // Gedeelde filters uit de kopregel van de pagina (4.8 punt 4).
  const pageFilter = usePageFilter();
  useEffect(() => {
    if (data) pageFilterStore.report({ id: data.id, title: data.title, people: data.people });
  }, [data]);

  const result = useMemo(() => {
    if (!data) return null;
    const people = Object.fromEntries(data.people.map((p) => [p.id, p.name]));
    const { rows } = computeRows(data.rows, data.schema, { people, related: data.related ?? {} });
    return chartData(filterPageRows(rows, data.schema, data.id, pageFilter), data.schema, { groupBy: props.kind === "number" ? "" : props.groupBy, metric: props.metric, onlyOpen: props.onlyOpen }, people);
  }, [data, props.groupBy, props.metric, props.onlyOpen, props.kind, pageFilter]);

  const kind = (CHART_KINDS as readonly string[]).includes(props.kind) ? (props.kind as ChartKind) : "bar";
  const max = Math.max(1, ...(result?.points ?? []).map((p) => p.value));

  return (
    <div className="chart-block" contentEditable={false} onKeyDown={(e) => e.stopPropagation()}>
      <header className="chart-head">
        <ChartColumn aria-hidden />
        {data ? <Link href={`/p/${props.databaseId}`} className="chart-title">{props.title || data.title || "Grafiek"}</Link> : <span className="chart-title">{props.title || "Grafiek"}</span>}
        {data && <span className="muted chart-metric">{metricLabel(data.schema, props.metric)}{props.onlyOpen ? " · open" : ""}{pageFilterActive(pageFilter) ? ` · ${t("paginafilter.actief")}` : ""}</span>}
        {editable && (
          <button type="button" className="icon-btn" aria-label="Grafiek instellen" aria-expanded={setup} onClick={() => setSetup((s) => !s)}>
            <Settings2 aria-hidden />
          </button>
        )}
      </header>
      {setup && editable && <Settings props={props} update={update} targets={targets} data={data} />}
      {error && <p className="db-error">{error}</p>}
      {!props.databaseId && !editable && <p className="muted">Deze grafiek is nog niet ingesteld.</p>}
      {result && kind === "number" && (
        <p className="chart-number">{result.total.toLocaleString("nl-NL")}</p>
      )}
      {result && kind !== "number" && !props.groupBy && <p className="muted">Kies bij instellen per welk veld je wilt tellen.</p>}
      {result && kind === "bar" && props.groupBy && (
        <ul className="chart-bars">
          {result.points.map((p) => (
            <li key={p.key}>
              <span className="chart-label" title={p.label}>{p.label}</span>
              <span className="chart-track">
                <span className="chart-fill" style={{ width: `${(Math.max(p.value, 0) / max) * 100}%`, background: `var(--c-${p.color}-fg)` }} />
              </span>
              <span className="chart-value">{p.value.toLocaleString("nl-NL")}</span>
            </li>
          ))}
        </ul>
      )}
      {result && kind === "donut" && props.groupBy && <Donut points={result.points} total={result.total} />}
    </div>
  );
}
