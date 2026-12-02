/**
 * Focus (pomodoro), zoals in TickTick: focussen, korte pauze, en na een paar pomo's een lange pauze. Ook een
 * stopwatch om op te tellen. Dit bestand is het model zonder database, zodat server, browser en tests hetzelfde
 * rekenen.
 *
 * Afspraken:
 * - een afgemaakte focus telt als pomo's naar rato van 25 minuten (25 min = 1, 50 min = 2), minimaal 1;
 * - wie eerder stopt, krijgt de focustijd (vanaf 5 minuten) wel in de records, maar geen pomo;
 * - de stopwatch telt focustijd (vanaf 5 minuten) en nooit pomo's.
 */

export type FocusMode = "pomo" | "stopwatch";
export type FocusPhase = "focus" | "short" | "long";
export type Ambient = "none" | "klok" | "regen" | "ruis";

export const AMBIENTS: { key: Ambient; label: string }[] = [
  { key: "none", label: "Geen" },
  { key: "klok", label: "Tikkende klok" },
  { key: "regen", label: "Regen" },
  { key: "ruis", label: "Bruine ruis" },
];

export interface FocusSettings {
  /** Lengte van een focus, in minuten. */
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  /** Na zoveel pomo's een lange pauze. */
  longBreakEvery: number;
  /** Pauze vanzelf starten als een focus klaar is. */
  autoStartBreak: boolean;
  /** Volgende focus vanzelf starten als de pauze klaar is. */
  autoStartFocus: boolean;
  /** Doel per dag in pomo's (0 = geen doel). */
  dailyGoal: number;
  /** Geluid aan het einde van een focus en van een pauze. */
  endSound: boolean;
  /** Achtergrondgeluid tijdens het focussen. */
  ambient: Ambient;
  /** Systeemmelding (browser of app) als een focus of pauze klaar is. */
  notify: boolean;
}

export const DEFAULT_FOCUS_SETTINGS: FocusSettings = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakEvery: 4,
  autoStartBreak: false,
  autoStartFocus: false,
  dailyGoal: 8,
  endSound: true,
  ambient: "none",
  notify: true,
};

/** De twee snelle keuzes: 25 minuten met 5 pauze, of 50 minuten met 10 pauze. */
export const FOCUS_PRESETS = [
  { key: "25", focusMinutes: 25, shortBreakMinutes: 5, label: "25 min", sub: "5 min pauze" },
  { key: "50", focusMinutes: 50, shortBreakMinutes: 10, label: "50 min", sub: "10 min pauze" },
] as const;

export const presetOf = (s: Pick<FocusSettings, "focusMinutes" | "shortBreakMinutes">) =>
  FOCUS_PRESETS.find((p) => p.focusMinutes === s.focusMinutes && p.shortBreakMinutes === s.shortBreakMinutes)?.key ?? null;

/** Korter dan dit (seconden) bewaren we niet: per ongeluk gestart. */
export const MIN_RECORD_SECONDS = 5 * 60;
/** Een stopwatch stopt vanzelf na zoveel uur (vergeten uit te zetten). */
export const STOPWATCH_MAX_HOURS = 4;

const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);

export const LIMITS = {
  focusMinutes: [5, 180],
  shortBreakMinutes: [1, 60],
  longBreakMinutes: [1, 90],
  longBreakEvery: [1, 12],
  dailyGoal: [0, 30],
} as const;

/** Instellingen uit de database of een formulier: onbekend of buiten de grenzen wordt de standaard of de grens. */
export function parseFocusSettings(raw: unknown, base: FocusSettings = DEFAULT_FOCUS_SETTINGS): FocusSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = base;
  return {
    focusMinutes: int(r.focusMinutes, ...LIMITS.focusMinutes, d.focusMinutes),
    shortBreakMinutes: int(r.shortBreakMinutes, ...LIMITS.shortBreakMinutes, d.shortBreakMinutes),
    longBreakMinutes: int(r.longBreakMinutes, ...LIMITS.longBreakMinutes, d.longBreakMinutes),
    longBreakEvery: int(r.longBreakEvery, ...LIMITS.longBreakEvery, d.longBreakEvery),
    autoStartBreak: bool(r.autoStartBreak, d.autoStartBreak),
    autoStartFocus: bool(r.autoStartFocus, d.autoStartFocus),
    dailyGoal: int(r.dailyGoal, ...LIMITS.dailyGoal, d.dailyGoal),
    endSound: bool(r.endSound, d.endSound),
    ambient: AMBIENTS.some((a) => a.key === r.ambient) ? (r.ambient as Ambient) : d.ambient,
    notify: bool(r.notify, d.notify),
  };
}

/**
 * De timer zoals hij bewaard wordt. `startedAt` null betekent: klaar om te starten (bijvoorbeeld de pauze na een
 * focus, als die niet vanzelf start). Geen timer (null) betekent: een nieuwe focus volgens de instellingen.
 */
export interface FocusTimer {
  mode: FocusMode;
  phase: FocusPhase;
  /** Geplande lengte; null bij de stopwatch. */
  minutes: number | null;
  startedAt: string | null;
  pausedAt: string | null;
  /** Hoe lang hij in totaal op pauze stond (ms), zonder de pauze die nu loopt. */
  pausedMs: number;
  /** De taak (of notitie) waaraan je werkt. */
  pageId: string | null;
  /** Pomo's sinds de laatste lange pauze. */
  cycle: number;
}

export const isRunning = (t: FocusTimer | null): t is FocusTimer & { startedAt: string } => Boolean(t?.startedAt);

/** Verstreken tijd (ms) zonder de pauzes. */
export function elapsedMs(t: FocusTimer, now: number): number {
  if (!t.startedAt) return 0;
  const until = t.pausedAt ? Date.parse(t.pausedAt) : now;
  return Math.max(0, until - Date.parse(t.startedAt) - t.pausedMs);
}

