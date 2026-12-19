/**
 * Planning voor de waterval (fase 2b): werkdagen en sluitingsdagen, wachttijd na een afhankelijkheid, mijlpalen,
 * doorschuiven van wat ergens op wacht, het kritieke pad en de afwijking van de basislijn.
 *
 * Alles in lokale kalenderdagen ("JJJJ-MM-DD"). Een afhankelijkheid is altijd "einde → begin": een item kan pas
 * beginnen na het eind van wat het op wacht, plus de wachttijd. Met werkdagen tellen weekenden en sluitingsdagen niet
 * mee, ook niet in de duur van een item. Pure functies, zonder database of React.
 */
import { addDays, dependencyProperty, diffDays, type DateValue, type DbSchema, type Property, type Row } from "./db-model";

export interface WorkCalendar {
  /** Alleen werkdagen tellen (maandag tot en met vrijdag, zonder sluitingsdagen). */
  workdays: boolean;
  /** Sluitingsdagen ("JJJJ-MM-DD"), voor heel Homebase. */
  closures: ReadonlySet<string>;
}

export const CALENDAR_DAYS: WorkCalendar = { workdays: false, closures: new Set() };

export function isWorkday(day: string, cal: WorkCalendar): boolean {
  if (!cal.workdays) return true;
  const [y, m, d] = day.split("-").map(Number);
  const wd = new Date(y, m - 1, d).getDay();
  return wd !== 0 && wd !== 6 && !cal.closures.has(day);
}

/** De dag zelf als het een werkdag is, anders de eerstvolgende (of met `dir = -1` de vorige) werkdag. */
export function toWorkday(day: string, cal: WorkCalendar, dir: 1 | -1 = 1): string {
  let d = day;
  for (let i = 0; i < 400 && !isWorkday(d, cal); i++) d = addDays(d, dir);
  return d;
}

/**
 * `n` (werk)dagen verder of terug. Vanaf een dag die geen werkdag is, telt de eerstvolgende werkdag als stap 1
 * (vrijdag + 1 = maandag, zaterdag + 1 = maandag). `n = 0` geeft de dag zelf, of de eerstvolgende werkdag.
 */
export function addWork(day: string, n: number, cal: WorkCalendar): string {
  if (!cal.workdays) return addDays(day, n);
  if (n === 0) return toWorkday(day, cal);
  const dir = n > 0 ? 1 : -1;
  let d = day;
  let left = Math.abs(n);
  for (let i = 0; left > 0 && i < 5000; i++) {
    d = addDays(d, dir);
    if (isWorkday(d, cal)) left--;
  }
  return d;
}

/** Aantal (werk)dagen van `a` tot en met `b`; 0 als er geen werkdag in zit. */
export function spanLength(a: string, b: string, cal: WorkCalendar): number {
  if (b < a) return 0;
  if (!cal.workdays) return diffDays(a, b) + 1;
  let n = 0;
  for (let d = a, i = 0; d <= b && i < 5000; d = addDays(d, 1), i++) if (isWorkday(d, cal)) n++;
  return n;
}

/** Verschil in (werk)dagen van `a` naar `b` (positief als b later is). */
export function workDiff(a: string, b: string, cal: WorkCalendar): number {
  if (!cal.workdays) return diffDays(a, b);
  if (a === b) return 0;
  return b > a ? spanLength(addDays(a, 1), b, cal) : -spanLength(addDays(b, 1), a, cal);
}

// ---------------------------------------------------------------------------------------------
// Items met hun planning
// ---------------------------------------------------------------------------------------------

export interface PlanItem {
  id: string;
  title: string;
  start: string;
  end: string;
  /** Waar dit item op wacht (alleen items met een datum). */
  deps: string[];
  /** Wachttijd in (werk)dagen na het eind van wat dit item op wacht; negatief = overlap. */
  lag: number;
  milestone: boolean;
}

export interface ScheduleSetup {
  dateProp: Property;
  depProp: Property | null;
  lagProp: Property | null;
  milestoneProp: Property | null;
  workdays: boolean;
}

/** De planningsvelden van een bord of database. `dateProp` is het datumveld van de tijdlijn (of het eerste). */
export function scheduleSetup(schema: DbSchema, databaseId: string, dateProperty?: string | null): ScheduleSetup | null {
  const dateProp =
    schema.properties.find((p) => p.id === dateProperty && p.type === "date") ??
    schema.properties.find((p) => p.type === "date" && p.level !== "subitem") ??
    null;
  if (!dateProp) return null;
  const s = schema.schedule ?? {};
  return {
    dateProp,
    depProp: dependencyProperty(schema, databaseId),
    lagProp: schema.properties.find((p) => p.id === s.lagProperty && p.type === "number") ?? null,
    milestoneProp: schema.properties.find((p) => p.id === s.milestoneProperty && p.type === "checkbox") ?? null,
    workdays: Boolean(s.workdays),
  };
}

