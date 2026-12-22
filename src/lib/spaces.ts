import "server-only";
import { rowArchivedSql } from "./archive-sql";
import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, pages, rowAssignees, spaceMembers, spaces, users } from "@/db/schema";
import { AccessError, getSpaceAccess, type CurrentUser } from "./access";
import { can, type GrantLevel } from "./permissions";
import { DEADLINE_MAIL_DAYS } from "./digest-model";
import { t } from "./teksten";

/**
 * Gedeelde ruimtes: de teams. Alleen een beheerder maakt een team (besluit 21); wie nog geen team heeft, vraagt erom
 * (src/lib/team-verzoek.ts). Wie een ruimte maakt krijgt volledige toegang en kan collega's toevoegen, hun rechten wijzigen en ze weer
 * verwijderen. Er blijft altijd minstens één lid met volledige toegang, zodat een ruimte nooit onbeheerd raakt.
 * Leden met volledige toegang kunnen de ruimte hernoemen, een icoon geven en naar de prullenbak verplaatsen (met al
 * zijn pagina's); terugzetten kan 30 dagen lang. Beheerders krijgen hier niets extra's: een ruimte waar je niet voor
 * bent uitgenodigd, zie en beheer je niet (regel 5 in permissions.ts).
 */

async function log(actor: CurrentUser, action: string, extra: Partial<typeof auditLog.$inferInsert> = {}) {
  await db.insert(auditLog).values({ actorId: actor.id, action, ...extra });
}

function cleanName(name: string) {
  const clean = name.trim().slice(0, 80);
  if (!clean) throw new AccessError("Geef de ruimte een naam.");
  return clean;
}

/** Een nieuw team. De controle staat hier, zodat het scherm, de serveractie, de API en de MCP dezelfde hebben. */
export async function createSharedSpace(actor: CurrentUser, name: string) {
  if (!actor.active) throw new AccessError();
  if (!actor.isAdmin) throw new AccessError(t("teamMaken.alleenBeheer"));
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
  if (access.space.kind !== "team") throw new AccessError("Dit is geen team.");
  if (!can.read(access.level)) throw new AccessError("Je bent geen lid van deze ruimte.");
  const members = await db
    .select({ id: users.id, name: users.name, email: users.email, level: spaceMembers.level, role: spaceMembers.role })
    .from(spaceMembers)
    .innerJoin(users, eq(users.id, spaceMembers.userId))
    .where(eq(spaceMembers.spaceId, spaceId))
    .orderBy(asc(users.name));
  const isLead = members.some((m) => m.id === actor.id && m.role === "lead");
  return { space: access.space, level: access.level, canManage: can.manage(access.level), isLead, members };
}

async function requireManager(actor: CurrentUser, spaceId: string) {
  const access = await getSpaceAccess(actor, spaceId);
  if (access.space.kind !== "team") throw new AccessError("Dit is geen team.");
  if (!can.manage(access.level)) throw new AccessError("Alleen leden met volledige toegang mogen de ruimte beheren.");
  return access;
}

/** Mag deze gebruiker een (verwijderde) teamruimte beheren? Werkt ook als de ruimte in de prullenbak staat. */
async function mayManageTeamSpace(actor: CurrentUser, spaceId: string) {
  if (!actor.active) return false;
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
  // Terugzetten herkent de actie aan de milliseconde. Een net daarvoor los
  // verwijderde pagina mag dus ook bij een snelle tweede actie niet meekomen.
  await db.execute(sql`
    WITH ruimte AS (
      UPDATE ${spaces}
      SET deleted_by = ${actor.id}, deleted_at = greatest(
        ${new Date().toISOString()}::timestamptz,
        (SELECT date_trunc('milliseconds', max(deleted_at)) + interval '1 millisecond'
         FROM ${pages} WHERE space_id = ${spaceId} AND deleted_at IS NOT NULL)
      )
      WHERE id = ${spaceId} AND deleted_at IS NULL
      RETURNING id, deleted_at
    )
    UPDATE ${pages} p SET deleted_at = r.deleted_at, deleted_by = ${actor.id}
    FROM ruimte r WHERE p.space_id = r.id AND p.deleted_at IS NULL
  `);
  await log(actor, "teamruimte.verwijderd", { spaceId, details: { name: space.name } });
}

