import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, pages, spaceMembers, spaces, users } from "@/db/schema";
import { AccessError, ensurePrivateSpace, getSpaceAccess, type CurrentUser } from "./access";
import { can, type GrantLevel } from "./permissions";
import { createSharedSpace, setSharedSpaceMember } from "./spaces";

function requireAdmin(user: CurrentUser) {
  if (!user.isAdmin || !user.active) throw new AccessError("Alleen beheerders mogen dit.");
}

async function log(actor: CurrentUser, action: string, extra: Partial<typeof auditLog.$inferInsert> = {}) {
  await db.insert(auditLog).values({ actorId: actor.id, action, ...extra });
}

export async function adminOverview(actor: CurrentUser) {
  requireAdmin(actor);
  const people = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      isAdmin: users.isAdmin,
      active: users.active,
      isTest: users.isTest,
    })
    .from(users)
    .orderBy(asc(users.name));

  // Alleen teamruimtes waar de beheerder zelf lid van is: een ruimte waar je niet voor bent uitgenodigd, blijft ook
  // voor beheerders dicht. Wie geen volledige toegang heeft, ziet de leden maar beheert ze niet (canManage).
  const teams = await db
    .select({
      id: spaces.id,
      name: spaces.name,
      icon: spaces.icon,
      level: spaceMembers.level,
      members: sql<{ id: string; name: string; level: GrantLevel }[]>`coalesce((
        select json_agg(json_build_object('id', u.id, 'name', u.name, 'level', m.level) order by u.name)
        from space_members m join users u on u.id = m.user_id where m.space_id = "spaces"."id"), '[]')`,
    })
    .from(spaces)
    .innerJoin(spaceMembers, and(eq(spaceMembers.spaceId, spaces.id), eq(spaceMembers.userId, actor.id)))
    .where(and(eq(spaces.kind, "team"), isNull(spaces.deletedAt)))
    .orderBy(asc(spaces.name));

  const recentLog = await db
    .select({
      id: auditLog.id,
      at: auditLog.at,
      action: auditLog.action,
      actorName: users.name,
      pageId: auditLog.pageId,
      pageTitle: pages.title,
      subjectUserId: auditLog.subjectUserId,
      details: auditLog.details,
    })
    .from(auditLog)
    .innerJoin(users, eq(users.id, auditLog.actorId))
    .leftJoin(pages, eq(pages.id, auditLog.pageId))
    .orderBy(desc(auditLog.at))
    .limit(100);

  return { people, teams: teams.map(({ level, ...t }) => ({ ...t, canManage: can.manage(level), canEdit: can.edit(level) })), recentLog };
}

export async function setUserActive(actor: CurrentUser, userId: string, active: boolean) {
  requireAdmin(actor);
  if (userId === actor.id && !active) throw new AccessError("Je kunt jezelf niet uitzetten.");
  await db.update(users).set({ active }).where(eq(users.id, userId));
  await log(actor, active ? "gebruiker.aangezet" : "gebruiker.uitgezet", { subjectUserId: userId });
}

/** Teamruimte maken vanuit Beheer. De beheerder wordt lid met volledige toegang, net als bij elke andere ruimte. */
export async function createTeamSpace(actor: CurrentUser, name: string) {
  requireAdmin(actor);
  return createSharedSpace(actor, name);
}

/** Lid toevoegen of wijzigen vanuit Beheer: alleen in ruimtes waar de beheerder zelf volledige toegang heeft. */
export async function setTeamMember(actor: CurrentUser, spaceId: string, userId: string, level: GrantLevel | null) {
  requireAdmin(actor);
  await setSharedSpaceMember(actor, spaceId, userId, level);
}

