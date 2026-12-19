import "server-only";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { withSelfRelated } from "./live-merge";
import { computeRows } from "./db-compute";
import { dayKey } from "./db-model";
import {
  BY_BOARD,
  BY_STATUS_GROUP,
  MAX_CHART_BOARDS,
  boardsWithout,
  chartDataMulti,
  metricLabel,
  trendSeries,
  trendWeeks,
  type ChartKind,
  type ChartSource,
  type TrendMeasure,
} from "./chart-model";

/**
 * Een grafiek uitrekenen op de server, voor de API en de MCP (plan 4.8 punt 2): precies wat het grafiekblok toont,
 * over een of meer borden en met de rechten van wie het vraagt.
 */

export interface BoardChartInput {
  boardIds: string[];
  kind: ChartKind;
  groupBy?: string;
  metric?: string;
  onlyOpen?: boolean;
  measure?: TrendMeasure;
  weeks?: number;
}

/** Dezelfde bronnen als in de blokken, in de gevraagde volgorde. Alleen het
 * teamoverzicht slaat ontoegankelijke borden over. De API en MCP weigeren dan de aanvraag. */
export async function chartSources(user: CurrentUser, ids: string[], opts: { skipInaccessible?: boolean } = {}) {
  const { getBlockDatabases } = await import("./databases");
  const data = await getBlockDatabases(user, ids, "computed");
  const byId = new Map(data.map(d => [d.id, d]));
  const missing = !opts.skipInaccessible && ids.find(id => !byId.has(id.toLowerCase()));
  if (missing) {
    // De gewone rechtencheck geeft ook de specifieke toelichting bij een geblokkeerde API.
    await getPageAccess(user, missing);
    throw new AccessError();
  }
  return ids.flatMap(id => {
    const source = byId.get(id.toLowerCase());
    if (!source) return [];
    const d = withSelfRelated(source);
    const people = Object.fromEntries(d.people.map(p => [p.id, p.name]));
    const { rows } = computeRows(d.rows, d.schema, { people, related: d.related });
    return [{ id: d.id, title: d.title, schema: d.schema, rows, people }];
  });
}

export async function chartSource(user: CurrentUser, id: string): Promise<ChartSource> {
  return (await chartSources(user, [id]))[0]!;
}

export async function boardChart(user: CurrentUser, input: BoardChartInput) {
  const ids = [...new Set(input.boardIds)].slice(0, MAX_CHART_BOARDS);
  const sources = await chartSources(user, ids);
  const boards = sources.map((s) => ({ id: s.id, title: s.title }));
  if (input.kind === "trend") {
    const weeks = input.weeks ?? 12;
    const today = dayKey(new Date());
    const since = new Date(`${trendWeeks(weeks, today)[0]}T00:00:00`);
    since.setDate(since.getDate() - 1);
    const { statusChangesForBoards } = await import("./activity");
    const changes = await statusChangesForBoards(user, ids, since.toISOString());
    const measure = input.measure ?? "open";
    return { boards, kind: "trend" as const, measure, weeks: trendSeries(sources.map(s => ({ schema: s.schema, rows: s.rows, changes: changes[s.id] ?? {} })), measure, weeks, today) };
  }
  const cfg = { groupBy: input.kind === "number" ? "" : (input.groupBy ?? BY_STATUS_GROUP), metric: input.metric ?? "count", onlyOpen: input.onlyOpen ?? false };
  const { points, total } = chartDataMulti(sources, cfg);
  return {
    boards,
    kind: input.kind,
    metric: sources[0] ? metricLabel(sources[0].schema, cfg.metric) : "Aantal",
    groupBy: cfg.groupBy === BY_BOARD ? "per bord" : cfg.groupBy === BY_STATUS_GROUP ? "per statusgroep" : cfg.groupBy,
    total,
    points: points.map((p) => ({ label: p.label, value: p.value, ...(p.parts ? { perBoard: Object.fromEntries(boards.map((b, i) => [b.title, p.parts![i]])) } : {}) })),
    skipped: boardsWithout(sources, cfg),
  };
}