/** Teamruimte terugzetten, met precies de pagina's die samen met de ruimte zijn verwijderd. */
export async function restoreSharedSpace(actor: CurrentUser, spaceId: string) {
  const space = await db.query.spaces.findFirst({ where: eq(spaces.id, spaceId) });
  if (space?.kind !== "team") throw new AccessError("Dit is geen team.");
  if (!(await mayManageTeamSpace(actor, spaceId))) throw new AccessError("Alleen leden met volledige toegang mogen de ruimte terugzetten.");
  const at = space.deletedAt;
  if (!at) return;
  await db.transaction(async (tx) => {
    await tx.update(pages).set({ deletedAt: null, deletedBy: null }).where(and(eq(pages.spaceId, spaceId), eq(pages.deletedAt, at)));
    await tx.update(spaces).set({ deletedAt: null, deletedBy: null }).where(eq(spaces.id, spaceId));
  });
  await log(actor, "teamruimte.teruggezet", { spaceId, details: { name: space.name } });
}

/** Teamruimtes in de prullenbak die ik mag terugzetten (als lid met volledige toegang). */
export async function listTrashedSpaces(actor: CurrentUser) {
  if (!actor.active) return [];
  return db
    .select({
      id: spaces.id,
      name: spaces.name,
      icon: spaces.icon,
      deletedAt: spaces.deletedAt,
      pageCount: sql<number>`(select count(*)::int from ${pages} p where p.space_id = "spaces"."id" and p.deleted_at = "spaces"."deleted_at" and p.kind <> 'row')`,
    })
    .from(spaces)
    .innerJoin(spaceMembers, and(
      eq(spaceMembers.spaceId, spaces.id),
      eq(spaceMembers.userId, actor.id),
      eq(spaceMembers.level, "full"),
    ))
    .where(and(eq(spaces.kind, "team"), isNotNull(spaces.deletedAt)))
    .orderBy(desc(spaces.deletedAt));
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
      // Een teamlead heeft altijd volledige toegang; minder rechten = geen teamlead meer.
      if (level !== "full") await tx.update(spaceMembers).set({ role: "member" }).where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)));
    }
    const managers = await tx
      .select({ userId: spaceMembers.userId })
      .from(spaceMembers)
      .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.level, "full")));
    if (!managers.length) throw new AccessError("Er moet minstens één lid met volledige toegang overblijven.");
  });
  await log(actor, "teamruimte.lid", { spaceId, subjectUserId: userId, details: { level } });
  if (level !== null && !wasMember) {
    await (await import("./team-verzoek")).naLidWorden(actor, spaceId, userId, level);
  }
}

/**
 * Teams met rollen (R52). Een team is een gedeelde ruimte; een lid kan teamlead zijn. Een teamlead heeft altijd
 * volledige toegang tot de ruimte (en kan dus sjablonen, formulieren en borden beheren) en mag het open werk van een
 * lid overdragen aan een ander lid, bijvoorbeeld bij een vertrek. Een team mag meer dan één teamlead hebben.
 */
export async function setTeamLead(actor: CurrentUser, spaceId: string, userId: string, lead: boolean) {
  await requireManager(actor, spaceId);
  const member = await db.query.spaceMembers.findFirst({ where: and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)) });
  if (!member) throw new AccessError("Deze collega is geen lid van de ruimte. Voeg hem eerst toe.");
  await db
    .update(spaceMembers)
    .set(lead ? { role: "lead", level: "full" } : { role: "member" })
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)));
  await log(actor, "teamruimte.teamlead", { spaceId, subjectUserId: userId, details: { lead } });
}

/**
 * Het open werk van een lid overdragen aan een ander lid: in elk item (en subitem) van deze ruimte waarin `fromUserId`
 * in een personenkolom staat, komt `toUserId` op zijn plek. Werk dat klaar of gesloten is, blijft zoals het is (dan
 * klopt de geschiedenis). Zoekt via de werkindex. Alleen voor teamleads en leden met volledige toegang.
 */
export async function transferTeamWork(actor: CurrentUser, spaceId: string, fromUserId: string, toUserId: string) {
  // Besluit 13: alle overgedragen items samen één bulkactie in het activiteitenlog.
  const { withActivityBatch } = await import("./activity-batch");
  return withActivityBatch(() => transferTeamWorkNow(actor, spaceId, fromUserId, toUserId));
}

