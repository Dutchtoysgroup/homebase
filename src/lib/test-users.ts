import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, users, type User } from "@/db/schema";
import { AccessError, ensurePrivateSpace, NIEUW_ACCOUNT, type CurrentUser } from "./access";
import type { GrantLevel } from "./permissions";

/**
 * "Bekijk als testgebruiker" (regel 8 van de overstap naar inloggen met Microsoft, december 2026).
 *
 * Een beheerder maakt in Beheer een testgebruiker: een naam en rechten (beheerder of niet, en lidmaatschap van
 * teamruimtes), zonder login en zonder Microsoft-account. Met "Bekijk als" ziet hij Homebase met precies die rechten:
 * users.viewing_as_id van de beheerder wijst dan naar de testgebruiker, en requireUser (src/lib/session.ts) geeft
 * de testgebruiker terug in plaats van de beheerder. Een balk bovenin zegt wie je bekijkt, met "Terug naar mezelf".
 *
 * - Alleen beheerders. Wie geen beheerder meer is, kijkt meteen weer als zichzelf (session.ts controleert dat).
 * - Een testgebruiker kan nooit inloggen: geen entra_oid of marketing_id, een adres op .test (geen echt domein), en
 *   upsertUserFromLogin, de testlogin en de desktop-code slaan hem over.
 * - Elke wissel staat in het beheerlog. Schrijfacties in de tijd dat je als iemand kijkt mogen, maar elke serveractie
 *   komt in het beheerlog op naam van de beheerder (logViewAsAction).
 * - Het is per beheerder, niet per apparaat: kijk je als iemand, dan doe je dat op al je apparaten tot je teruggaat.
 *   De API en de MCP gaan niet via requireUser en blijven altijd van de beheerder zelf.
 */

export const TEST_EMAIL_DOMAIN = "homebase.test";

export type TestUserSummary = Pick<User, "id" | "name" | "email" | "isAdmin" | "active" | "createdAt">;

function requireAdmin(actor: CurrentUser) {
  if (!actor.isAdmin || !actor.active) throw new AccessError("Alleen beheerders mogen dit.");
}

async function log(actor: CurrentUser, action: string, subjectUserId: string, details?: Record<string, unknown>) {
  await db.insert(auditLog).values({ actorId: actor.id, action, subjectUserId, details: details ?? null });
}

export async function listTestUsers(actor: CurrentUser): Promise<TestUserSummary[]> {
  requireAdmin(actor);
  return db
    .select({ id: users.id, name: users.name, email: users.email, isAdmin: users.isAdmin, active: users.active, createdAt: users.createdAt })
    .from(users)
    .where(eq(users.isTest, true))
    .orderBy(asc(users.name));
}

/**
 * Maakt een testgebruiker met een privé-ruimte en werkplek, net als een nieuwe stagiair bij de eerste login.
 * Lid van teamruimtes worden kan alleen in ruimtes waar de beheerder zelf volledige toegang heeft (setTeamMember).
 */
export async function createTestUser(
  actor: CurrentUser,
  input: { name: string; isAdmin?: boolean; teams?: { spaceId: string; level: GrantLevel }[] },
): Promise<TestUserSummary> {
  requireAdmin(actor);
  const name = input.name.trim().slice(0, 80);
  if (!name) throw new AccessError("Geef de testgebruiker een naam.");
  const [user] = await db
    .insert(users)
    .values({
      email: `test-${randomUUID()}@${TEST_EMAIL_DOMAIN}`,
      name,
      isTest: true,
      isAdmin: input.isAdmin ?? false,
      // De privacymelding is voor echte mensen; de beheerder heeft hem zelf al gezien.
      privacyAcceptedAt: new Date(),
      ...NIEUW_ACCOUNT,
    })
    .returning();
  // Net als bij een echte eerste login: zo zie je met "Bekijk als" wat een nieuwe collega ziet.
  await (await import("./nieuw-account")).beginNieuwAccount(user.id);
  await ensurePrivateSpace(user);
  await (await import("./databases")).provisionWorkspace(user);
  await (await import("./api/content")).fillPendingTemplates(user).catch((e) => console.error("Sjablonen vullen mislukt", e));
  await (await import("./onboarding")).ensureOnboarding(user).catch((e) => console.error("Startstappen maken mislukt", e));
  const { setTeamMember } = await import("./admin");
  for (const t of input.teams ?? []) await setTeamMember(actor, t.spaceId, user.id, t.level);
  await log(actor, "testgebruiker.gemaakt", user.id, { isAdmin: user.isAdmin, teams: (input.teams ?? []).length });
  return { id: user.id, name: user.name, email: user.email, isAdmin: user.isAdmin, active: user.active, createdAt: user.createdAt };
}

/** Start "Bekijk als": vanaf nu ziet de beheerder Homebase als deze testgebruiker. */
export async function startViewAs(actor: CurrentUser, testUserId: string): Promise<void> {
  requireAdmin(actor);
  const target = await db.query.users.findFirst({ where: and(eq(users.id, testUserId), eq(users.isTest, true)) });
  if (!target) throw new AccessError("Je kunt alleen als een testgebruiker kijken.");
  if (!target.active) throw new AccessError("Deze testgebruiker staat uit.");
  await db.update(users).set({ viewingAsId: target.id }).where(eq(users.id, actor.id));
  await log(actor, "bekijkals.gestart", target.id);
}

/** Terug naar jezelf. Mag ook als je intussen geen beheerder meer bent. */
export async function stopViewAs(actor: Pick<CurrentUser, "id">): Promise<void> {
  const [row] = await db
    .select({ viewingAsId: users.viewingAsId })
    .from(users)
    .where(eq(users.id, actor.id));
  if (!row?.viewingAsId) return;
  await db.update(users).set({ viewingAsId: null }).where(eq(users.id, actor.id));
  await db.insert(auditLog).values({ actorId: actor.id, action: "bekijkals.gestopt", subjectUserId: row.viewingAsId });
}

/**
 * Als wie deze gebruiker kijkt: de testgebruiker, of null (geen beheerder, niets ingesteld, of de testgebruiker staat
 * uit of bestaat niet meer).
 */
export function viewTarget(real: Pick<User, "isAdmin" | "active" | "viewingAsId">, target: User | undefined): User | null {
  if (!real.isAdmin || !real.active || !real.viewingAsId) return null;
  if (!target || target.id !== real.viewingAsId || !target.isTest || !target.active) return null;
  return target;
}

/** Een serveractie terwijl een beheerder als een testgebruiker kijkt: in het beheerlog, op naam van de beheerder. */
export async function logViewAsAction(admin: Pick<CurrentUser, "id">, testUserId: string, actionId: string | null): Promise<void> {
  await db.insert(auditLog).values({
    actorId: admin.id,
    action: "bekijkals.actie",
    subjectUserId: testUserId,
    details: actionId ? { actie: actionId.slice(0, 80) } : null,
  });
}
