import "server-only";
import { cache } from "react";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";

/**
 * Afwezig zijn (R39): een "afwezig tot"-dag per persoon, met eventueel een vervanger. Het personenveld toont
 * "afwezig tot 15 dec", en deadlinemails over items gaan dan ook naar de vervanger (src/lib/digest.ts).
 */

/** Vandaag in Nederland, als JJJJ-MM-DD. */
const todayNl = sql`(now() AT TIME ZONE 'Europe/Amsterdam')::date`;

/** "afwezig tot" alleen als die dag nog niet voorbij is; anders null. */
export const awayUntilNow = sql<string | null>`CASE WHEN ${users.awayUntil} >= ${todayNl} THEN ${users.awayUntil}::text END`;

/** Actieve collega's voor een personenveld, met hun afwezigheid. */
export function activePeople() {
  return db.select({ id: users.id, name: users.name, awayUntil: awayUntilNow }).from(users).where(eq(users.active, true)).orderBy(asc(users.name));
}

/** Zelfde als activePeople, maar binnen één serverweergave maar één keer opgevraagd. */
export const activePeopleCached = cache(activePeople);

export type Away = { awayUntil: string | null; standIn: { id: string; name: string } | null };

export async function getAway(user: CurrentUser): Promise<Away> {
  const [row] = await db.select({ awayUntil: awayUntilNow, standInId: users.standInId }).from(users).where(eq(users.id, user.id));
  if (!row) throw new AccessError("Dit account bestaat niet.");
  let standIn: Away["standIn"] = null;
  if (row.standInId) {
    const [s] = await db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, row.standInId), eq(users.active, true)));
    standIn = s ?? null;
  }
  return { awayUntil: row.awayUntil, standIn };
}

/** Zet je afwezigheid. awayUntil null = weer aanwezig (de vervanger blijft bewaard voor de volgende keer). */
export async function setAway(user: CurrentUser, input: { awayUntil?: string | null; standInId?: string | null }): Promise<Away> {
  if (!user.active) throw new AccessError();
  const set: { awayUntil?: string | null; standInId?: string | null; awayStartedAt?: ReturnType<typeof sql> } = {};
  if (input.awayUntil !== undefined) {
    if (input.awayUntil !== null && !/^\d{4}-\d{2}-\d{2}$/.test(input.awayUntil)) throw new AccessError("Kies een geldige datum.");
    set.awayUntil = input.awayUntil;
    // Verlengen houdt het oorspronkelijke vertrekmoment. Bij terugkeer blijft het staan tot "Bijgelezen".
    if (input.awayUntil) {
      set.awayStartedAt = sql`case when ${input.awayUntil}::date >= ${todayNl}
        and (${awayUntilNow}) is null then now() else ${users.awayStartedAt} end`;
    }
  }
  if (input.standInId !== undefined) {
    if (input.standInId === user.id) throw new AccessError("Je kunt jezelf niet als vervanger kiezen.");
    if (input.standInId) {
      const [s] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, input.standInId), eq(users.active, true)));
      if (!s) throw new AccessError("Deze collega bestaat niet of is niet actief.");
    }
    set.standInId = input.standInId;
  }
  if (Object.keys(set).length) await db.update(users).set(set).where(eq(users.id, user.id));
  return getAway(user);
}
