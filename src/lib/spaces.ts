import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, spaceMembers, spaces, users } from "@/db/schema";
import { AccessError, getSpaceAccess, type CurrentUser } from "./access";
import { can, type GrantLevel } from "./permissions";

/**
 * Gedeelde ruimtes (teamruimtes) die iedereen zelf kan maken.
 * Wie een ruimte maakt krijgt volledige toegang en kan collega's toevoegen, hun rechten wijzigen en ze weer
 * verwijderen. Er blijft altijd minstens één lid met volledige toegang, zodat een ruimte nooit onbeheerd raakt.
 */

async function log(actor: CurrentUser, action: string, extra: Partial<typeof auditLog.$inferInsert> = {}) {
  await db.insert(auditLog).values({ actorId: actor.id, action, ...extra });
}

function cleanName(name: string) {
  const clean = name.trim().slice(0, 80);
  if (!clean) throw new AccessError("Geef de ruimte een naam.");
  return clean;
}

export async function createSharedSpace(actor: CurrentUser, name: string) {
  if (!actor.active) throw new AccessError();
  const clean = cleanName(name);
  const space = await db.transaction(async (tx) => {
    const [s] = await tx.insert(spaces).values({ kind: "team", name: clean }).returning();
    await tx.insert(spaceMembers).values({ spaceId: s.id, userId: actor.id, level: "full" });
    return s;
  });
  await log(actor, "teamruimte.gemaakt", { spaceId: space.id, details: { name: clean } });
  return space;
}

/** Een gedeelde ruimte met zijn leden. Leden mogen meekijken wie erin zit; beheerders ook. */
export async function getSharedSpace(actor: CurrentUser, spaceId: string) {
  const access = await getSpaceAccess(actor, spaceId);
  if (access.space.kind !== "team") throw new AccessError("Dit is geen gedeelde ruimte.");
  if (!can.read(access.level)) throw new AccessError("Je bent geen lid van deze ruimte.");
  const members = await db
    .select({ id: users.id, name: users.name, email: users.email, level: spaceMembers.level })
    .from(spaceMembers)
    .innerJoin(users, eq(users.id, spaceMembers.userId))
    .where(eq(spaceMembers.spaceId, spaceId))
    .orderBy(asc(users.name));
  return { space: access.space, level: access.level, canManage: can.manage(access.level), members };
}

async function requireManager(actor: CurrentUser, spaceId: string) {
  const access = await getSpaceAccess(actor, spaceId);
  if (access.space.kind !== "team") throw new AccessError("Dit is geen gedeelde ruimte.");
  if (!can.manage(access.level)) throw new AccessError("Alleen leden met volledige toegang mogen de ruimte beheren.");
  return access;
}

export async function renameSharedSpace(actor: CurrentUser, spaceId: string, name: string) {
  await requireManager(actor, spaceId);
  const clean = cleanName(name);
  await db.update(spaces).set({ name: clean }).where(eq(spaces.id, spaceId));
  await log(actor, "teamruimte.hernoemd", { spaceId, details: { name: clean } });
}

/** Lid toevoegen of rechten wijzigen (`level`), of verwijderen (`null`). */
export async function setSharedSpaceMember(actor: CurrentUser, spaceId: string, userId: string, level: GrantLevel | null) {
  await requireManager(actor, spaceId);
  const person = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { id: true, active: true } });
  if (!person) throw new AccessError("Deze collega bestaat niet.");
  if (level !== null && !person.active) throw new AccessError("Dit account staat uit.");
  const wasMember = await db.query.spaceMembers.findFirst({ where: and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)) });

  await db.transaction(async (tx) => {
    if (level === null) {
      await tx.delete(spaceMembers).where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)));
    } else {
      await tx
        .insert(spaceMembers)
        .values({ spaceId, userId, level })
        .onConflictDoUpdate({ target: [spaceMembers.spaceId, spaceMembers.userId], set: { level } });
    }
    const managers = await tx
      .select({ userId: spaceMembers.userId })
      .from(spaceMembers)
      .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.level, "full")));
    if (!managers.length) throw new AccessError("Er moet minstens één lid met volledige toegang overblijven.");
  });
  await log(actor, "teamruimte.lid", { spaceId, subjectUserId: userId, details: { level } });
  if (level !== null && !wasMember) {
    const { notify } = await import("./notifications");
    await notify({ userIds: [userId], actor, kind: "space", spaceId, details: { level } });
  }
}
