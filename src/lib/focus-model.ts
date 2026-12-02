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
  /** Desktop-app: de timer in de menubalk (macOS) of de taakbalk (Windows). */
  menuBar: boolean;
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
  menuBar: true,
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
    menuBar: bool(r.menuBar, d.menuBar),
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

// ---------------------------------------------------------------------------------------------
// Handmatig toevoegen
// ---------------------------------------------------------------------------------------------

/** Langer dan dit (uur) kan een handmatig record niet zijn. */
export const MANUAL_MAX_HOURS = 12;

/** Pomo's voor een handmatig record: elke 25 minuten één (afgerond); 50 min = 2, 12 min = 0. De stopwatch telt nooit. */
export const manualPomos = (minutes: number, mode: FocusMode) => (mode === "pomo" ? Math.round(minutes / 25) : 0);

// ---------------------------------------------------------------------------------------------
// Statistieken (grafieken): per dag of maand, per uur van de dag, per taak
// ---------------------------------------------------------------------------------------------

export type ChartRange = "week" | "month" | "year";

const pad2 = (n: number) => String(n).padStart(2, "0");
const dayOfDate = (d: Date) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
const utcDay = (day: string) => new Date(`${day}T12:00:00Z`);
const plusDays = (day: string, n: number) => {
  const d = utcDay(day);
  d.setUTCDate(d.getUTCDate() + n);
  return dayOfDate(d);
};
const MONTHS_SHORT = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const MONTHS_LONG = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const WEEKDAYS_SHORT = ["zo", "ma", "di", "wo", "do", "vr", "za"];

/**
 * De periode rond een dag: de week (maandag t/m zondag), de maand of het jaar. `to` is de dag ná de periode.
 * `shift` schuift een hele periode op (-1 = vorige).
 */
export function chartPeriod(range: ChartRange, anchor: string, shift = 0): { from: string; to: string; label: string } {
  if (range === "week") {
    const wd = (utcDay(anchor).getUTCDay() + 6) % 7;
    const from = plusDays(anchor, -wd + 7 * shift);
    const to = plusDays(from, 7);
    const last = plusDays(to, -1);
    const f = utcDay(from);
    const l = utcDay(last);
    const label =
      f.getUTCMonth() === l.getUTCMonth()
        ? `${f.getUTCDate()} – ${l.getUTCDate()} ${MONTHS_SHORT[l.getUTCMonth()]} ${l.getUTCFullYear()}`
        : `${f.getUTCDate()} ${MONTHS_SHORT[f.getUTCMonth()]} – ${l.getUTCDate()} ${MONTHS_SHORT[l.getUTCMonth()]} ${l.getUTCFullYear()}`;
    return { from, to, label };
  }
  const [y, m] = anchor.split("-").map(Number);
  if (range === "month") {
    const total = y * 12 + (m - 1) + shift;
    const yy = Math.floor(total / 12);
    const mm = (total % 12) + 1;
    const next = yy * 12 + mm;
    return { from: `${yy}-${pad2(mm)}-01`, to: `${Math.floor(next / 12)}-${pad2((next % 12) + 1)}-01`, label: `${MONTHS_LONG[mm - 1]} ${yy}` };
  }
  const yy = y + shift;
  return { from: `${yy}-01-01`, to: `${yy + 1}-01-01`, label: String(yy) };
}

export interface ChartRecord {
  startedAt: string;
  endedAt: string;
  seconds: number;
  pomos: number;
  pageId: string | null;
  pageTitle: string | null;
  /** De lijst van de taak (notitielijst met kleur, of de database zoals To Do of een bord). */
  list?: { key: string; name: string; color: string | null } | null;
}

export interface ChartList {
  key: string;
  name: string;
  color: string | null;
  seconds: number;
  /** De taken in deze lijst, meeste eerst (hoogstens 5). */
  tasks: { title: string; seconds: number }[];
  other?: true;
}

export interface FocusChart {
  /** Per dag (week, maand) of per maand (jaar). */
  buckets: { key: string; label: string; long: string; seconds: number; pomos: number }[];
  /** Focustijd per uur van de dag (0–23), in seconden. */
  hours: number[];
  /** Per taak, meeste eerst; null = zonder taak. Na 6 taken de rest samen als "Overig". */
  tasks: { id: string | null; title: string; seconds: number; other?: true }[];
  /** Per lijst (alleen gekoppelde taken), meeste eerst. Na 6 lijsten de rest samen als "Overig". */
  lists: ChartList[];
  /** Focustijd zonder gekoppelde taak. */
  withoutTaskSeconds: number;
  totalSeconds: number;
  totalPomos: number;
  /** Dagen met focus. */
  activeDays: number;
}

/**
 * Grafiekgegevens voor een periode. `parts` zet een tijdstip om naar de lokale dag en het uur (in de browser de eigen
 * klok; op de server Nederlandse tijd), zodat dezelfde berekening overal klopt. Een record telt op de dag waarop
 * het begon; over de uren wordt de focustijd naar rato verdeeld (pauzes zitten niet in `seconds`).
 */
