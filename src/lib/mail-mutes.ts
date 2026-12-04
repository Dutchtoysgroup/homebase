import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { mailMutes, pages } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { can } from "./permissions";

/**
 * "Geen mails meer over dit bord" (R53). Geldt voor deadlinemails over items van deze database; meldingen in Homebase
 * blijven gewoon komen.
 */
export async function setBoardMailMuted(user: CurrentUser, databaseId: string, muted: boolean) {
  if (!user.active) throw new AccessError();
  const access = await getPageAccess(user, databaseId);
  if (access.page.kind !== "database") throw new AccessError("Dit is geen bord of database.");
  if (!can.read(access.level)) throw new AccessError("Je hebt geen toegang tot dit bord.");
  if (muted) await db.insert(mailMutes).values({ userId: user.id, databaseId }).onConflictDoNothing();
  else await db.delete(mailMutes).where(and(eq(mailMutes.userId, user.id), eq(mailMutes.databaseId, databaseId)));
  return { databaseId, title: access.page.title, muted };
}

/** De borden waar je geen deadlinemails meer over krijgt (voor Instellingen). */
export async function listMutedBoards(user: CurrentUser) {
  return db
    .select({ id: pages.id, title: pages.title })
    .from(mailMutes)
    .innerJoin(pages, eq(pages.id, mailMutes.databaseId))
    .where(and(eq(mailMutes.userId, user.id), isNull(pages.deletedAt)))
    .orderBy(asc(pages.title));
}

export async function isBoardMailMuted(user: CurrentUser, databaseId: string) {
  const r = await db.query.mailMutes.findFirst({ where: and(eq(mailMutes.userId, user.id), eq(mailMutes.databaseId, databaseId)) });
  return Boolean(r);
}
