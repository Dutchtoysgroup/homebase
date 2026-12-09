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
      lastLoginAt: users.lastLoginAt,
      privateSpaceId: spaces.id,
      pageCount: sql<number>`(select count(*)::int from pages p where p.space_id = "spaces"."id" and p.deleted_at is null)`,
    })
    .from(users)
    .leftJoin(spaces, and(eq(spaces.ownerId, users.id), eq(spaces.kind, "private")))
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

/**
 * Overdragen bij vertrek (R81): alle pagina's uit de privé-ruimte van `fromUserId` komen onder één nieuwe pagina
 * "Werk van <naam>" in de gekozen ruimte: een teamruimte waar de beheerder mag bewerken, of diens eigen privé-ruimte.
 * Nooit in de privé-ruimte van een collega of een ruimte waar de beheerder niet in zit.
 * Optioneel wordt het account daarna uitgezet.
 */
export async function transferWork(
  actor: CurrentUser,
  args: { fromUserId: string; toSpaceId: string; deactivate: boolean },
) {
  requireAdmin(actor);
  const from = await db.query.users.findFirst({ where: eq(users.id, args.fromUserId) });
  if (!from) throw new AccessError("Deze gebruiker bestaat niet.");
  const source = await ensurePrivateSpace(from);
  const target = await db.query.spaces.findFirst({ where: eq(spaces.id, args.toSpaceId) });
  if (!target) throw new AccessError("Deze bestemming bestaat niet.");
  if (target.id === source.id) throw new AccessError("Kies een andere ruimte dan de eigen privé-ruimte.");
  // Alleen naar een plek waar de beheerder zelf mag bewerken: een teamruimte waar hij lid van is, of zijn eigen
  // privé-ruimte. getSpaceAccess weigert ook ruimtes in de prullenbak.
  if (!can.edit((await getSpaceAccess(actor, target.id)).level)) {
    throw new AccessError("Je kunt alleen overdragen naar je eigen privé-ruimte of een teamruimte waar je mag bewerken.");
  }

  const roots = await db
    .select({ id: pages.id })
    .from(pages)
    .where(and(eq(pages.spaceId, source.id), isNull(pages.parentId)));

  const moved = await db.transaction(async (tx) => {
    const [container] = await tx
      .insert(pages)
      .values({ spaceId: target.id, title: `Werk van ${from.name}`, createdBy: actor.id, updatedBy: actor.id, position: Date.now() })
      .returning();
    const all = await tx.select({ id: pages.id }).from(pages).where(eq(pages.spaceId, source.id));
    if (all.length) {
      await tx.update(pages).set({ spaceId: target.id }).where(inArray(pages.id, all.map((p) => p.id)));
    }
    if (roots.length) {
      await tx.update(pages).set({ parentId: container.id }).where(inArray(pages.id, roots.map((p) => p.id)));
    }
    if (args.deactivate) await tx.update(users).set({ active: false }).where(eq(users.id, from.id));
    return { containerId: container.id, count: all.length };
  });

  await log(actor, "werk.overgedragen", {
    pageId: moved.containerId,
    spaceId: target.id,
    subjectUserId: from.id,
    details: { pages: moved.count, deactivated: args.deactivate },
  });
  return moved;
}
