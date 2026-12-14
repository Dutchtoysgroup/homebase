/**
 * Mijn dag (1.60): bovenaan Mijn werk zet je zelf een paar items en to-do's voor vandaag, in je eigen volgorde. Het
 * verandert niets aan de deadline van het team: het is alleen jouw lijst. Morgen begint hij leeg; wat gisteren op je
 * lijst stond en nog open is, kun je met één klik overnemen. Puur, voor het scherm, de API en de tests.
 */

export const MAX_DAY_PLAN = 50;

export interface DayPlan {
  day: string;
  ids: string[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Wat er in de database staat netjes lezen (oud, leeg of kapot: geen plan). */
export function parseDayPlan(raw: unknown): DayPlan | null {
  if (!raw || typeof raw !== "object") return null;
  const { day, ids } = raw as { day?: unknown; ids?: unknown };
  if (typeof day !== "string" || !DAY.test(day) || !Array.isArray(ids)) return null;
  return { day, ids: [...new Set(ids.filter((x): x is string => typeof x === "string"))].slice(0, MAX_DAY_PLAN) };
}

/** De lijst voor vandaag (leeg als het plan van een andere dag is). */
export function planIdsFor(plan: DayPlan | null, today: string): string[] {
  return plan && plan.day === today ? plan.ids : [];
}

/** Van een eerdere dag en nog open: die kun je overnemen. `open` = de ids die nog in Mijn werk staan. */
export function carryOver(plan: DayPlan | null, today: string, open: Set<string>): string[] {
  if (!plan || plan.day >= today) return [];
  return plan.ids.filter((id) => open.has(id));
}

/** Een item op de lijst zetten (vóór `before`, of achteraan), of verplaatsen als het er al op staat. */
export function placeInPlan(ids: string[], id: string, before: string | null = null): string[] {
  const rest = ids.filter((x) => x !== id);
  const at = before ? rest.indexOf(before) : -1;
  if (at < 0) rest.push(id);
  else rest.splice(at, 0, id);
  return rest.slice(0, MAX_DAY_PLAN);
}

export function removeFromPlan(ids: string[], id: string): string[] {
  return ids.filter((x) => x !== id);
}

/** Eén plek omhoog (-1) of omlaag (+1), voor wie niet sleept (toetsenbord, telefoon). */
export function nudgeInPlan(ids: string[], id: string, dir: -1 | 1): string[] {
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  const next = [...ids];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

/** Afgeronde of verdwenen ids opruimen bij het opslaan, in de volgorde van de lijst. */
export function prunePlan(ids: string[], open: Set<string>): string[] {
  return ids.filter((id) => open.has(id));
}
