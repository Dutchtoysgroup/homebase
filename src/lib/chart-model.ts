import { addDays, dayKey, firstOfType, groupRows, isSubitemRow, schemaForLevel, statusGroupOf, weekStart, STATUS_GROUP_LABELS, type Color, type DbSchema, type Property, type Row, type StatusGroup } from "./db-model";
import { isOpenAtLevel } from "./db-compute";

/**
 * Grafieken voor dashboards (zoals de dashboardwidgets van Monday en de grafieken van Notion): rijen van een of meer
 * borden tellen of optellen per keuze, status, persoon, vinkje, statusgroep of bord (plan 4.8 punt 2), en het verloop
 * per week uit het activiteitenlog. Puur, zodat het te testen is.
 */

export const CHART_KINDS = ["bar", "donut", "number", "trend"] as const;
export type ChartKind = (typeof CHART_KINDS)[number];
export const CHART_KIND_LABELS: Record<ChartKind, string> = { bar: "Staafdiagram", donut: "Taartdiagram", number: "Getal", trend: "Verloop per week" };

/** Bijzondere keuzes voor "Per": per bord, of per statusgroep (Te doen, Bezig, Klaar), die op elk bord hetzelfde is. */
export const BY_BOARD = "@board";
export const BY_STATUS_GROUP = "@statusGroup";

/** Wat het verloop telt: open items aan het eind van elke week, nieuwe items, of items die klaar kwamen. */
export const TREND_MEASURES = ["open", "created", "done"] as const;
export type TrendMeasure = (typeof TREND_MEASURES)[number];
export const TREND_WEEKS = [8, 12, 26] as const;

/** Grafiek over meer borden: hoogstens zoveel borden per grafiek. */
export const MAX_CHART_BOARDS = 10;

export interface ChartConfig {
  /** Veld om op te groeperen (leeg bij een getal), of BY_BOARD / BY_STATUS_GROUP. */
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
  /** Per bord (bij meer borden): de waarde van elk bord, in de volgorde van de borden. */
  parts?: number[];
}

/** Eén bord als bron van een grafiek. De velden van het eerste bord zijn leidend; de andere borden volgen op naam. */
export interface ChartSource {
  id: string;
  title: string;
  schema: DbSchema;
  rows: Row[];
  people?: Record<string, string>;
}

/** Kleuren voor borden (per bord, of de stukjes van een staaf). */
export const BOARD_COLORS: Color[] = ["blue", "orange", "green", "purple", "pink", "yellow", "red", "brown", "gray"];
export const boardColor = (i: number): Color => BOARD_COLORS[i % BOARD_COLORS.length];

const STATUS_COLORS: Record<StatusGroup, Color> = { todo: "gray", doing: "orange", done: "green", closed: "brown" };

const norm = (s: string) => s.trim().toLowerCase();
const family = (t: string) => (t === "status" || t === "select" ? "choice" : t);

/**
 * Hetzelfde veld op een ander bord: dezelfde id, anders dezelfde naam met een passend type (keuze en status tellen als
 * hetzelfde). Zo telt "Status" of "Eigenaar" over borden heen, ook als ze los van elkaar gemaakt zijn.
 */
export function matchProperty(base: Property | undefined, schema: DbSchema): Property | undefined {
  if (!base) return undefined;
  const same = schema.properties.find((p) => p.id === base.id && family(p.type) === family(base.type));
  if (same) return same;
  return schema.properties.find((p) => norm(p.name) === norm(base.name) && family(p.type) === family(base.type) && (p.level ?? "") === (base.level ?? ""));
}

export function metricLabel(schema: DbSchema, metric: string): string {
  if (metric === "count") return "Aantal";
  const [fn, id] = metric.split(":");
  const p = schema.properties.find((x) => x.id === id);
  return `${fn === "avg" ? "Gemiddelde" : "Som"} van ${p?.name ?? "?"}`;
}

/** Som en aantal, zodat een gemiddelde over borden heen klopt. */
interface Tally {
  sum: number;
  n: number;
}
const EMPTY: Tally = { sum: 0, n: 0 };
const add = (a: Tally, b: Tally): Tally => ({ sum: a.sum + b.sum, n: a.n + b.n });

function tally(rows: Row[], metric: string, prop: Property | undefined): Tally {
  if (metric === "count") return { sum: rows.length, n: rows.length };
  if (!prop) return EMPTY;
  let sum = 0, n = 0;
  for (const row of rows) {
    const v = row.props[prop.id];
    if (typeof v === "number") {
      sum += v;
      n++;
    }
  }
  return { sum, n };
}

function valueOf(t: Tally, metric: string): number {
  if (metric.startsWith("avg:")) return t.n ? Math.round((t.sum / t.n) * 100) / 100 : 0;
  return Math.round(t.sum * 100) / 100;
}

