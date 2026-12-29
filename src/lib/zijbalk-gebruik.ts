import "server-only";
import { and, asc, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages, pageVisits, spaceMembers, spacePins } from "@/db/schema";
import { AccessError, geenTeamSjabloon, getPageAccess, type CurrentUser } from "./access";

/**
 * Wat de zijbalk per team van jou onthoudt: welke teams je vastzette en wat je het laatst opende. Alles is van één
 * gebruiker en komt alleen in zijn eigen zijbalk terecht.
 */

/** Vaker dan dit schrijven we een bezoek aan dezelfde pagina niet op. */
const BEZOEK_MINUTEN = 30;
/** Zo lang heet iets van een collega nieuw, als je het nog niet opende. */
const NIEUW_DAGEN = 14;
const MAX_BEZOCHT = 300;

export interface ZijbalkGebruik {
  vasteTeams: string[];
  bezocht: string[];
  nieuw: string[];
}

export const LEEG_GEBRUIK: ZijbalkGebruik = { vasteTeams: [], bezocht: [], nieuw: [] };

/** `spaceIds`: de teams in de zijbalk van deze gebruiker (dus al op rechten gekozen). */
export async function zijbalkGebruik(userId: string, spaceIds: string[]): Promise<ZijbalkGebruik> {
  const [vast, bezocht, nieuw] = await Promise.all([
    vasteTeams(userId),
    db.select({ id: pageVisits.pageId }).from(pageVisits).where(eq(pageVisits.userId, userId)).orderBy(desc(pageVisits.visitedAt)).limit(MAX_BEZOCHT),
    spaceIds.length
      ? db
          .select({ id: pages.id })
          .from(pages)
          .where(and(
            inArray(pages.spaceId, spaceIds),
            isNull(pages.deletedAt),
            ne(pages.kind, "row"),
            geenTeamSjabloon,
            ne(pages.createdBy, userId),
            gt(pages.createdAt, sql`now() - make_interval(days => ${NIEUW_DAGEN})`),
            // Wat er al was voordat Homebase dit voor jou begon te onthouden, is niet nieuw: anders is de eerste dag alles nieuw.
            sql`${pages.createdAt} > (SELECT min(v.visited_at) FROM ${pageVisits} v WHERE v.user_id = ${userId}::uuid)`,
            sql`NOT EXISTS (SELECT 1 FROM ${pageVisits} v WHERE v.user_id = ${userId}::uuid AND v.page_id = ${pages.id})`,
          ))
      : [],
  ]);
  return { vasteTeams: vast, bezocht: bezocht.map((r) => r.id), nieuw: nieuw.map((r) => r.id) };
}

export async function vasteTeams(userId: string): Promise<string[]> {
  const rows = await db.select({ id: spacePins.spaceId }).from(spacePins).where(eq(spacePins.userId, userId)).orderBy(asc(spacePins.createdAt));
  return rows.map((r) => r.id);
}

/** Een team bovenaan je eigen zijbalk zetten of losmaken. Alleen voor teams waar je lid van bent. */
export async function zetTeamVast(user: CurrentUser, spaceId: string, vast: boolean): Promise<void> {
  if (!vast) {
    await db.delete(spacePins).where(and(eq(spacePins.userId, user.id), eq(spacePins.spaceId, spaceId)));
    return;
  }
  const lid = await db.query.spaceMembers.findFirst({ where: and(eq(spaceMembers.userId, user.id), eq(spaceMembers.spaceId, spaceId)) });
  if (!lid) throw new AccessError("Je bent geen lid van dit team.");
  await db.insert(spacePins).values({ userId: user.id, spaceId }).onConflictDoNothing();
}

/** Je opende een bord of pagina. Een item telt voor het bord waar het op staat. */
export async function noteerBezoek(user: CurrentUser, pageId: string): Promise<void> {
  const { page } = await getPageAccess(user, pageId);
  const id = page.kind === "row" ? page.parentId : page.id;
  if (!id) return;
  await db
    .insert(pageVisits)
    .values({ userId: user.id, pageId: id })
    .onConflictDoUpdate({
      target: [pageVisits.userId, pageVisits.pageId],
      set: { visitedAt: sql`now()` },
      setWhere: sql`${pageVisits.visitedAt} < now() - make_interval(mins => ${BEZOEK_MINUTEN})`,
    });
}