export function calendarFor(setup: Pick<ScheduleSetup, "workdays"> | null, closures: Iterable<string> = []): WorkCalendar {
  return { workdays: Boolean(setup?.workdays), closures: new Set(closures) };
}

const dateValue = (v: unknown): DateValue | null => (v && typeof v === "object" && "start" in (v as object) ? (v as DateValue) : null);

/** De rijen als planningsitems: alleen rijen met een datum; afhankelijkheden naar rijen zonder datum vallen weg. */
export function planItems(rows: Row[], setup: ScheduleSetup): PlanItem[] {
  const items: PlanItem[] = [];
  for (const r of rows) {
    const v = dateValue(r.props[setup.dateProp.id]);
    if (!v?.start) continue;
    const start = v.start.slice(0, 10);
    const end = (v.end ?? v.start).slice(0, 10);
    const deps = setup.depProp ? r.props[setup.depProp.id] : null;
    const lag = setup.lagProp ? Number(r.props[setup.lagProp.id]) : 0;
    items.push({
      id: r.id,
      title: r.title,
      start,
      end: end < start ? start : end,
      deps: Array.isArray(deps) ? (deps as string[]).filter((d) => d !== r.id) : [],
      lag: Number.isFinite(lag) ? Math.round(lag) : 0,
      milestone: Boolean(setup.milestoneProp && r.props[setup.milestoneProp.id] === true),
    });
  }
  const known = new Set(items.map((i) => i.id));
  for (const i of items) i.deps = i.deps.filter((d) => known.has(d));
  return items;
}

/** Vroegste begin na het eind van `pred`, met de wachttijd van het item dat wacht. */
export function earliestStart(predEnd: string, lag: number, cal: WorkCalendar): string {
  return addWork(predEnd, 1 + lag, cal);
}

/** Items die te vroeg beginnen: vóór het eind (plus wachttijd) van iets waarop ze wachten. */
export function scheduleConflicts(items: PlanItem[], cal: WorkCalendar): Set<string> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const bad = new Set<string>();
  for (const i of items) {
    for (const d of i.deps) {
      const p = byId.get(d);
      if (p && i.start < earliestStart(p.end, i.lag, cal)) bad.add(i.id);
    }
  }
  return bad;
}

/** Een item verplaatsen naar een nieuw begin, met dezelfde duur (in werkdagen als de kalender dat zegt). */
export function moveTo(item: Pick<PlanItem, "start" | "end">, newStart: string, cal: WorkCalendar): { start: string; end: string } {
  if (!cal.workdays) return { start: newStart, end: addDays(newStart, diffDays(item.start, item.end)) };
  const len = spanLength(item.start, item.end, cal);
  const start = toWorkday(newStart, cal);
  // Een item dat alleen in het weekend valt (duur 0): kalenderdagen houden.
  if (len === 0) return { start: newStart, end: addDays(newStart, diffDays(item.start, item.end)) };
  return { start, end: addWork(start, len - 1, cal) };
}

function successors(items: PlanItem[]) {
  const waiters = new Map<string, PlanItem[]>();
  for (const item of items) {
    for (const id of item.deps) {
      const group = waiters.get(id);
      if (group) group.push(item);
      else waiters.set(id, [item]);
    }
  }
  return waiters;
}

/**
 * Wat er meeschuift als item `changedId` de nieuwe data krijgt: alles wat erop wacht (ook verder in de keten) en
 * anders te vroeg zou beginnen, schuift naar zijn vroegste begin, met dezelfde duur. Wat al later begint, blijft
 * staan; naar voren trekken doet het nooit. Rondjes worden niet eindeloos gevolgd.
 */
