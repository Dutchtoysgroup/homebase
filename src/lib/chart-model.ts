import { groupRows, isFinishedGroup, statusGroupOf, type Color, type DbSchema, type Row } from "./db-model";

/**
 * Grafieken voor dashboards (zoals de dashboardwidgets van Monday en de grafieken van Notion): rijen van een database
 * tellen of optellen per keuze, status, persoon of vinkje. Puur, zodat het te testen is.
 */

export const CHART_KINDS = ["bar", "donut", "number"] as const;
export type ChartKind = (typeof CHART_KINDS)[number];
export const CHART_KIND_LABELS: Record<ChartKind, string> = { bar: "Staafdiagram", donut: "Taartdiagram", number: "Getal" };

export interface ChartConfig {
  /** Veld om op te groeperen (leeg bij een getal). */
  groupBy: string;
  /** "count", of "sum:<veld-id>" / "avg:<veld-id>" voor een getalveld. */
  metric: string;
  /** Alleen rijen die niet klaar zijn (status niet in de groep Klaar). */
  onlyOpen: boolean;
}

export interface ChartPoint {
  key: string;
  label: string;
  color: Color;
  value: number;
}

export function metricLabel(schema: DbSchema, metric: string): string {
  if (metric === "count") return "Aantal";
  const [fn, id] = metric.split(":");
  const p = schema.properties.find((x) => x.id === id);
  return `${fn === "avg" ? "Gemiddelde" : "Som"} van ${p?.name ?? "?"}`;
}

function measure(rows: Row[], metric: string): number {
  if (metric === "count") return rows.length;
  const [fn, id] = metric.split(":");
  const nums = rows.map((r) => r.props[id]).filter((v): v is number => typeof v === "number");
  if (!nums.length) return 0;
  const sum = nums.reduce((a, b) => a + b, 0);
  return fn === "avg" ? Math.round((sum / nums.length) * 100) / 100 : sum;
}

export function chartData(rows: Row[], schema: DbSchema, cfg: ChartConfig, people: Record<string, string> = {}): { points: ChartPoint[]; total: number } {
  const status = schema.properties.find((p) => p.type === "status");
  const base = cfg.onlyOpen && status ? rows.filter((r) => !isFinishedGroup(statusGroupOf(status, r.props[status.id] ?? null))) : rows;
  const prop = schema.properties.find((p) => p.id === cfg.groupBy);
  if (!prop) return { points: [], total: measure(base, cfg.metric) };
  const points = groupRows(base, prop, people)
    .map((g) => ({ key: g.key, label: g.label, color: g.color as Color, value: measure(g.rows, cfg.metric) }))
    .filter((p) => p.value !== 0 || p.key !== "");
  return { points, total: measure(base, cfg.metric) };
}

/** Velden waarop je kunt groeperen en getalvelden om op te tellen. */
export function chartFields(schema: DbSchema) {
  return {
    groupable: schema.properties.filter((p) => ["select", "status", "multiSelect", "person", "checkbox"].includes(p.type)),
    numeric: schema.properties.filter((p) => p.type === "number"),
  };
}
