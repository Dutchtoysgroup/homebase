import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { appSettings, spaceMembers, spaces } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";

/**
 * Wat we van een nieuw account bijhouden (besluit 39 tot en met 41), in `app_settings` onder `nieuw:<user-id>`: of de
 * startstappen er al staan, welke startpakketten er al waren, en hoe ver de rondleiding op Mijn werk is. De regel wordt
 * alleen gemaakt op het moment dat een account ontstaat. Accounts van daarvoor hebben er geen, en merken dus niets van
 * het startpakket, de neutrale start of de rondleiding.
 */

const KEY = (userId: string) => `nieuw:${userId}`;

/** Zo lang ben je nieuw: daarna geen startpakket meer als je bij een team komt, en geen rondleiding meer. */
export const NIEUW_DAGEN = 30;

export const RONDLEIDING_STAPPEN = ["todo", "bord", "telefoon"] as const;
export type RondleidingStap = (typeof RONDLEIDING_STAPPEN)[number];

const schema = z.object({
  sinds: z.string(),
  /** De startstappen (de checklist van beheer) staan er al. */
  checklist: z.boolean().default(false),
  /** Teams waarvan het startpakket al is toegepast. */
  pakketten: z.array(z.string()).default([]),
  /** To-do's die Homebase maakte: die tellen niet als "je eerste eigen to-do". */
  gemaakt: z.array(z.string()).default([]),
  /** Pagina's die Homebase klaarzette en die je nog niet opende: die staan niet bij Recent (zie recentPages). */
  paginas: z.array(z.string()).default([]),
  klaar: z.array(z.enum(RONDLEIDING_STAPPEN)).default([]),
  weg: z.boolean().default(false),
});
export type NieuwAccount = z.infer<typeof schema>;

const lees = (value: unknown): NieuwAccount | null => {
  const p = schema.safeParse(value);
  return p.success ? p.data : null;
};

/** Alleen aanroepen bij het maken van een account. */
export async function beginNieuwAccount(userId: string) {
  await db.insert(appSettings).values({ key: KEY(userId), value: schema.parse({ sinds: new Date().toISOString() }) }).onConflictDoNothing();
}

export async function nieuwAccount(userId: string): Promise<NieuwAccount | null> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, KEY(userId)));
  return lees(row?.value);
}

export const isNogNieuw = (n: NieuwAccount, nu = Date.now()) => nu - new Date(n.sinds).getTime() < NIEUW_DAGEN * 86_400_000;

/**
 * Wijzigen met de rij op slot. Geeft `wijzig` null terug, dan verandert er niets en is de uitkomst false: zo claimt
 * precies één aanroep iets, ook als er twee tegelijk komen.
 */
export async function wijzigNieuw(userId: string, wijzig: (n: NieuwAccount) => NieuwAccount | null): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, KEY(userId))).for("update");
    const nu = lees(row?.value);
    const next = nu && wijzig(nu);
    if (!next) return false;
    await tx.update(appSettings).set({ value: next, updatedAt: new Date() }).where(eq(appSettings.key, KEY(userId)));
    return true;
  });
}

/** Homebase zette een pagina klaar. Voor een account van daarvoor gebeurt er niets. */
export const paginaKlaargezet = (userId: string, pageId: string) => wijzigNieuw(userId, (n) => ({ ...n, paginas: [...n.paginas, pageId] }));

/** Je opende hem zelf: vanaf nu telt hij mee bij Recent. */
export const paginaGeopend = (userId: string, pageId: string) => wijzigNieuw(userId, (n) => (n.paginas.includes(pageId) ? { ...n, paginas: n.paginas.filter((p) => p !== pageId) } : null));

// --- De rondleiding op Mijn werk (NC-8, NC-10) --------------------------------------------------------------------

export interface Rondleiding {
  klaar: RondleidingStap[];
  /** To-do's die er al stonden: met een andere erbij is stap 1 klaar. */
  gemaakt: string[];
  /** Waar stap 2 heen gaat: het eerste bord van je team, of het team zelf als er nog geen bord is. */
  team: { naam: string; href: string } | null;
}

/** De drie doe-stappen, zolang je nieuw bent, ze niet alle drie klaar zijn en je ze niet wegklikte. Anders null. */
export async function rondleidingVoor(user: Pick<CurrentUser, "id">): Promise<Rondleiding | null> {
  const n = await nieuwAccount(user.id);
  if (!n || n.weg || !isNogNieuw(n) || RONDLEIDING_STAPPEN.every((s) => n.klaar.includes(s))) return null;
  // Het bord dat in de zijbalk bovenaan staat; een team met een bord gaat voor een team zonder.
  const [team] = await db
    .select({ id: spaces.id, naam: spaces.name, bord: sql<string | null>`b.id` })
    .from(spaceMembers)
    .innerJoin(spaces, and(eq(spaces.id, spaceMembers.spaceId), eq(spaces.kind, "team"), isNull(spaces.deletedAt)))
    .leftJoin(
      sql`LATERAL (SELECT p.id FROM pages p WHERE p.space_id = ${spaces.id} AND p.kind = 'database' AND p.deleted_at IS NULL AND p.archived_at IS NULL
          AND p.db_schema -> 'board' IS NOT NULL ORDER BY p.position, p.created_at LIMIT 1) b`,
      sql`true`,
    )
    .where(eq(spaceMembers.userId, user.id))
    .orderBy(sql`(b.id IS NULL)`, spaces.name)
    .limit(1);
  return { klaar: n.klaar, gemaakt: n.gemaakt, team: team ? { naam: team.naam, href: team.bord ? `/p/${team.bord}` : `/ruimte/${team.id}` } : null };
}

/** Een stap is gedaan. Voor wie geen rondleiding heeft, gebeurt er niets. */
export async function rondleidingStap(user: CurrentUser, stap: RondleidingStap): Promise<void> {
  if (!user.active) throw new AccessError();
  await wijzigNieuw(user.id, (n) => (n.klaar.includes(stap) ? null : { ...n, klaar: [...n.klaar, stap] }));
}

/** Wegklikken, of (Ongedaan maken) terughalen. */
export async function rondleidingWeg(user: CurrentUser, weg: boolean): Promise<void> {
  if (!user.active) throw new AccessError();
  await wijzigNieuw(user.id, (n) => (n.weg === weg ? null : { ...n, weg }));
}