export function cascade(items: PlanItem[], cal: WorkCalendar, changedId: string, next: { start: string; end: string }): Map<string, { start: string; end: string }> {
  const cur = new Map(items.map((i) => [i.id, { start: i.start, end: i.end }]));
  cur.set(changedId, next);
  const waiters = successors(items);
  const out = new Map<string, { start: string; end: string }>();
  const queue = [changedId];
  for (let i = 0; i < queue.length && i < 10_000; i++) {
    const id = queue[i]!;
    const v = cur.get(id)!;
    for (const w of waiters.get(id) ?? []) {
      if (w.id === changedId) continue;
      const wv = cur.get(w.id)!;
      const min = earliestStart(v.end, w.lag, cal);
      if (wv.start >= min) continue;
      const moved = moveTo(wv, min, cal);
      cur.set(w.id, moved);
      out.set(w.id, moved);
      queue.push(w.id);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Kritieke pad
// ---------------------------------------------------------------------------------------------

export interface CriticalPath {
  /** Speling per item in (werk)dagen: zoveel kan het uitlopen voordat het einde van het project opschuift. */
  slack: Map<string, number>;
  critical: Set<string>;
  /** Afhankelijkheden op het kritieke pad, als "voorganger>opvolger". */
  edges: Set<string>;
  /** Eind van het project (het laatste eind). */
  end: string | null;
}

/**
 * Het kritieke pad bij de huidige planning. Van achter naar voren: het laatste moment waarop een item klaar moet zijn
 * zonder het einde van het project op te schuiven, is het vroegste "laatste begin" van wat erop wacht, min de
 * wachttijd. Speling = dat moment min het eigen eind. Speling 0 of minder = kritiek.
 */
export function criticalPath(items: PlanItem[], cal: WorkCalendar): CriticalPath {
  const empty: CriticalPath = { slack: new Map(), critical: new Set(), edges: new Set(), end: null };
  if (!items.length) return empty;
  const end = items.reduce((m, i) => (i.end > m ? i.end : m), items[0].end);
  const byId = new Map(items.map((i) => [i.id, i]));
  const waiters = successors(items);

  // Volgorde: wat niets meer achter zich heeft eerst (omgekeerde topologische volgorde); rondjes vallen erbuiten.
  const outdeg = new Map(items.map((i) => [i.id, (waiters.get(i.id) ?? []).length]));
  const order = items.filter((i) => outdeg.get(i.id) === 0).map((i) => i.id);
  for (let i = 0; i < order.length; i++) {
    const id = order[i]!;
    for (const d of byId.get(id)!.deps) {
      outdeg.set(d, outdeg.get(d)! - 1);
      if (outdeg.get(d) === 0) order.push(d);
    }
  }
  const latestFinish = new Map<string, string>();
  const latestStart = new Map<string, string>();
  // Resterende rondjes achteraan, op de oorspronkelijke volgorde.
  for (const item of items) if (outdeg.get(item.id)! > 0) order.push(item.id);
  for (const id of order) {
    const it = byId.get(id)!;
    let lf = end;
    for (const w of waiters.get(id) ?? []) {
      const ls = latestStart.get(w.id);
      if (!ls) continue;
      const bound = addWork(ls, -(1 + w.lag), cal);
      if (bound < lf) lf = bound;
    }
    latestFinish.set(id, lf);
    const len = cal.workdays ? Math.max(spanLength(it.start, it.end, cal), 1) : diffDays(it.start, it.end) + 1;
    latestStart.set(id, addWork(lf, -(len - 1), cal));
  }
  const slack = new Map<string, number>();
  const critical = new Set<string>();
  for (const it of items) {
    const s = workDiff(toWorkday(it.end, cal, -1), toWorkday(latestFinish.get(it.id)!, cal, -1), cal);
    slack.set(it.id, s);
    if (s <= 0) critical.add(it.id);
  }
  const edges = new Set<string>();
  for (const it of items) {
    if (!critical.has(it.id)) continue;
    for (const d of it.deps) {
      const p = byId.get(d)!;
      // Strak: het item begint direct na het eind (plus wachttijd) van zijn voorganger, of te vroeg.
      if (critical.has(d) && it.start <= earliestStart(p.end, it.lag, cal)) edges.add(`${d}>${it.id}`);
    }
  }
  return { slack, critical, edges, end };
}

// ---------------------------------------------------------------------------------------------
// Basislijn
// ---------------------------------------------------------------------------------------------

/** Een vastgelegd plan: per item begin en eind. */
export type BaselineRows = Record<string, { start: string; end: string }>;

export function baselineOf(items: PlanItem[]): BaselineRows {
  return Object.fromEntries(items.map((i) => [i.id, { start: i.start, end: i.end }]));
}

/** Hoeveel (werk)dagen een item later klaar is dan de basislijn (negatief = eerder); null zonder basislijn. */
export function baselineVariance(item: Pick<PlanItem, "end">, base: { end: string } | undefined, cal: WorkCalendar): number | null {
  return base ? workDiff(base.end, item.end, cal) : null;
}

/** "3 werkdagen", "1 dag". */
export function unitLabel(n: number, cal: WorkCalendar): string {
  const a = Math.abs(n);
  return cal.workdays ? `${a} ${a === 1 ? "werkdag" : "werkdagen"}` : `${a} ${a === 1 ? "dag" : "dagen"}`;
}
