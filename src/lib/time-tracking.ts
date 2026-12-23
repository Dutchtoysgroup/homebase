import "server-only";
import { and, asc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages, timeEntries } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { can } from "./permissions";
import { addDays } from "./db-model";
import { localParts } from "./automation-model";
import { maakBon, uitBon } from "./herstel";
import { t } from "./teksten";

/**
 * Een dag en tijd in Nederlandse tijd als moment, los van de tijdzone van de server (op Azure UTC). Zo begint de week
 * om middernacht in Nederland en staat tijd die je achteraf invult om 9:00 Nederlandse tijd.
 */
export function dutchMoment(day: string, time: string): Date {
  const guess = Date.parse(`${day}T${time}:00Z`);
  const p = localParts(new Date(guess));
  const shown = Date.parse(`${p.day}T${p.time}:00Z`);
  return new Date(guess - (shown - guess));
}

/**
 * Urenregistratie (zoals Time Tracking in Monday). Een timer loopt per persoon en item; start je een nieuwe, dan stopt
 * de vorige. Tijd kun je ook achteraf invullen. Je ziet de totalen per item van iedereen, maar het weekoverzicht
 * (wie wanneer werkte) alleen van jezelf.
 */

export interface TimeTotals {
  /** Totaal aantal seconden op dit item, van iedereen (lopende timers van anderen tot nu), zonder jouw lopende timer. */
  seconds: number;
  /** Jouw lopende timer op dit item: sinds wanneer. */
  mine: string | null;
  /** Hoeveel anderen nu een timer hebben lopen op dit item. */
  others: number;
}

export async function timeTotals(user: CurrentUser, pageIds: string[]): Promise<Record<string, TimeTotals>> {
  if (!pageIds.length) return {};
  const rows = await db
    .select({
      pageId: timeEntries.pageId,
      seconds: sql<number>`coalesce(sum(extract(epoch from (coalesce(${timeEntries.endedAt}, now()) - ${timeEntries.startedAt}))) filter (where not (${timeEntries.endedAt} is null and ${timeEntries.userId} = ${user.id})), 0)::float`,
      mine: sql<string | null>`max(case when ${timeEntries.endedAt} is null and ${timeEntries.userId} = ${user.id} then ${timeEntries.startedAt} end)`,
      others: sql<number>`count(*) filter (where ${timeEntries.endedAt} is null and ${timeEntries.userId} <> ${user.id})::int`,
    })
    .from(timeEntries)
    .where(inArray(timeEntries.pageId, pageIds))
    .groupBy(timeEntries.pageId);
  return Object.fromEntries(
    rows.map((r) => [r.pageId, { seconds: Math.round(r.seconds), mine: r.mine ? new Date(r.mine).toISOString() : null, others: r.others }]),
  );
}

/** Zelfde totalen voor alle rijen van een database via een JOIN, zodat hij parallel met rowsOf kan draaien. */
export async function timeTotalsForDatabase(user: CurrentUser, databaseId: string): Promise<Record<string, TimeTotals>> {
  const rows = await db
    .select({
      pageId: timeEntries.pageId,
      seconds: sql<number>`coalesce(sum(extract(epoch from (coalesce(${timeEntries.endedAt}, now()) - ${timeEntries.startedAt}))) filter (where not (${timeEntries.endedAt} is null and ${timeEntries.userId} = ${user.id})), 0)::float`,
      mine: sql<string | null>`max(case when ${timeEntries.endedAt} is null and ${timeEntries.userId} = ${user.id} then ${timeEntries.startedAt} end)`,
      others: sql<number>`count(*) filter (where ${timeEntries.endedAt} is null and ${timeEntries.userId} <> ${user.id})::int`,
    })
    .from(timeEntries)
    .innerJoin(pages, eq(pages.id, timeEntries.pageId))
    .where(and(eq(pages.parentId, databaseId), eq(pages.kind, "row"), isNull(pages.deletedAt)))
    .groupBy(timeEntries.pageId);
  return Object.fromEntries(
    rows.map((r) => [r.pageId, { seconds: Math.round(r.seconds), mine: r.mine ? new Date(r.mine).toISOString() : null, others: r.others }]),
  );
}