/**
 * De rijen die een grafiek telt. Gaat het veld over subitems, dan de subitems; anders de items. Zo tellen subitems
 * niet als "Leeg" mee bij een kolom van de items.
 */
function rowsFor(src: ChartSource, groupProp: Property | undefined, onlyOpen: boolean): Row[] {
  const sub = groupProp?.level === "subitem";
  const hasLevels = src.schema.properties.some((p) => p.type === "relation" && p.subitems);
  if (!hasLevels && !onlyOpen) return src.rows;
  const scoped = onlyOpen ? schemaForLevel(src.schema, hasLevels && sub) : null;
  return src.rows.filter((r) =>
    (!hasLevels || isSubitemRow(src.schema, r.props) === sub) && (!scoped || isOpenAtLevel(scoped, r.props)),
  );
}

/** Grafiek over een of meer borden. Bij één bord precies zoals voorheen. */
export function chartDataMulti(sources: ChartSource[], cfg: ChartConfig): { points: ChartPoint[]; total: number } {
  if (!sources.length) return { points: [], total: 0 };
  const base = sources[0].schema;
  const multi = sources.length > 1;
  const [, metricId] = cfg.metric.split(":");
  const baseMetric = cfg.metric === "count" ? undefined : base.properties.find((p) => p.id === metricId);
  const baseGroup = cfg.groupBy && !cfg.groupBy.startsWith("@") ? base.properties.find((p) => p.id === cfg.groupBy) : undefined;

  type Acc = { key: string; label: string; color: Color; tallies: Tally[]; order: number };
  const acc = new Map<string, Acc>();
  let total = EMPTY;
  const put = (key: string, label: string, color: Color, i: number, t: Tally, order: number) => {
    const cur = acc.get(key) ?? { key, label, color, tallies: sources.map(() => EMPTY), order };
    cur.tallies[i] = add(cur.tallies[i], t);
    acc.set(key, cur);
  };

  sources.forEach((src, i) => {
    const groupProp = baseGroup ? matchProperty(baseGroup, src.schema) : undefined;
    const metricProp = baseMetric ? matchProperty(baseMetric, src.schema) : undefined;
    // Een bord zonder het gekozen veld telt niet mee (anders zou alles daar "Leeg" zijn).
    if (baseGroup && !groupProp) return;
    if (baseMetric && !metricProp) return;
    const rows = rowsFor(src, groupProp, cfg.onlyOpen);
    const boardTotal = tally(rows, cfg.metric, metricProp);
    total = add(total, boardTotal);
    if (cfg.groupBy === BY_BOARD) {
      put(src.id || String(i), src.title || "Naamloos", boardColor(i), i, boardTotal, i);
    } else if (cfg.groupBy === BY_STATUS_GROUP) {
      // Deze groepering heeft geen subitemkolom, dus rowsFor levert alleen hoofditems.
      const status = firstOfType(schemaForLevel(src.schema, false), "status");
      const groups = new Map<StatusGroup | null, Row[]>();
      for (const row of rows) {
        const group = status ? statusGroupOf(status, row.props[status.id] ?? null) : null;
        const list = groups.get(group);
        if (list) list.push(row);
        else groups.set(group, [row]);
      }
      const order = ["todo", "doing", "done", "closed"];
      for (const g of [...order, null] as (StatusGroup | null)[]) {
        const part = groups.get(g);
        if (!part) continue;
        put(g ?? "", g ? STATUS_GROUP_LABELS[g] : "Geen status", g ? STATUS_COLORS[g] : "gray", i, tally(part, cfg.metric, metricProp), g ? order.indexOf(g) : 99);
      }
    } else if (groupProp) {
      groupRows(rows, groupProp, src.people ?? {}).forEach((g, n) => {
        // Over borden heen horen keuzes bij elkaar op naam (twee borden hebben elk hun eigen "Klaar"); personen op id.
        const key = g.key === "" ? "" : groupProp.type === "person" ? `p:${g.key}` : multi ? `l:${norm(g.label)}` : g.key;
        put(key, g.label, g.color as Color, i, tally(g.rows, cfg.metric, metricProp), n);
      });
    }
  });

  const points = [...acc.values()]
    .map((a) => {
      const sum = a.tallies.reduce(add, EMPTY);
      return { key: a.key, label: a.label, color: a.color, value: valueOf(sum, cfg.metric), ...(multi ? { parts: a.tallies.map((t) => valueOf(t, cfg.metric)) } : {}), order: a.order };
    })
    // Een lege groep "Leeg" laat je weg; een echte keuze met 0 blijft staan (zoals voorheen).
    .filter((p) => p.value !== 0 || p.key !== "")
    .sort((a, b) => (cfg.groupBy === BY_STATUS_GROUP || !multi ? a.order - b.order : 0))
    .map(({ order: _order, ...p }) => p);
  return { points, total: valueOf(total, cfg.metric) };
}

