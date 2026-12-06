import { addDays, weekStart } from "./db-model";

/**
 * Gebruik meten (R4), het pure deel: weken indelen en cijfers per week samenvoegen. De database-kant staat in
 * usage.ts. Weken beginnen op maandag; dagen zijn Nederlandse kalenderdagen.
 */

export const USAGE_WEEKS = 8;

/**
 * Staat uit, tenzij GEBRUIK_METEN=aan. Uit: er wordt niets bijgehouden, Beheer toont geen blok Gebruik, de
 * privacymelding noemt het niet en de MCP-tool admin_usage bestaat niet. De tabel blijft gewoon staan (leeg).
 */
export function usageEnabled(): boolean {
  return process.env.GEBRUIK_METEN === "aan";
}

/** Vandaag in Nederland, als YYYY-MM-DD. */
export function dayInNl(d: Date = new Date()): string {
  return d.toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
}

/** De maandagen van de laatste `n` weken, oudste eerst; de laatste is deze week. */
export function lastWeeks(today: string, n = USAGE_WEEKS): string[] {
  const current = weekStart(today);
  return Array.from({ length: n }, (_, i) => addDays(current, -7 * (n - 1 - i)));
}

export interface UsageWeek {
  /** Maandag van de week (YYYY-MM-DD). */
  week: string;
  /** Collega's die Homebase die week gebruikten (app of API, elk één keer geteld). */
  active: number;
  /** Waarvan via de app. */
  activeApp: number;
  /** Waarvan via de API of MCP. */
  activeApi: number;
  /** Borden waarop die week een item is gemaakt of gewijzigd. */
  boardsUpdated: number;
  /** Aantal wijzigingen aan items op borden (activiteitenlog). */
  itemChanges: number;
  /** Nieuwe feedbackpunten. */
  feedbackNew: number;
}

type Row = { week: string; n: number };

/** Zet de rijen uit de database (per week) om naar een vaste reeks weken, met 0 waar niets was. */
export function fillWeeks(
  weeks: string[],
  data: { active: Row[]; activeApp: Row[]; activeApi: Row[]; boardsUpdated: Row[]; itemChanges: Row[]; feedbackNew: Row[] },
): UsageWeek[] {
  const get = (rows: Row[], week: string) => rows.find((r) => r.week.slice(0, 10) === week)?.n ?? 0;
  return weeks.map((week) => ({
    week,
    active: get(data.active, week),
    activeApp: get(data.activeApp, week),
    activeApi: get(data.activeApi, week),
    boardsUpdated: get(data.boardsUpdated, week),
    itemChanges: get(data.itemChanges, week),
    feedbackNew: get(data.feedbackNew, week),
  }));
}