/** Wat er nog over is (ms); null bij de stopwatch. */
export function remainingMs(t: FocusTimer, now: number): number | null {
  if (t.minutes === null) return null;
  return Math.max(0, t.minutes * 60_000 - elapsedMs(t, now));
}

/** Wanneer hij afloopt (ms sinds 1970), of null als hij niet loopt, op pauze staat of een stopwatch is. */
export function endsAt(t: FocusTimer): number | null {
  if (!t.startedAt || t.pausedAt || t.minutes === null) return null;
  return Date.parse(t.startedAt) + t.pausedMs + t.minutes * 60_000;
}

/** Pomo's voor een afgemaakte focus: 25 min = 1, 50 min = 2 (afgerond, minimaal 1). */
export const pomosFor = (minutes: number) => Math.max(1, Math.round(minutes / 25));

/** De pauze na een focus: lang als je genoeg pomo's hebt sinds de vorige lange pauze. */
export function breakAfter(s: FocusSettings, cycle: number): { phase: "short" | "long"; minutes: number } {
  return cycle >= s.longBreakEvery ? { phase: "long", minutes: s.longBreakMinutes } : { phase: "short", minutes: s.shortBreakMinutes };
}

/** Een nieuwe (nog niet gestarte) focus volgens de instellingen. */
export const freshFocus = (s: FocusSettings, cycle = 0, pageId: string | null = null): FocusTimer => ({
  mode: "pomo",
  phase: "focus",
  minutes: s.focusMinutes,
  startedAt: null,
  pausedAt: null,
  pausedMs: 0,
  pageId,
  cycle,
});

/** Een afgeronde focus voor de records. */
export interface FocusRecordInput {
  startedAt: Date;
  endedAt: Date;
  seconds: number;
  pomos: number;
  mode: FocusMode;
  pageId: string | null;
}

/**
 * Een fase is afgelopen (of al lang voorbij, als niemand keek): wat bewaren we, en wat komt er daarna?
 * `present`: iemand kijkt (de browser meldt het einde); alleen dan start een volgende focus vanzelf. Is er niemand,
 * dan loopt hoogstens de pauze nog door, en daarna staat de volgende focus klaar.
 */
export function advance(
  t: FocusTimer,
  s: FocusSettings,
  now: number,
  present: boolean,
): { record: FocusRecordInput | null; next: FocusTimer | null } {
  if (!t.startedAt) return { record: null, next: t };
  const start = Date.parse(t.startedAt);
  // De stopwatch loopt niet af, behalve na het maximum.
  if (t.mode === "stopwatch") {
    const max = STOPWATCH_MAX_HOURS * 3_600_000;
    if (elapsedMs(t, now) < max) return { record: null, next: t };
    // Het moment waarop het maximum bereikt werd (een pauze die nu loopt, begon pas daarna).
    const end = new Date(start + t.pausedMs + max);
    return { record: { startedAt: new Date(start), endedAt: end, seconds: max / 1000, pomos: 0, mode: "stopwatch", pageId: t.pageId }, next: null };
  }
  const end = endsAt(t);
  if (end === null || end > now) return { record: null, next: t };
  if (t.phase === "focus") {
    const minutes = t.minutes ?? s.focusMinutes;
    const pomos = pomosFor(minutes);
    const cycle = t.cycle + pomos;
    const record: FocusRecordInput = { startedAt: new Date(start), endedAt: new Date(end), seconds: minutes * 60, pomos, mode: "pomo", pageId: t.pageId };
    const brk = breakAfter(s, cycle);
    const pause: FocusTimer = { mode: "pomo", phase: brk.phase, minutes: brk.minutes, startedAt: null, pausedAt: null, pausedMs: 0, pageId: t.pageId, cycle };
    if (!s.autoStartBreak) return { record, next: pause };
    // De pauze begint waar de focus eindigde; is die ook al voorbij, dan rekenen we door.
    const running = { ...pause, startedAt: new Date(end).toISOString() };
    const after = advance(running, s, now, present);
    return { record, next: after.next };
  }
  // Een pauze is klaar: na een lange pauze begint de telling opnieuw.
  const cycle = t.phase === "long" ? 0 : t.cycle;
  const focus = freshFocus(s, cycle, t.pageId);
  if (present && s.autoStartFocus) return { record: null, next: { ...focus, startedAt: new Date(now).toISOString() } };
  return { record: null, next: focus };
}

/** Eerder stoppen: wat er bewaard wordt (null als het te kort was of een pauze). */
export function stopRecord(t: FocusTimer, now: number): FocusRecordInput | null {
  if (!t.startedAt || t.phase !== "focus") return null;
  const seconds = Math.floor(elapsedMs(t, now) / 1000);
  if (seconds < MIN_RECORD_SECONDS) return null;
  return { startedAt: new Date(t.startedAt), endedAt: new Date(t.pausedAt ? Date.parse(t.pausedAt) : now), seconds, pomos: 0, mode: t.mode, pageId: t.pageId };
}

export const PHASE_LABELS: Record<FocusPhase, string> = { focus: "Focus", short: "Korte pauze", long: "Lange pauze" };

/** "24:59", of "1:04:59" boven het uur. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${String(m).padStart(2, "0")}:${sec}`;
}

/** Focustijd zoals TickTick hem toont: "25m", "1u 40m", "0m". */
export function formatFocusTime(seconds: number): string {
  const m = Math.floor(Math.max(0, seconds) / 60);
  const h = Math.floor(m / 60);
  if (!h) return `${m}m`;
  return m % 60 ? `${h}u ${m % 60}m` : `${h}u`;
}
