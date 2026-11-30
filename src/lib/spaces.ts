import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, pages, spaceMembers, spaces, users } from "@/db/schema";
import { AccessError, getSpaceAccess, type CurrentUser } from "./access";
import { can, type GrantLevel } from "./permissions";

/**
 * Gedeelde ruimtes (teamruimtes) die iedereen zelf kan maken.
 * Wie een ruimte maakt krijgt volledige toegang en kan collega's toevoegen, hun rechten wijzigen en ze weer
 * verwijderen. Er blijft altijd minstens één lid met volledige toegang, zodat een ruimte nooit onbeheerd raakt.
 * Leden met volledige toegang en beheerders kunnen de ruimte hernoemen, een icoon geven en naar de prullenbak
 * verplaatsen (met al zijn pagina's); terugzetten kan 30 dagen lang.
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
  const asAdmin = actor.isAdmin && actor.active;
  if (!can.read(access.level) && !asAdmin) throw new AccessError("Je bent geen lid van deze ruimte.");
  const members = await db
    .select({ id: users.id, name: users.name, email: users.email, level: spaceMembers.level })
    .from(spaceMembers)
    .innerJoin(users, eq(users.id, spaceMembers.userId))
    .where(eq(spaceMembers.spaceId, spaceId))
    .orderBy(asc(users.name));
  return { space: access.space, level: access.level, canManage: can.manage(access.level) || asAdmin, members };
}

async function requireManager(actor: CurrentUser, spaceId: string) {
  const access = await getSpaceAccess(actor, spaceId);
  if (access.space.kind !== "team") throw new AccessError("Dit is geen gedeelde ruimte.");
  // Beheerders mogen elke teamruimte beheren (vanuit Beheer), ook als ze er zelf geen lid van zijn.
  if (!can.manage(access.level) && !(actor.isAdmin && actor.active)) {
    throw new AccessError("Alleen leden met volledige toegang mogen de ruimte beheren.");
  }
  return access;
}

/** Mag deze gebruiker een (verwijderde) teamruimte beheren? Werkt ook als de ruimte in de prullenbak staat. */
async function mayManageTeamSpace(actor: CurrentUser, spaceId: string) {
  if (!actor.active) return false;
  if (actor.isAdmin) return true;
  const m = await db.query.spaceMembers.findFirst({ where: and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, actor.id)) });
  return m ? can.manage(m.level) : false;
}

/** Een emoji als icoon van de ruimte (in de zijbalk en het overzicht), of `null` om hem weg te halen. */
export async function setSharedSpaceIcon(actor: CurrentUser, spaceId: string, icon: string | null) {
  await requireManager(actor, spaceId);
  const clean = icon?.trim() || null;
  // Eén emoji (eventueel met huidskleur of samenvoeging): kort, en geen letters of cijfers.
  if (clean && (clean.length > 16 || /[\p{L}\p{N}<>]/u.test(clean))) throw new AccessError("Kies een emoji als icoon.");
  await db.update(spaces).set({ icon: clean }).where(eq(spaces.id, spaceId));
  await log(actor, "teamruimte.icoon", { spaceId, details: { icon: clean } });
}

/** Teamruimte met al zijn pagina's naar de prullenbak. Pagina's en ruimte krijgen hetzelfde tijdstip. */
export async function trashSharedSpace(actor: CurrentUser, spaceId: string) {
  const { space } = await requireManager(actor, spaceId);
  const at = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(pages)
      .set({ deletedAt: at, deletedBy: actor.id })
      .where(and(eq(pages.spaceId, spaceId), isNull(pages.deletedAt)));
    await tx.update(spaces).set({ deletedAt: at, deletedBy: actor.id }).where(eq(spaces.id, spaceId));
  });
  await log(actor, "teamruimte.verwijderd", { spaceId, details: { name: space.name } });
}

/** Teamruimte terugzetten, met precies de pagina's die samen met de ruimte zijn verwijderd. */
export async function restoreSharedSpace(actor: CurrentUser, spaceId: string) {
  const space = await db.query.spaces.findFirst({ where: eq(spaces.id, spaceId) });
  if (space?.kind !== "team") throw new AccessError("Dit is geen gedeelde ruimte.");
  if (!(await mayManageTeamSpace(actor, spaceId))) throw new AccessError("Alleen leden met volledige toegang mogen de ruimte terugzetten.");
  const at = space.deletedAt;
  if (!at) return;
  await db.transaction(async (tx) => {
    await tx.update(pages).set({ deletedAt: null, deletedBy: null }).where(and(eq(pages.spaceId, spaceId), eq(pages.deletedAt, at)));
    await tx.update(spaces).set({ deletedAt: null, deletedBy: null }).where(eq(spaces.id, spaceId));
  });
  await log(actor, "teamruimte.teruggezet", { spaceId, details: { name: space.name } });
}

/** Teamruimtes in de prullenbak die ik mag terugzetten (als lid met volledige toegang, of als beheerder). */
export async function listTrashedSpaces(actor: CurrentUser) {
  if (!actor.active) return [];
  const rows = await db
    .select({
      id: spaces.id,
      name: spaces.name,
      icon: spaces.icon,
      deletedAt: spaces.deletedAt,
      pageCount: sql<number>`(select count(*)::int from ${pages} p where p.space_id = "spaces"."id" and p.deleted_at = "spaces"."deleted_at" and p.kind <> 'row')`,
    })
    .from(spaces)
    .where(and(eq(spaces.kind, "team"), isNotNull(spaces.deletedAt)))
    .orderBy(desc(spaces.deletedAt));
  if (actor.isAdmin || !rows.length) return rows;
  const mine = await db
    .select({ spaceId: spaceMembers.spaceId, level: spaceMembers.level })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.userId, actor.id), inArray(spaceMembers.spaceId, rows.map((r) => r.id))));
  const managed = new Set(mine.filter((m) => can.manage(m.level)).map((m) => m.spaceId));
  return rows.filter((r) => managed.has(r.id));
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
