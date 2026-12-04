import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { notifications, pageFollows, pages } from "@/db/schema";
import { AccessError, getPageAccess, pageAudience, type CurrentUser } from "./access";
import { isBoard } from "./board-model";
import { notify } from "./notifications";

/**
 * Volgen (zoals abonneren in Monday): wie een pagina of item volgt, krijgt een melding bij elke reactie en bij
 * wijzigingen in de velden. Lezen is genoeg om te volgen; wie de pagina niet meer kan openen, hoort er niets meer over.
 */

export async function setFollow(user: CurrentUser, pageId: string, on: boolean) {
  await getPageAccess(user, pageId);
  if (on) await db.insert(pageFollows).values({ pageId, userId: user.id, level: "all" }).onConflictDoUpdate({ target: [pageFollows.pageId, pageFollows.userId], set: { level: "all" } });
  else await db.delete(pageFollows).where(and(eq(pageFollows.pageId, pageId), eq(pageFollows.userId, user.id)));
  return { following: on };
}

export async function isFollowing(userId: string, pageId: string): Promise<boolean> {
  const [r] = await db.select({ p: pageFollows.pageId }).from(pageFollows).where(and(eq(pageFollows.pageId, pageId), eq(pageFollows.userId, userId), eq(pageFollows.level, "all")));
  return Boolean(r);
}

/**
 * Een bord volgen in drie standen (4.5): "all" = elke update en wijziging op elk item, "mentions" = alleen @ en
 * toewijzingen (de standaard, ook voor leden), "none" = niets over dit bord, behalve als iemand je persoonlijk met @
 * noemt.
 */
export const BOARD_FOLLOW_LEVELS = ["all", "mentions", "none"] as const;
export type BoardFollowLevel = (typeof BOARD_FOLLOW_LEVELS)[number];

export async function setBoardFollow(user: CurrentUser, boardId: string, level: BoardFollowLevel) {
  const access = await getPageAccess(user, boardId);
  if (access.page.kind !== "database" || !isBoard(access.page.dbSchema)) throw new AccessError("Alleen een bord kun je zo volgen.");
  if (level === "mentions") await db.delete(pageFollows).where(and(eq(pageFollows.pageId, boardId), eq(pageFollows.userId, user.id)));
  else await db.insert(pageFollows).values({ pageId: boardId, userId: user.id, level }).onConflictDoUpdate({ target: [pageFollows.pageId, pageFollows.userId], set: { level } });
  return { level };
}

export async function boardFollowLevel(userId: string, boardId: string): Promise<BoardFollowLevel> {
  const [r] = await db.select({ level: pageFollows.level }).from(pageFollows).where(and(eq(pageFollows.pageId, boardId), eq(pageFollows.userId, userId)));
  return r?.level === "all" || r?.level === "none" ? r.level : "mentions";
}

/**
 * Volgers die de pagina nu nog kunnen openen: wie de pagina (of het item) volgt, en bij een item ook wie het hele
 * bord op "Alles" volgt.
 */
export async function followersOf(pageId: string): Promise<string[]> {
  const rows = await db.execute<{ id: string }>(sql`
    SELECT f.user_id AS id FROM ${pageFollows} f
    WHERE f.level = 'all' AND (f.page_id = ${pageId} OR f.page_id = (SELECT p.parent_id FROM ${pages} p WHERE p.id = ${pageId} AND p.kind = 'row'))`);
  if (!rows.length) return [];
  const audience = await pageAudience(pageId);
  return [...new Set(rows.map((r) => r.id))].filter((id) => audience.has(id));
}

/** Wie dit bord (of het bord van dit item) op "Niets" heeft staan. */
export async function mutedOn(pageId: string, userIds: string[]): Promise<Set<string>> {
  if (!userIds.length) return new Set();
  const rows = await db.execute<{ id: string }>(sql`
    SELECT f.user_id AS id FROM ${pageFollows} f
    WHERE f.level = 'none' AND f.user_id IN (${sql.join(userIds.map((u) => sql`${u}::uuid`), sql`, `)})
      AND (f.page_id = ${pageId} OR f.page_id = (SELECT p.parent_id FROM ${pages} p WHERE p.id = ${pageId} AND p.kind = 'row'))`);
  return new Set(rows.map((r) => r.id));
}

/**
 * Melding aan volgers dat iets veranderde. Wie binnen tien minuten weer iets aanpast, geeft geen nieuwe melding
 * (iemand die een rij invult, wijzigt vaak meerdere velden achter elkaar).
 */
export async function notifyFollowersOfChange(actor: CurrentUser, pageId: string, fields: string[]) {
  try {
    const ids = (await followersOf(pageId)).filter((id) => id !== actor.id);
    if (!ids.length) return;
    const recent = await db
      .select({ userId: notifications.userId })
      .from(notifications)
      .where(and(eq(notifications.pageId, pageId), eq(notifications.kind, "change"), eq(notifications.actorId, actor.id), sql`${notifications.createdAt} > now() - interval '10 minutes'`));
    const skip = new Set(recent.map((r) => r.userId));
    await notify({ userIds: ids.filter((id) => !skip.has(id)), actor, kind: "change", pageId, details: { fields: fields.slice(0, 5) } });
  } catch (e) {
    console.error("Melding aan volgers mislukt", e);
  }
}