async function transferTeamWorkNow(actor: CurrentUser, spaceId: string, fromUserId: string, toUserId: string) {
  await requireManager(actor, spaceId);
  if (fromUserId === toUserId) throw new AccessError("Kies een andere collega om het werk aan over te dragen.");
  const to = await db
    .select({ active: users.active })
    .from(spaceMembers)
    .innerJoin(users, eq(users.id, spaceMembers.userId))
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, toUserId)));
  if (!to.length) throw new AccessError("Wie het werk overneemt, moet lid zijn van de ruimte.");
  if (!to[0].active) throw new AccessError("Het account van deze collega staat uit.");

  const { dbSchemaSchema } = await import("./db-validation");
  const { firstOfType, isFinishedGroup, isSubitemRow, schemaForLevel, statusGroupOf } = await import("./db-model");
  const { updateRow } = await import("./databases");
  const rows = await db.execute<{ id: string; props: Record<string, unknown> | null; db_schema: unknown; archived: boolean }>(sql`
    SELECT r.id, r.props, d.db_schema, (d.archived_at IS NOT NULL OR ${rowArchivedSql("r", "d")}) AS archived
    FROM ${pages} r
    JOIN ${pages} d ON d.id = r.parent_id AND d.kind = 'database' AND d.deleted_at IS NULL
    WHERE r.space_id = ${spaceId} AND r.kind = 'row' AND r.deleted_at IS NULL
      AND r.id IN (SELECT a.row_id FROM ${rowAssignees} a WHERE a.user_id = ${fromUserId})`);
  let moved = 0;
  let skipped = 0;
  for (const r of rows) {
    const parsed = dbSchemaSchema.safeParse(r.db_schema);
    if (!parsed.success) continue;
    const props = (r.props ?? {}) as Record<string, never>;
    const schema = schemaForLevel(parsed.data, isSubitemRow(parsed.data, props));
    const status = firstOfType(schema, "status");
    // Gearchiveerd werk (1.64) blijft net als afgerond werk zoals het is.
    if (r.archived || (status && isFinishedGroup(statusGroupOf(status, props[status.id] ?? null)))) {
      skipped++;
      continue;
    }
    const patch: Record<string, string[]> = {};
    for (const p of parsed.data.properties) {
      if (p.type !== "person") continue;
      const ids = Array.isArray(props[p.id]) ? (props[p.id] as string[]) : [];
      if (!ids.includes(fromUserId)) continue;
      patch[p.id] = [...new Set(ids.map((x) => (x === fromUserId ? toUserId : x)))];
    }
    if (!Object.keys(patch).length) continue;
    await updateRow(actor, r.id, { props: patch });
    moved++;
  }
  await log(actor, "teamruimte.werk_overgedragen", { spaceId, subjectUserId: fromUserId, details: { to: toUserId, moved, skipped } });
  return { moved, skipped };
}

/**
 * De standaard voor deadlinemails van dit team (R53): krijgen eigenaren van items een mail, en hoeveel dagen vooraf
 * de eerste. Op de dag zelf altijd. Iedereen kan in Instellingen zelf afwijken. Alleen voor teamleads en leden met
 * volledige toegang.
 */
export async function setTeamDeadlineMail(actor: CurrentUser, spaceId: string, input: { on?: boolean; days?: number }) {
  const access = await requireManager(actor, spaceId);
  const set: { deadlineMail?: boolean; deadlineMailDays?: number } = {};
  if (input.on !== undefined) set.deadlineMail = input.on;
  if (input.days !== undefined) {
    if (!(DEADLINE_MAIL_DAYS as readonly number[]).includes(input.days)) throw new AccessError(`Kies ${DEADLINE_MAIL_DAYS.join(", ")} dagen.`);
    set.deadlineMailDays = input.days;
  }
  if (Object.keys(set).length) {
    await db.update(spaces).set(set).where(eq(spaces.id, spaceId));
    await log(actor, "teamruimte.deadlinemails", { spaceId, details: set });
  }
  return { on: set.deadlineMail ?? access.space.deadlineMail, days: set.deadlineMailDays ?? access.space.deadlineMailDays };
}
