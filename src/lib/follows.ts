import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { notifications, pageFollows } from "@/db/schema";
import { getPageAccess, pageAudience, type CurrentUser } from "./access";
import { notify } from "./notifications";

/**
 * Volgen (zoals abonneren in Monday): wie een pagina of item volgt, krijgt een melding bij elke reactie en bij
 * wijzigingen in de velden. Lezen is genoeg om te volgen; wie de pagina niet meer kan openen, hoort er niets meer over.
 */

export async function setFollow(user: CurrentUser, pageId: string, on: boolean) {
  await getPageAccess(user, pageId);
  if (on) await db.insert(pageFollows).values({ pageId, userId: user.id }).onConflictDoNothing();
  else await db.delete(pageFollows).where(and(eq(pageFollows.pageId, pageId), eq(pageFollows.userId, user.id)));
  return { following: on };
}

export async function isFollowing(userId: string, pageId: string): Promise<boolean> {
  const [r] = await db.select({ p: pageFollows.pageId }).from(pageFollows).where(and(eq(pageFollows.pageId, pageId), eq(pageFollows.userId, userId)));
  return Boolean(r);
}

/** Volgers die de pagina nu nog kunnen openen. */
export async function followersOf(pageId: string): Promise<string[]> {
  const rows = await db.select({ id: pageFollows.userId }).from(pageFollows).where(eq(pageFollows.pageId, pageId));
  if (!rows.length) return [];
  const audience = await pageAudience(pageId);
  return rows.map((r) => r.id).filter((id) => audience.has(id));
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