/** Grafiek van één database (zoals het blok altijd deed). */
export function chartData(rows: Row[], schema: DbSchema, cfg: ChartConfig, people: Record<string, string> = {}): { points: ChartPoint[]; total: number } {
  return chartDataMulti([{ id: "", title: "", schema, rows, people }], cfg);
}

/** Velden waarop je kunt groeperen en getalvelden om op te tellen. */
export function chartFields(schema: DbSchema) {
  return {
    groupable: schema.properties.filter((p) => ["select", "status", "multiSelect", "person", "checkbox"].includes(p.type)),
    numeric: schema.properties.filter((p) => p.type === "number"),
  };
}

/** Op welke andere borden ontbreekt het gekozen veld? (Die tellen dan niet mee; het blok zegt dat erbij.) */
export function boardsWithout(sources: ChartSource[], cfg: ChartConfig): string[] {
  if (sources.length < 2) return [];
  const base = sources[0].schema;
  const ids = [cfg.groupBy, cfg.metric.split(":")[1]].filter((x): x is string => Boolean(x) && !x.startsWith("@"));
  const props = ids.map((id) => base.properties.find((p) => p.id === id)).filter((p): p is Property => Boolean(p));
  return sources.slice(1).filter((s) => props.some((p) => !matchProperty(p, s.schema))).map((s) => s.title || "Naamloos");
}

// ---------------------------------------------------------------------------------------------------------------
// Verloop over tijd (uit het activiteitenlog)
// ---------------------------------------------------------------------------------------------------------------

/** Een wijziging van de status van een item: was het daarvoor en daarna klaar? */
export interface StatusChange {
  at: string;
  before: boolean;
  after: boolean;
}

export interface TrendSource {
  schema: DbSchema;
  rows: Row[];
  /** Per item: de statuswijzigingen (oud naar nieuw) sinds het begin van de periode. */
  changes: Record<string, StatusChange[]>;
}

export interface TrendPoint {
  /** Maandag van de week (JJJJ-MM-DD). */
  week: string;
  value: number;
  current: boolean;
}

/** De maandagen van de laatste `weeks` weken, tot en met deze week. */
export function trendWeeks(weeks: number, today: string): string[] {
  const last = weekStart(today);
  return Array.from({ length: weeks }, (_, i) => addDays(last, (i - weeks + 1) * 7));
}

const localDay = (iso: string) => dayKey(new Date(iso));

/**
 * Het verloop per week over een of meer borden: open items aan het eind van elke week (deze week: nu), nieuwe items
 * per week, of items die in die week klaar kwamen. Alleen items, geen subitems.
 */
export function trendSeries(sources: TrendSource[], measure: TrendMeasure, weeks: number, today: string): TrendPoint[] {
  const mondays = trendWeeks(weeks, today);
  const ends = mondays.map((m, i) => i === mondays.length - 1 ? today : addDays(m, 6));
  const values = mondays.map(() => 0);
  for (const src of sources) {
    const main = schemaForLevel(src.schema, false);
    for (const row of src.rows) {
      if (isSubitemRow(src.schema, row.props)) continue;
      const changes = src.changes[row.id];
      if (measure === "created") {
        const created = localDay(row.createdAt);
        const i = mondays.findIndex((m, n) => created >= m && (n === mondays.length - 1 || created < mondays[n + 1]));
        if (i >= 0 && created <= today) values[i]++;
      } else if (measure === "done") {
        const counted = new Set<number>();
        for (const c of changes ?? []) {
          if (c.before || !c.after) continue;
          const d = localDay(c.at);
          const i = mondays.findIndex((m, n) => d >= m && (n === mondays.length - 1 || d < mondays[n + 1]));
          if (i >= 0 && !counted.has(i)) {
            counted.add(i);
            values[i]++;
          }
        }
      } else {
        const created = localDay(row.createdAt);
        // De wijzigingen staan op tijd. Loop ze één keer langs en neem de
        // laatste stand mee naar de volgende week, ook als het item heropent.
        let done = changes?.[0]?.before ?? !isOpenAtLevel(main, row.props);
        let next = 0;
        let day = changes?.length ? localDay(changes[0].at) : null;
        for (let i = 0; i < ends.length; i++) {
          while (day !== null && day <= ends[i]) {
            done = changes[next++].after;
            day = next < changes.length ? localDay(changes[next].at) : null;
          }
          if (created <= ends[i] && !done) values[i]++;
        }
      }
    }
  }
  return mondays.map((week, i) => ({ week, value: values[i], current: i === mondays.length - 1 }));
}
