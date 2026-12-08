import "server-only";
import { and, asc, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { focusSessions, pages, users } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { localParts } from "./automation-model";
import { dbSchemaSchema, isNotesDatabase, noteListProperty, notesViewOf, type Color } from "./db-model";
import {
  advance,
  chartPeriod,
  focusChart,
  freshFocus,
  isRunning,
  LIMITS,
  manualPomos,
  MANUAL_MAX_HOURS,
  MIN_RECORD_SECONDS,
  parseFocusSettings,
  stopRecord,
  type ChartRange,
  type ChartRecord,
  type FocusMode,
  type FocusRecordInput,
  type FocusSettings,
  type FocusTimer,
} from "./focus-model";

/**
 * Focus (pomodoro) op de server. De timer staat bij de gebruiker in de database, zodat hij doorloopt als je de pagina
 * herlaadt of wisselt tussen browser en app. Is een focus afgelopen terwijl niemand keek, dan wordt hij bij het
 * volgende verzoek alsnog afgerond (en telt hij mee).
 */

export interface FocusStats {
  todayPomos: number;
  todaySeconds: number;
  totalPomos: number;
  totalSeconds: number;
  /** Doel per dag in pomo's (0 = geen). */
  goal: number;
}

export interface FocusSnapshot {
  settings: FocusSettings;
  timer: FocusTimer | null;
  /** De taak waaraan je werkt (titel erbij). */
  task: { id: string; title: string } | null;
  stats: FocusStats;
  /** Klok van de server, zodat de browser een afwijkende klok kan corrigeren. */
  serverNow: string;
}

export interface FocusRecord {
  id: string;
  startedAt: string;
  endedAt: string;
  seconds: number;
  pomos: number;
  mode: FocusMode;
  pageId: string | null;
  pageTitle: string | null;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function parseTimer(raw: unknown): FocusTimer | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Partial<FocusTimer>;
  if ((t.mode !== "pomo" && t.mode !== "stopwatch") || !["focus", "short", "long"].includes(t.phase as string)) return null;
  return {
    mode: t.mode,
    phase: t.phase as FocusTimer["phase"],
    minutes: typeof t.minutes === "number" ? t.minutes : null,
    startedAt: typeof t.startedAt === "string" ? t.startedAt : null,
    pausedAt: typeof t.pausedAt === "string" ? t.pausedAt : null,
    pausedMs: typeof t.pausedMs === "number" ? t.pausedMs : 0,
    pageId: typeof t.pageId === "string" ? t.pageId : null,
    cycle: typeof t.cycle === "number" ? t.cycle : 0,
  };
}

async function insertRecord(tx: Tx, userId: string, r: FocusRecordInput) {
  await tx.insert(focusSessions).values({ userId, startedAt: r.startedAt, endedAt: r.endedAt, seconds: r.seconds, pomos: r.pomos, mode: r.mode, pageId: r.pageId });
}

/** Afronden wat al voorbij is (niemand keek): records erbij, en de stand van nu. `keep`: deze fase niet. */
async function settle(tx: Tx, userId: string, settings: FocusSettings, timer: FocusTimer | null, now: number, keep?: string): Promise<FocusTimer | null> {
  for (let i = 0; i < 4 && timer && isRunning(timer) && timer.startedAt !== keep; i++) {
    const step = advance(timer, settings, now, false);
    if (step.record) await insertRecord(tx, userId, step.record);
    if (step.next === timer) break;
    timer = step.next;
  }
  return timer;
}

/**
 * De timer van de gebruiker bijwerken, met een slot op de rij (twee apparaten tegelijk). Eerst wordt afgerond wat
 * al voorbij is; daarna doet `change` zijn werk.
 */
async function withTimer<T = null>(
  user: CurrentUser,
  now: number,
  change: (ctx: { settings: FocusSettings; timer: FocusTimer | null; tx: Tx }) => Promise<{ timer: FocusTimer | null; settings?: FocusSettings; extra?: T }> | { timer: FocusTimer | null; settings?: FocusSettings; extra?: T },
  /** Deze fase (startedAt) niet zelf afronden: dat doet `change` (finishFocusPhase, met iemand die kijkt). */
  keep?: string,
): Promise<{ focus: FocusSnapshot; extra: T | undefined }> {
  if (!user.active) throw new AccessError();
  const out = await db.transaction(async (tx) => {
    const [row] = await tx.select({ settings: users.focusSettings, timer: users.focusTimer }).from(users).where(eq(users.id, user.id)).for("update");
    if (!row) throw new AccessError("Dit account bestaat niet.");
    const settings = parseFocusSettings(row.settings);
    const timer = await settle(tx, user.id, settings, parseTimer(row.timer), now, keep);
    const r = await change({ settings, timer, tx });
    if (JSON.stringify(r.timer) !== JSON.stringify(row.timer ?? null)) await tx.update(users).set({ focusTimer: r.timer }).where(eq(users.id, user.id));
    return { timer: r.timer, settings: r.settings ?? settings, extra: r.extra };
  });
  // Na het vastleggen, zodat de cijfers ook wat net is afgerond meetellen.
  return { focus: await snapshot(user, out.timer, out.settings, now), extra: out.extra };
}

async function stats(user: CurrentUser, settings: FocusSettings, now: number): Promise<FocusStats> {
  const today = localParts(new Date(now)).day;
  const onDay = sql`(${focusSessions.startedAt} at time zone 'Europe/Amsterdam')::date = ${today}::date`;
  const [r] = await db
    .select({
      todayPomos: sql<number>`coalesce(sum(${focusSessions.pomos}) filter (where ${onDay}), 0)::int`,
      todaySeconds: sql<number>`coalesce(sum(${focusSessions.seconds}) filter (where ${onDay}), 0)::int`,
      totalPomos: sql<number>`coalesce(sum(${focusSessions.pomos}), 0)::int`,
      totalSeconds: sql<number>`coalesce(sum(${focusSessions.seconds}), 0)::bigint`,
    })
    .from(focusSessions)
    .where(eq(focusSessions.userId, user.id));
  return { todayPomos: r.todayPomos, todaySeconds: r.todaySeconds, totalPomos: r.totalPomos, totalSeconds: Number(r.totalSeconds), goal: settings.dailyGoal };
}

async function taskOf(pageId: string | null) {
  if (!pageId) return null;
  const p = await db.query.pages.findFirst({ where: eq(pages.id, pageId), columns: { id: true, title: true } });
  return p ? { id: p.id, title: p.title || "Naamloos" } : null;
}

async function snapshot(user: CurrentUser, timer: FocusTimer | null, settings: FocusSettings, now: number): Promise<FocusSnapshot> {
  const [s, task] = await Promise.all([stats(user, settings, now), taskOf(timer?.pageId ?? null)]);
  return { settings, timer, task, stats: s, serverNow: new Date(now).toISOString() };
}

async function checkPage(user: CurrentUser, pageId: string | null | undefined) {
  if (!pageId) return;
  const access = await getPageAccess(user, pageId);
  if (access.page.deletedAt) throw new AccessError("Deze taak staat in de prullenbak.");
}

/** Stand van zaken: instellingen, timer, taak en cijfers (rondt af wat al voorbij is). */
export async function getFocus(user: CurrentUser, now = Date.now()): Promise<FocusSnapshot> {
  if (!user.active) throw new AccessError();
  // Snelle alleen-lezen weg (geen FOR UPDATE-transactie) als er geen timer loopt of hij nog niet is afgelopen.
  const [row] = await db
    .select({ settings: users.focusSettings, timer: users.focusTimer })
    .from(users)
    .where(eq(users.id, user.id));
  if (!row) throw new AccessError("Dit account bestaat niet.");
  const settings = parseFocusSettings(row.settings);
  const timer = parseTimer(row.timer);
  const needsSettle = Boolean(timer && isRunning(timer) && advance(timer, settings, now, false).next !== timer);
  if (!needsSettle) return snapshot(user, timer, settings, now);
  return (await withTimer(user, now, ({ timer: t }) => ({ timer: t }))).focus;
}

/**
 * Starten. Staat er iets klaar (de pauze na een focus), dan start dat; anders een nieuwe focus (of stopwatch).
 * `minutes` alleen voor een focus, als je eenmalig een andere lengte wilt.
 */
export async function startFocus(user: CurrentUser, input: { mode?: FocusMode; minutes?: number; pageId?: string | null } = {}, now = Date.now()): Promise<FocusSnapshot> {
  await checkPage(user, input.pageId);
  const r = await withTimer(user, now, ({ settings, timer }) => {
    if (isRunning(timer)) throw new AccessError(timer.mode === "stopwatch" ? "De stopwatch loopt al." : "Er loopt al een focus of pauze. Stop die eerst.");
    const pageId = input.pageId !== undefined ? input.pageId : (timer?.pageId ?? null);
    const startedAt = new Date(now).toISOString();
    const cycle = timer?.cycle ?? 0;
    if (input.mode === "stopwatch") return { timer: { ...freshFocus(settings, cycle, pageId), mode: "stopwatch" as const, minutes: null, startedAt } };
    // Wat klaarstaat (een pauze, of een focus van de juiste lengte).
    if (timer && timer.mode === "pomo" && input.minutes === undefined) return { timer: { ...timer, pageId, startedAt, pausedAt: null, pausedMs: 0 } };
    // Dezelfde grenzen als in de instellingen: korter dan 5 minuten is geen focus (en geen pomo).
    const [lo, hi] = LIMITS.focusMinutes;
    const minutes = input.minutes === undefined ? settings.focusMinutes : Math.min(hi, Math.max(lo, Math.round(input.minutes)));
    return { timer: { ...freshFocus(settings, cycle, pageId), minutes, startedAt } };
  });
  return r.focus;
}

export async function pauseFocus(user: CurrentUser, now = Date.now()): Promise<FocusSnapshot> {
  const r = await withTimer(user, now, ({ timer }) => {
    if (!isRunning(timer)) throw new AccessError("Er loopt geen focus.");
    return { timer: timer.pausedAt ? timer : { ...timer, pausedAt: new Date(now).toISOString() } };
  });
  return r.focus;
}

export async function resumeFocus(user: CurrentUser, now = Date.now()): Promise<FocusSnapshot> {
  const r = await withTimer(user, now, ({ timer }) => {
    if (!isRunning(timer)) throw new AccessError("Er loopt geen focus.");
    return { timer: timer.pausedAt ? { ...timer, pausedAt: null, pausedMs: timer.pausedMs + Math.max(0, now - Date.parse(timer.pausedAt)) } : timer };
  });
  return r.focus;
}

/**
 * Stoppen. Een focus of stopwatch van minstens 5 minuten komt in de records (een onafgemaakte focus zonder pomo);
 * daarna staat er weer een nieuwe focus klaar (met dezelfde taak). Een pauze stoppen is hetzelfde als overslaan.
 */
export async function stopFocus(user: CurrentUser, now = Date.now()): Promise<{ saved: { seconds: number } | null; focus: FocusSnapshot }> {
  const r = await withTimer<{ seconds: number } | null>(user, now, async ({ settings, timer, tx }) => {
    if (!timer) return { timer: null, extra: null };
    const record = stopRecord(timer, now);
    if (record) await insertRecord(tx, user.id, record);
    const cycle = timer.phase === "long" ? 0 : timer.cycle;
    // Een focus die nog niet liep, stop je helemaal (ook de taak eraf); anders staat de volgende focus klaar.
    const next = timer.phase === "focus" && !timer.startedAt ? null : freshFocus(settings, cycle, timer.pageId);
    return { timer: next, extra: record ? { seconds: record.seconds } : null };
  });
  return { saved: r.extra ?? null, focus: r.focus };
}

/** Pauze overslaan: meteen door naar een (klaarstaande) focus. */
export async function skipBreak(user: CurrentUser, now = Date.now()): Promise<FocusSnapshot> {
  const r = await withTimer(user, now, ({ settings, timer }) => {
    if (!timer || timer.phase === "focus") throw new AccessError("Er is geen pauze om over te slaan.");
    return { timer: freshFocus(settings, timer.phase === "long" ? 0 : timer.cycle, timer.pageId) };
  });
  return r.focus;
}

/**
 * De browser meldt dat de fase voorbij is. Alleen als het om dezelfde fase gaat (`startedAt`) en hij echt voorbij is;
 * zo telt een focus niet dubbel als hij in twee vensters open staat. Iemand kijkt, dus de volgende focus mag vanzelf
 * starten (als dat aan staat). `completed` is null als er (al) niets af te ronden viel.
 */
export async function finishFocusPhase(
  user: CurrentUser,
  startedAt: string,
  now = Date.now(),
): Promise<{ completed: { phase: FocusTimer["phase"]; pomos: number } | null; focus: FocusSnapshot }> {
  type Done = { phase: FocusTimer["phase"]; pomos: number } | null;
  const r = await withTimer<Done>(user, now, async ({ settings, timer, tx }) => {
    if (!timer || timer.startedAt !== startedAt) return { timer, extra: null };
    // Twee seconden speling voor klokverschil.
    const step = advance(timer, settings, now + 2000, true);
    if (step.next === timer) return { timer, extra: null };
    if (step.record) await insertRecord(tx, user.id, step.record);
    return { timer: step.next, extra: { phase: timer.phase, pomos: step.record?.pomos ?? 0 } };
  }, startedAt);
  return { completed: r.extra ?? null, focus: r.focus };
}

/** De taak waaraan je werkt kiezen of weghalen (ook terwijl hij loopt). */
export async function setFocusTask(user: CurrentUser, pageId: string | null, now = Date.now()): Promise<FocusSnapshot> {
  await checkPage(user, pageId);
  const r = await withTimer(user, now, ({ settings, timer }) => ({ timer: timer ? { ...timer, pageId } : pageId ? freshFocus(settings, 0, pageId) : null }));
  return r.focus;
}

/** Instellingen bewaren. Een focus of pauze die nog klaarstaat (niet gestart), krijgt meteen de nieuwe lengte. */
export async function saveFocusSettings(user: CurrentUser, patch: Partial<FocusSettings>, now = Date.now()): Promise<FocusSnapshot> {
  const r = await withTimer(user, now, async ({ settings, timer, tx }) => {
    const next = parseFocusSettings({ ...settings, ...patch }, settings);
    await tx.update(users).set({ focusSettings: next }).where(eq(users.id, user.id));
    const t =
      timer && !timer.startedAt && timer.mode === "pomo"
        ? { ...timer, minutes: timer.phase === "focus" ? next.focusMinutes : timer.phase === "short" ? next.shortBreakMinutes : next.longBreakMinutes }
        : timer;
    return { timer: t, settings: next };
  });
  return r.focus;
}

/** Je focusrecords, nieuwste eerst (`before`: ouder dan dit moment, om verder te bladeren). */
export async function listFocusRecords(user: CurrentUser, opts: { before?: string; limit?: number } = {}): Promise<{ records: FocusRecord[]; more: boolean }> {
  const limit = Math.min(200, Math.max(1, opts.limit ?? 40));
  const rows = await db
    .select({
      id: focusSessions.id,
      startedAt: focusSessions.startedAt,
      endedAt: focusSessions.endedAt,
      seconds: focusSessions.seconds,
      pomos: focusSessions.pomos,
      mode: focusSessions.mode,
      pageId: focusSessions.pageId,
      pageTitle: pages.title,
    })
    .from(focusSessions)
    .leftJoin(pages, eq(pages.id, focusSessions.pageId))
    .where(and(eq(focusSessions.userId, user.id), opts.before ? lt(focusSessions.startedAt, new Date(opts.before)) : undefined))
    .orderBy(desc(focusSessions.startedAt))
    .limit(limit + 1);
  return {
    more: rows.length > limit,
    records: rows.slice(0, limit).map((r) => ({
      id: r.id,
      startedAt: r.startedAt.toISOString(),
      endedAt: r.endedAt.toISOString(),
      seconds: r.seconds,
      pomos: r.pomos,
      mode: r.mode === "stopwatch" ? "stopwatch" : "pomo",
      pageId: r.pageId,
      pageTitle: r.pageId ? r.pageTitle || "Naamloos" : null,
    })),
  };
}

export async function deleteFocusRecord(user: CurrentUser, id: string) {
  const r = await db.delete(focusSessions).where(and(eq(focusSessions.id, id), eq(focusSessions.userId, user.id))).returning({ id: focusSessions.id });
  if (!r.length) throw new AccessError("Dit focusrecord bestaat niet (meer).");
  return { ok: true };
}

const hhmm = (d: Date) => localParts(d).time;

/**
 * Een focusrecord achteraf toevoegen (vergeten de timer te starten). Van 5 minuten tot 12 uur, niet in de toekomst,
 * en niet over een ander record of de focus die nu loopt heen. Een pomo-record krijgt een pomo per 25 minuten.
 */
export async function addFocusRecord(
  user: CurrentUser,
  input: { startedAt: string; endedAt: string; mode?: FocusMode; pageId?: string | null },
  now = Date.now(),
): Promise<{ record: FocusRecord; focus: FocusSnapshot }> {
  const start = Date.parse(input.startedAt);
  const end = Date.parse(input.endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new AccessError("Kies een begin- en eindtijd.");
  const seconds = Math.round((end - start) / 1000);
  if (seconds < MIN_RECORD_SECONDS) throw new AccessError("Een focusrecord duurt minstens 5 minuten (en het einde ligt na het begin).");
  if (seconds > MANUAL_MAX_HOURS * 3600) throw new AccessError(`Een focusrecord duurt hoogstens ${MANUAL_MAX_HOURS} uur.`);
  if (end > now + 60_000) throw new AccessError("Een focusrecord kan niet in de toekomst liggen.");
  const mode: FocusMode = input.mode ?? "pomo";
  await checkPage(user, input.pageId);
  const id = await db.transaction(async (tx) => {
    // Slot op de gebruiker, zodat twee keer tegelijk toevoegen niet allebei door de controle komt.
    const [me] = await tx.select({ settings: users.focusSettings, timer: users.focusTimer }).from(users).where(eq(users.id, user.id)).for("update");
    // Eerst afronden wat al voorbij is (een focus die afliep terwijl niemand keek): die staat dan als record in de
    // controle hieronder, en geldt niet langer als "de focus die nu loopt".
    const before = parseTimer(me?.timer);
    const timer = await settle(tx, user.id, parseFocusSettings(me?.settings), before, now);
    if (JSON.stringify(timer) !== JSON.stringify(before)) await tx.update(users).set({ focusTimer: timer }).where(eq(users.id, user.id));
    const [clash] = await tx
      .select({ startedAt: focusSessions.startedAt, endedAt: focusSessions.endedAt })
      .from(focusSessions)
      .where(and(eq(focusSessions.userId, user.id), lt(focusSessions.startedAt, new Date(end)), gt(focusSessions.endedAt, new Date(start))))
      .orderBy(asc(focusSessions.startedAt))
      .limit(1);
    if (clash) throw new AccessError(`Dit overlapt met een focusrecord van ${hhmm(clash.startedAt)} tot ${hhmm(clash.endedAt)} (${localParts(clash.startedAt).day}).`);
    if (timer && isRunning(timer) && timer.phase === "focus" && end > Date.parse(timer.startedAt) && start < now)
      throw new AccessError(`Dit overlapt met de focus die nu loopt (sinds ${hhmm(new Date(timer.startedAt))}).`);
    const [row] = await tx
      .insert(focusSessions)
      .values({ userId: user.id, startedAt: new Date(start), endedAt: new Date(end), seconds, pomos: manualPomos(seconds / 60, mode), mode, pageId: input.pageId ?? null })
      .returning({ id: focusSessions.id });
    return row.id;
  });
  const task = await taskOf(input.pageId ?? null);
  const record: FocusRecord = {
    id,
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(end).toISOString(),
    seconds,
    pomos: manualPomos(seconds / 60, mode),
    mode,
    pageId: task?.id ?? null,
    pageTitle: task?.title ?? null,
  };
  return { record, focus: await getFocus(user, now) };
}

/** Records voor de grafieken: alles wat begon op de dagen `from` tot `to` (Nederlandse tijd, ruim genomen). */
export async function focusChartRecords(user: CurrentUser, from: string, to: string): Promise<ChartRecord[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to <= from) throw new AccessError("Kies een geldige periode.");
  // Een dag speling aan beide kanten: de browser deelt in naar zijn eigen klok.
  const rows = await db
    .select({ startedAt: focusSessions.startedAt, endedAt: focusSessions.endedAt, seconds: focusSessions.seconds, pomos: focusSessions.pomos, pageId: focusSessions.pageId, pageTitle: pages.title })
    .from(focusSessions)
    .leftJoin(pages, eq(pages.id, focusSessions.pageId))
    .where(and(eq(focusSessions.userId, user.id), sql`${focusSessions.startedAt} >= ${from}::date - interval '1 day'`, sql`${focusSessions.startedAt} < ${to}::date + interval '1 day'`))
    .orderBy(asc(focusSessions.startedAt))
    .limit(5000);
  const lists = await listsOf([...new Set(rows.map((r) => r.pageId).filter((x): x is string => Boolean(x)))]);
  return rows.map((r) => ({
    startedAt: r.startedAt.toISOString(),
    endedAt: r.endedAt.toISOString(),
    seconds: r.seconds,
    pomos: r.pomos,
    pageId: r.pageId,
    pageTitle: r.pageId ? r.pageTitle || "Naamloos" : null,
    list: r.pageId ? (lists.get(r.pageId) ?? null) : null,
  }));
}

/**
 * De lijst van elke taak, voor "per lijst": in een notitiedatabase de lijst (het keuzeveld, met kleur; zonder lijst
 * Postvak In), anders de database zelf (To Do, Kalender en taken, een bord). Alleen taken die je hebt gekoppeld; daar
 * had je toegang toe.
 */
async function listsOf(pageIds: string[]): Promise<Map<string, { key: string; name: string; color: Color | null }>> {
  const out = new Map<string, { key: string; name: string; color: Color | null }>();
  if (!pageIds.length) return out;
  const rows = await db.select({ id: pages.id, parentId: pages.parentId, props: pages.props }).from(pages).where(inArray(pages.id, pageIds));
  const parentIds = [...new Set(rows.map((r) => r.parentId).filter((x): x is string => Boolean(x)))];
  const parents = parentIds.length
    ? await db.select({ id: pages.id, title: pages.title, kind: pages.kind, dbSchema: pages.dbSchema }).from(pages).where(inArray(pages.id, parentIds))
    : [];
  const byId = new Map(parents.map((p) => [p.id, p]));
  for (const r of rows) {
    const parent = r.parentId ? byId.get(r.parentId) : undefined;
    if (!parent || parent.kind !== "database") {
      out.set(r.id, { key: "pagina", name: "Pagina's", color: null });
      continue;
    }
    const parsed = dbSchemaSchema.safeParse(parent.dbSchema);
    const listProp = parsed.success && (isNotesDatabase(parent.title) || parsed.data.views.some((v) => v.type === "ticktick")) ? noteListProperty(parsed.data, notesViewOf(parsed.data)) : null;
    if (listProp) {
      const value = (r.props as Record<string, unknown> | null)?.[listProp.id];
      const opt = listProp.options?.find((o) => o.id === value);
      out.set(r.id, opt ? { key: `${parent.id}:${opt.id}`, name: opt.name || "Naamloos", color: opt.color } : { key: `${parent.id}:inbox`, name: "Postvak In", color: null });
    } else out.set(r.id, { key: parent.id, name: parent.title || "Naamloze database", color: null });
  }
  return out;
}

/** Nederlandse dag en uur van een moment (voor de statistieken op de server: API en MCP). */
const dutchParts = (ms: number) => {
  const p = localParts(new Date(ms));
  return { day: p.day, hour: Number(p.time.slice(0, 2)) };
};

/** Statistieken voor een week, maand of jaar rond een dag (standaard vandaag), zoals de grafieken op /focus. */
export async function focusStatistics(user: CurrentUser, range: ChartRange, day?: string) {
  const anchor = day ?? localParts(new Date()).day;
  const period = chartPeriod(range, anchor);
  const records = await focusChartRecords(user, period.from, period.to);
  return { range, period, ...focusChart(records, range, period, dutchParts) };
}