export function focusChart(records: ChartRecord[], range: ChartRange, period: { from: string; to: string }, parts: (ms: number) => { day: string; hour: number }): FocusChart {
  const buckets: FocusChart["buckets"] = [];
  if (range === "year") {
    const y = Number(period.from.slice(0, 4));
    for (let m = 1; m <= 12; m++) buckets.push({ key: `${y}-${pad2(m)}`, label: MONTHS_SHORT[m - 1], long: `${MONTHS_LONG[m - 1]} ${y}`, seconds: 0, pomos: 0 });
  } else {
    for (let d = period.from; d < period.to; d = plusDays(d, 1)) {
      const date = utcDay(d);
      buckets.push({
        key: d,
        label: range === "week" ? WEEKDAYS_SHORT[date.getUTCDay()] : String(date.getUTCDate()),
        long: `${WEEKDAYS_SHORT[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS_SHORT[date.getUTCMonth()]}`,
        seconds: 0,
        pomos: 0,
      });
    }
  }
  const index = new Map(buckets.map((b, i) => [b.key, i]));
  const hours = Array.from({ length: 24 }, () => 0);
  const perTask = new Map<string | null, { title: string; seconds: number }>();
  const perList = new Map<string, { name: string; color: string | null; seconds: number; tasks: Map<string, { title: string; seconds: number }> }>();
  const days = new Set<string>();
  let totalSeconds = 0;
  let totalPomos = 0;
  for (const r of records) {
    const start = Date.parse(r.startedAt);
    const end = Math.max(start + 1000, Date.parse(r.endedAt));
    const day = parts(start).day;
    if (day < period.from || day >= period.to) continue;
    const b = buckets[index.get(range === "year" ? day.slice(0, 7) : day) ?? -1];
    if (b) {
      b.seconds += r.seconds;
      b.pomos += r.pomos;
    }
    totalSeconds += r.seconds;
    totalPomos += r.pomos;
    days.add(day);
    const t = perTask.get(r.pageId) ?? { title: r.pageId ? r.pageTitle || "Naamloos" : "Zonder taak", seconds: 0 };
    t.seconds += r.seconds;
    perTask.set(r.pageId, t);
    if (r.pageId) {
      const key = r.list?.key ?? "onbekend";
      const l = perList.get(key) ?? { name: r.list?.name ?? "Zonder lijst", color: r.list?.color ?? null, seconds: 0, tasks: new Map() };
      l.seconds += r.seconds;
      const lt = l.tasks.get(r.pageId) ?? { title: r.pageTitle || "Naamloos", seconds: 0 };
      lt.seconds += r.seconds;
      l.tasks.set(r.pageId, lt);
      perList.set(key, l);
    }
    // Over de uren verdelen, in stukken tot de volgende hele uur.
    const ratio = r.seconds / ((end - start) / 1000);
    for (let at = start; at < end; ) {
      const next = Math.min(end, Math.floor(at / 3_600_000) * 3_600_000 + 3_600_000);
      hours[parts(at).hour] += ((next - at) / 1000) * ratio;
      at = next;
    }
  }
  const sorted = [...perTask.entries()].map(([id, t]) => ({ id, ...t })).sort((a, b) => b.seconds - a.seconds);
  const named = sorted.filter((t) => t.id !== null);
  const none = sorted.find((t) => t.id === null);
  const top = named.slice(0, 6);
  const rest = named.slice(6).reduce((s, t) => s + t.seconds, 0);
  const tasks: FocusChart["tasks"] = [...top, ...(rest ? [{ id: "overig", title: `Overig (${named.length - 6} taken)`, seconds: rest, other: true as const }] : []), ...(none ? [none] : [])];
  const allLists = [...perList.entries()]
    .map(([key, l]) => ({ key, name: l.name, color: l.color, seconds: l.seconds, tasks: [...l.tasks.values()].sort((a, b) => b.seconds - a.seconds).slice(0, 5) }))
    .sort((a, b) => b.seconds - a.seconds);
  const restLists = allLists.slice(6);
  const lists: ChartList[] = [
    ...allLists.slice(0, 6),
    ...(restLists.length
      ? [{ key: "overig", name: `Overig (${restLists.length} lijsten)`, color: null, seconds: restLists.reduce((x, l) => x + l.seconds, 0), tasks: [], other: true as const }]
      : []),
  ];
  return { buckets, hours: hours.map((h) => Math.round(h)), tasks, lists, withoutTaskSeconds: none?.seconds ?? 0, totalSeconds, totalPomos, activeDays: days.size };
}

// ---------------------------------------------------------------------------------------------
// Desktop-app: de timer in de menubalk (macOS) of de taakbalk (Windows)
// ---------------------------------------------------------------------------------------------

/**
 * Wat de web-app aan de desktop-app doorgeeft. Tijden op de klok van deze computer (de web-app heeft het verschil met
 * de server er al uit gehaald), zodat de app zelf elke seconde kan doortellen, ook als het venster dicht is.
 */
export interface DesktopFocus {
  phase: FocusPhase;
  mode: FocusMode;
  /** Aftellen: tot wanneer (ms). Stopwatch: sinds wanneer (ms). */
  endsAt: number | null;
  startedAt: number | null;
  /** Stilgezet: de tijd die blijft staan (ms resterend, of verstreken bij de stopwatch). */
  pausedMs: number | null;
  /** Geplande lengte (ms), voor de voortgangsbalk; null bij de stopwatch. */
  totalMs: number | null;
  task: string | null;
  /**
   * Systeemmelding als het afloopt (instelling notify). De app toont die zelf als er geen venster open is (macOS:
   * venster dicht, Homebase in de menubalk); met een venster doet de web-app het.
   */
  notify: boolean;
}

/** De stand voor de desktop-app, of null als er niets loopt. */
export function desktopFocus(t: FocusTimer | null, serverNow: number, localNow: number, task: string | null, notify = true): DesktopFocus | null {
  if (!t || !isRunning(t)) return null;
  const total = t.minutes === null ? null : t.minutes * 60_000;
  const value = t.minutes === null ? elapsedMs(t, serverNow) : (remainingMs(t, serverNow) ?? 0);
  return {
    phase: t.phase,
    mode: t.mode,
    endsAt: !t.pausedAt && t.minutes !== null ? localNow + value : null,
    startedAt: !t.pausedAt && t.minutes === null ? localNow - value : null,
    pausedMs: t.pausedAt ? value : null,
    totalMs: total,
    task,
    notify,
  };
}