async function requireRowEdit(user: CurrentUser, pageId: string) {
  const access = await getPageAccess(user, pageId);
  if (access.page.kind !== "row") throw new AccessError("Tijd houd je bij op een item.");
  if (!can.edit(access.level) || access.page.deletedAt) throw new AccessError("Je mag dit item niet bewerken.");
  return access;
}

/** Timer starten op een item. Een andere lopende timer van jou stopt eerst. */
export async function startTimer(user: CurrentUser, pageId: string, now = new Date()) {
  await requireRowEdit(user, pageId);
  await db.transaction(async (tx) => {
    await tx.update(timeEntries).set({ endedAt: now }).where(and(eq(timeEntries.userId, user.id), isNull(timeEntries.endedAt)));
    await tx.insert(timeEntries).values({ pageId, userId: user.id, startedAt: now });
  });
  return { running: true, since: now.toISOString() };
}

export async function stopTimer(user: CurrentUser, pageId?: string, now = new Date()) {
  const stopped = await db
    .update(timeEntries)
    .set({ endedAt: now })
    .where(and(eq(timeEntries.userId, user.id), isNull(timeEntries.endedAt), pageId ? eq(timeEntries.pageId, pageId) : undefined))
    .returning({ id: timeEntries.id, startedAt: timeEntries.startedAt });
  // Een timer van minder dan een halve minuut (per ongeluk geklikt) bewaren we niet.
  const tiny = stopped.filter((s) => now.getTime() - s.startedAt.getTime() < 30_000).map((s) => s.id);
  if (tiny.length) await db.delete(timeEntries).where(inArray(timeEntries.id, tiny));
  return { stopped: stopped.length - tiny.length };
}

