import "server-only";
import { and, count, eq, gte, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { feedback, itemActivity, pages, userActivityDays, users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { addDays } from "./db-model";
import { dayInNl, fillWeeks, lastWeeks, USAGE_WEEKS, usageEnabled } from "./usage-model";

/**
 * Gebruik meten (R4): wordt Homebase gebruikt? Voor beheerders, als aantallen per week: actieve collega's, borden
 * die bijgewerkt worden en feedback die nog open staat. Per collega alleen de laatste dag dat die actief was (zoals
 * Laatst ingelogd); niet wat iemand deed of bekeek.
 */

const KEEP_DAYS = 400;
/** Per proces: wie we vandaag al genoteerd hebben, zodat een paginabezoek geen extra schrijfactie kost. */
const seen = new Map<string, string>();
let prunedOn = "";

/** Noteer dat iemand vandaag actief was (app of API). Faalt stil: meten mag nooit een pagina laten mislukken. */
export async function recordActive(userId: string, via: "app" | "api"): Promise<void> {
  if (!usageEnabled()) return;
  const day = dayInNl();
  const key = `${userId}:${via}`;
  if (seen.get(key) === day) return;
  seen.set(key, day);
  if (seen.size > 5000) seen.clear();
  try {
    await db.insert(userActivityDays).values({ userId, day, via }).onConflictDoNothing();
    if (prunedOn !== day) {
      prunedOn = day;
      await db.delete(userActivityDays).where(sql`${userActivityDays.day} < ${addDays(day, -KEEP_DAYS)}`);
    }
  } catch (e) {
    seen.delete(key);
    console.error("Gebruik noteren mislukt:", e instanceof Error ? e.message : e);
  }
}

/** Alleen voor tests: het geheugen van recordActive legen. */
export function forgetRecorded() {
  seen.clear();
}

const isBoardSql = sql`${pages.kind} = 'database' and ${pages.dbSchema} -> 'board' is not null`;

export async function usageStatistics(actor: CurrentUser, opts: { today?: string } = {}) {
  if (!actor.isAdmin || !actor.active) throw new AccessError("Alleen beheerders mogen dit.");
  if (!usageEnabled()) throw new AccessError("Gebruik meten staat uit.");
  const today = opts.today ?? dayInNl();
  const weeks = lastWeeks(today, USAGE_WEEKS);
  const from = weeks[0]!;

  const dayWeek = sql<string>`to_char(date_trunc('week', ${userActivityDays.day}), 'YYYY-MM-DD')`;
  const actWeek = sql<string>`to_char(date_trunc('week', ${itemActivity.at} at time zone 'Europe/Amsterdam'), 'YYYY-MM-DD')`;
  const fbWeek = sql<string>`to_char(date_trunc('week', ${feedback.createdAt} at time zone 'Europe/Amsterdam'), 'YYYY-MM-DD')`;
  const since = sql`${from}::date at time zone 'Europe/Amsterdam'`;

  const activeBy = (via?: "app" | "api") =>
    db
      .select({ week: dayWeek, n: sql<number>`count(distinct ${userActivityDays.userId})::int` })
      .from(userActivityDays)
      .where(and(gte(userActivityDays.day, from), via ? eq(userActivityDays.via, via) : undefined))
      .groupBy(dayWeek);

  const [active, activeApp, activeApi, boardsUpdated, itemChanges, feedbackNew, [boards], [people], [open], [failed], [resolved], lastActive] = await Promise.all([
    activeBy(),
    activeBy("app"),
    activeBy("api"),
    db
      .select({ week: actWeek, n: sql<number>`count(distinct ${itemActivity.databaseId})::int` })
      .from(itemActivity)
      .innerJoin(pages, eq(pages.id, itemActivity.databaseId))
      .where(and(sql`${itemActivity.at} >= ${since}`, isBoardSql))
      .groupBy(actWeek),
    db
      .select({ week: actWeek, n: sql<number>`count(*)::int` })
      .from(itemActivity)
      .innerJoin(pages, eq(pages.id, itemActivity.databaseId))
      .where(and(sql`${itemActivity.at} >= ${since}`, isBoardSql))
      .groupBy(actWeek),
    db.select({ week: fbWeek, n: sql<number>`count(*)::int` }).from(feedback).where(sql`${feedback.createdAt} >= ${since}`).groupBy(fbWeek),
    db.select({ n: count() }).from(pages).where(and(isBoardSql, isNull(pages.deletedAt), isNull(pages.archivedAt))),
    db.select({ n: count() }).from(users).where(eq(users.active, true)),
    db.select({ n: count() }).from(feedback).where(and(eq(feedback.status, "sent"), isNull(feedback.resolvedAt))),
    db.select({ n: count() }).from(feedback).where(eq(feedback.status, "failed")),
    db
      .select({ n: count() })
      .from(feedback)
      .where(and(isNotNull(feedback.resolvedAt), sql`${feedback.resolvedAt} >= ${addDays(today, -28)}::date`)),
    db
      .select({ userId: userActivityDays.userId, day: sql<string>`to_char(max(${userActivityDays.day}), 'YYYY-MM-DD')` })
      .from(userActivityDays)
      .groupBy(userActivityDays.userId),
  ]);

  return {
    weeks: fillWeeks(weeks, { active, activeApp, activeApi, boardsUpdated, itemChanges, feedbackNew }),
    activeUsers: people?.n ?? 0,
    boards: boards?.n ?? 0,
    feedback: { open: open?.n ?? 0, failed: failed?.n ?? 0, resolvedLast4Weeks: resolved?.n ?? 0 },
    /** Laatste dag dat iemand actief was, per gebruiker-id. */
    lastActive: Object.fromEntries(lastActive.map((r) => [r.userId, r.day])) as Record<string, string>,
  };
}
