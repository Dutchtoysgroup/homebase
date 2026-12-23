import { addDays, subitemProperty, weekStart, type DbSchema, type Row } from "./db-model";

/**
 * De kopregel van een dashboardpagina (plan 4.8 punt 4), zoals in Monday: één set filters voor alle live blokken op de
 * pagina (borden, grafieken, kalenders). Per persoon en per pagina, in de browser: filteren verandert niets voor
 * anderen. Wat je niet mag zien, staat er al niet in; dit filter haalt alleen nog meer weg.
 */

export interface PageFilter {
  /** Gebruikers-id's: items waar een van hen in een personenkolom staat. */
  people: string[];
  /** Zoekt in de naam en de tekstkolommen. */
  text: string;
  /** Periode als "JJJJ-MM-DD"; leeg is open. */
  from: string;
  to: string;
}

export const EMPTY_PAGE_FILTER: PageFilter = { people: [], text: "", from: "", to: "" };

export const pageFilterActive = (f: PageFilter) => f.people.length > 0 || f.text.trim() !== "" || Boolean(f.from || f.to);

export const PERIOD_PRESETS = ["week", "nextWeek", "month", "next30"] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

/** Een vaste periode rond vandaag: deze week, volgende week, deze maand of de komende 30 dagen. */
export function periodPreset(preset: PeriodPreset, today: string): { from: string; to: string } {
  const monday = weekStart(today);
  if (preset === "week") return { from: monday, to: addDays(monday, 6) };
  if (preset === "nextWeek") return { from: addDays(monday, 7), to: addDays(monday, 13) };
  if (preset === "next30") return { from: today, to: addDays(today, 29) };
  const [y, m] = today.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

/** Welke vaste periode is dit (voor de keuzelijst)? */
export function presetOf(f: Pick<PageFilter, "from" | "to">, today: string): PeriodPreset | "" | "custom" {
  if (!f.from && !f.to) return "";
  return PERIOD_PRESETS.find((p) => {
    const r = periodPreset(p, today);
    return r.from === f.from && r.to === f.to;
  }) ?? "custom";
}

const day = (s: string) => s.slice(0, 10);

/** Alle datums (en periodes) van een rij, ook uitgerekende zoals *Volgende deadline*. */
function datesOf(row: Row): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = [];
  for (const v of Object.values(row.props)) {
    if (!v || typeof v !== "object" || Array.isArray(v) || typeof v.start !== "string" || !v.start) continue;
    out.push({ start: day(v.start), end: day(v.end || v.start) });
  }
  return out;
}

/** Voldoet deze rij zelf aan het filter? */
export function rowMatchesPageFilter(row: Row, schema: DbSchema, f: PageFilter): boolean {
  if (f.people.length) {
    const persons = schema.properties.filter((p) => p.type === "person");
    const hit = persons.some((p) => {
      const v = row.props[p.id];
      return Array.isArray(v) && v.some((id) => f.people.includes(String(id)));
    });
    if (!hit) return false;
  }
  const q = f.text.trim().toLowerCase();
  if (q) {
    const texts = [row.title, ...schema.properties.filter((p) => p.type === "text").map((p) => row.props[p.id])];
    if (!texts.some((v) => typeof v === "string" && v.toLowerCase().includes(q))) return false;
  }
  if (f.from || f.to) {
    const from = f.from || "0000-01-01";
    const to = f.to || "9999-12-31";
    if (!datesOf(row).some((d) => d.start <= to && d.end >= from)) return false;
  }
  return true;
}

/**
 * De rijen die overblijven. Net als in Monday blijft een item staan als een van zijn subitems voldoet (bijvoorbeeld
 * omdat jij eigenaar van dat subitem bent), en blijven de subitems van een item dat voldoet erbij.
 */
export function filterPageRows<T extends Row>(rows: T[], schema: DbSchema, databaseId: string, f: PageFilter): T[] {
  if (!pageFilterActive(f)) return rows;
  const sub = subitemProperty(schema, databaseId);
  const parentOf = (r: Row) => {
    const v = sub ? r.props[sub.id] : null;
    return Array.isArray(v) && v[0] && v[0] !== r.id ? String(v[0]) : null;
  };
  const hit = new Set(rows.filter((r) => rowMatchesPageFilter(r, schema, f)).map((r) => r.id));
  const keep = new Set(hit);
  for (const r of rows) {
    const parent = parentOf(r);
    if (!parent) continue;
    if (hit.has(parent)) keep.add(r.id);
    if (hit.has(r.id)) keep.add(parent);
  }
  return rows.filter((r) => keep.has(r.id));
}

/** De extra borden van een grafiekblok (JSON-lijst met id's); kapot of leeg geeft []. */
export function chartBoards(raw: unknown): string[] {
  try {
    const list = JSON.parse(String(raw ?? "[]"));
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
  } catch {
    return [];
  }
}

/** De borden die zelf als blok op de pagina staan (niet de borden waar een grafiek of kalender over telt). */
export function bordblokken(blocks: unknown[]): string[] {
  const ids = new Set<string>();
  const walk = (list: unknown[]) => {
    for (const raw of list) {
      const b = raw as { type?: string; props?: Record<string, unknown>; children?: unknown[] };
      if (b.type === "database" && typeof b.props?.databaseId === "string" && b.props.databaseId) ids.add(b.props.databaseId);
      if (Array.isArray(b.children)) walk(b.children);
    }
  };
  walk(blocks);
  return [...ids];
}

/** De borden en databases die de live blokken van een pagina gebruiken, in volgorde van de pagina. */
export function liveBoardIds(blocks: unknown[]): { ids: string[]; calendars: number; live: number } {
  const ids: string[] = [];
  let calendars = 0;
  let live = 0;
  const add = (id: unknown) => typeof id === "string" && id && !ids.includes(id) && ids.push(id);
  const walk = (list: unknown[]) => {
    for (const raw of list) {
      const b = raw as { type?: string; props?: Record<string, unknown>; children?: unknown[] };
      if (b.type === "database" && b.props?.viewId) {
        // Alleen "Mijn notities" kiest een eigen weergave: dat is geen bord, dus daar hoort de filterbalk niet bij.
      } else if (b.type === "database" || b.type === "chart") {
        live++;
        add(b.props?.databaseId);
        if (b.type === "chart") chartBoards(b.props?.boards).forEach(add);
      } else if (b.type === "work") {
        live++;
        chartBoards(b.props?.boards).forEach(add);
      } else if (b.type === "calendar") {
        live++;
        calendars++;
        try {
          const sources = JSON.parse(String(b.props?.sources ?? "[]")) as { databaseId?: string }[];
          if (Array.isArray(sources)) sources.forEach((s) => add(s?.databaseId));
        } catch {
          /* kapotte instelling: overslaan */
        }
      }
      if (Array.isArray(b.children)) walk(b.children);
    }
  };
  walk(blocks);
  return { ids, calendars, live };
}