/** Tijd achteraf invullen: zoveel minuten op die dag. */
export async function logTime(user: CurrentUser, pageId: string, input: { minutes: number; day: string; note?: string | null }) {
  await requireRowEdit(user, pageId);
  if (!Number.isFinite(input.minutes) || input.minutes <= 0 || input.minutes > 24 * 60) throw new AccessError("Vul tussen 1 minuut en 24 uur in.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.day)) throw new AccessError("Kies een dag.");
  const start = dutchMoment(input.day, "09:00");
  const end = new Date(start.getTime() + Math.round(input.minutes) * 60_000);
  const [e] = await db.insert(timeEntries).values({ pageId, userId: user.id, startedAt: start, endedAt: end, note: input.note?.slice(0, 300) || null }).returning({ id: timeEntries.id });
  return e;
}

export async function deleteEntry(user: CurrentUser, entryId: string) {
  const r = await db.delete(timeEntries).where(and(eq(timeEntries.id, entryId), eq(timeEntries.userId, user.id))).returning();
  if (!r.length) throw new AccessError("Je kunt alleen je eigen tijd weghalen.");
  // Afgeronde tijd gaat terug via logTime (undo-steps.ts); een timer die nog liep, via een herstelbon.
  return { bon: r[0]!.endedAt ? null : maakBon(user, "timer", r[0]) };
}

/** Een weggehaalde timer die nog liep, weer laten lopen vanaf hetzelfde begin (Ongedaan maken). */
export async function restoreRunningTimer(user: CurrentUser, wat: unknown) {
  const entry = uitBon(timeEntries, wat);
  if (entry.userId !== user.id) throw new AccessError();
  await requireRowEdit(user, entry.pageId);
  await db.transaction(async (tx) => {
    const [loopt] = await tx.select({ id: timeEntries.id }).from(timeEntries).where(and(eq(timeEntries.userId, user.id), isNull(timeEntries.endedAt))).limit(1);
    if (loopt && loopt.id !== entry.id) throw new AccessError(t("herstel.timerLoopt"));
    await tx.insert(timeEntries).values(entry).onConflictDoNothing();
  });
}

export interface WeekEntry {
  id: string;
  pageId: string;
  title: string;
  databaseId: string | null;
  databaseTitle: string;
  day: string;
  startedAt: string;
  endedAt: string | null;
  seconds: number;
  note: string | null;
}

/** Jouw uren van een week (maandag `weekStart` t/m zondag), per registratie. */
export async function myWeek(user: CurrentUser, weekStart: string, now = new Date()): Promise<{ entries: WeekEntry[]; totalSeconds: number; perDay: Record<string, number> }> {
  const from = dutchMoment(weekStart, "00:00");
  const to = dutchMoment(addDays(weekStart, 7), "00:00");
  const db2 = db
    .select({
      id: timeEntries.id,
      pageId: timeEntries.pageId,
      title: pages.title,
      parentId: pages.parentId,
      startedAt: timeEntries.startedAt,
      endedAt: timeEntries.endedAt,
      note: timeEntries.note,
    })
    .from(timeEntries)
    .innerJoin(pages, eq(pages.id, timeEntries.pageId))
    .where(and(eq(timeEntries.userId, user.id), gte(timeEntries.startedAt, from), lt(timeEntries.startedAt, to)))
    .orderBy(asc(timeEntries.startedAt));
  const rows = await db2;
  const parentIds = [...new Set(rows.map((r) => r.parentId).filter((x): x is string => Boolean(x)))];
  const parents = parentIds.length ? await db.select({ id: pages.id, title: pages.title }).from(pages).where(inArray(pages.id, parentIds)) : [];
  const parentTitle = new Map(parents.map((p) => [p.id, p.title || "Naamloos bord"]));
  const local = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
  const entries: WeekEntry[] = rows.map((r) => ({
    id: r.id,
    pageId: r.pageId,
    title: r.title || "Naamloos",
    databaseId: r.parentId,
    databaseTitle: (r.parentId && parentTitle.get(r.parentId)) || "",
    day: local(r.startedAt),
    startedAt: r.startedAt.toISOString(),
    endedAt: r.endedAt?.toISOString() ?? null,
    seconds: Math.round(((r.endedAt ?? now).getTime() - r.startedAt.getTime()) / 1000),
    note: r.note,
  }));
  const perDay: Record<string, number> = {};
  for (const e of entries) perDay[e.day] = (perDay[e.day] ?? 0) + e.seconds;
  return { entries, totalSeconds: entries.reduce((s, e) => s + e.seconds, 0), perDay };
}

/** Jouw lopende timer, waar dan ook (voor de balk bovenaan). */
export async function runningTimer(user: CurrentUser) {
  const [r] = await db
    .select({ pageId: timeEntries.pageId, startedAt: timeEntries.startedAt, title: pages.title })
    .from(timeEntries)
    .innerJoin(pages, eq(pages.id, timeEntries.pageId))
    .where(and(eq(timeEntries.userId, user.id), isNull(timeEntries.endedAt)))
    .limit(1);
  return r ? { pageId: r.pageId, title: r.title || "Naamloos", since: r.startedAt.toISOString() } : null;
}

/**
 * Uren als CSV (puntkomma's, zoals Excel in Nederland verwacht). Tekst die met =, +, -, @, een tab of een regeleinde
 * begint, krijgt een ' ervoor: anders maakt Excel er een formule van (een itemtitel kan van een collega komen).
 */
export function weekCsv(entries: WeekEntry[]): string {
  const q = (s: string) => `"${(/^[=+\-@\t\r\n]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  const lines = ["Datum;Item;Database;Minuten;Notitie"];
  for (const e of entries) lines.push([e.day, q(e.title), q(e.databaseTitle), Math.round(e.seconds / 60), q(e.note ?? "")].join(";"));
  return lines.join("\r\n");
}
