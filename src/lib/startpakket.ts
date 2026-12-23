import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { appSettings, auditLog, pages, spaceMembers, spaces, users } from "@/db/schema";
import { AccessError, ensurePrivateSpace, type CurrentUser } from "./access";
import { API_BLOCKED_MESSAGE, viaApi } from "./api-scope";
import { localParts } from "./automation-model";
import { isNogNieuw, paginaKlaargezet, wijzigNieuw } from "./nieuw-account";
import { datumVan, MAX_DAG, standaardPakket, type Stap, type Startpakket } from "./startpakket-model";
import { t } from "./teksten";

/**
 * Startpakket per team (besluit 11, 23, 41): notitielijsten, een welkomstpagina en to-do's met een datum, voor wie als
 * nieuwe collega bij het team komt. In `app_settings` onder `startpakket:<team-id>`; zonder eigen versie geldt de
 * standaard bij de naam van het team. Een beheerder maakt de eerste versie, daarna past ook een teamlead van het team
 * hem aan. Alles wat het pakket maakt, komt in de eigen privé-ruimte van de nieuwe collega.
 */

export const startpakketSchema = z.object({
  aan: z.boolean(),
  lijsten: z.array(z.object({ naam: z.string().trim().min(1).max(60), soort: z.enum(["notities", "todo"]) })).max(20),
  welkom: z.object({ titel: z.string().trim().min(1).max(120), tekst: z.string().max(10_000) }).nullable(),
  stappen: z.array(z.object({ tekst: z.string().trim().min(1).max(200), dag: z.number().int().min(1).max(MAX_DAG) })).max(40),
}) satisfies z.ZodType<Startpakket>;

const KEY = (teamId: string) => `startpakket:${teamId}`;

async function team(teamId: string) {
  const s = await db.query.spaces.findFirst({ where: and(eq(spaces.id, teamId), eq(spaces.kind, "team"), isNull(spaces.deletedAt)) });
  if (!s) throw new AccessError(t("teamVerzoek.bestaatNiet"));
  if (s.apiBlocked && viaApi()) throw new AccessError(API_BLOCKED_MESSAGE);
  return s;
}

const isLead = async (userId: string, teamId: string) => {
  const [m] = await db.select({ role: spaceMembers.role }).from(spaceMembers).where(and(eq(spaceMembers.spaceId, teamId), eq(spaceMembers.userId, userId)));
  return m?.role === "lead";
};

async function lees(teamId: string, teamnaam: string): Promise<{ pakket: Startpakket; eigen: boolean }> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, KEY(teamId)));
  const p = startpakketSchema.safeParse(row?.value);
  return p.success ? { pakket: p.data, eigen: true } : { pakket: standaardPakket(teamnaam), eigen: false };
}

export interface StartpakketInfo {
  teamId: string;
  team: string;
  pakket: Startpakket;
  /** Is er een eigen versie, of geldt nog de standaard bij de naam? */
  eigen: boolean;
  /** Mag jij hem nu aanpassen? */
  magAanpassen: boolean;
}

/** Bekijken: beheerders en teamleads van dit team. */
export async function startpakketVan(actor: CurrentUser, teamId: string): Promise<StartpakketInfo> {
  const s = await team(teamId);
  if (!actor.active || !(actor.isAdmin || (await isLead(actor.id, teamId)))) throw new AccessError(t("startpakket.magNiet"));
  const { pakket, eigen } = await lees(teamId, s.name);
  return { teamId, team: s.name, pakket, eigen, magAanpassen: actor.isAdmin || eigen };
}

/** Aanpassen: een beheerder altijd, een teamlead van dit team zodra een beheerder de eerste versie maakte (besluit 23). */
export async function zetStartpakket(actor: CurrentUser, teamId: string, input: unknown): Promise<StartpakketInfo> {
  const nu = await startpakketVan(actor, teamId);
  if (!nu.magAanpassen) throw new AccessError(t("startpakket.eerstBeheer"));
  const value = startpakketSchema.parse(input);
  await db
    .insert(appSettings)
    .values({ key: KEY(teamId), value, updatedBy: actor.id })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actor.id, updatedAt: new Date() } });
  await db.insert(auditLog).values({ actorId: actor.id, action: "startpakket.aangepast", spaceId: teamId });
  return { ...nu, pakket: value, eigen: true };
}

/** Beheer: van alle teams. */
export async function alleStartpakketten(actor: CurrentUser): Promise<StartpakketInfo[]> {
  if (!actor.isAdmin || !actor.active) throw new AccessError(t("startpakket.magNiet"));
  const teams = await db.select({ id: spaces.id, name: spaces.name }).from(spaces).where(and(eq(spaces.kind, "team"), isNull(spaces.deletedAt))).orderBy(asc(spaces.name));
  return Promise.all(teams.map(async (s) => ({ teamId: s.id, team: s.name, ...(await lees(s.id, s.name)), magAanpassen: true })));
}

/**
 * Toepassen als iemand lid wordt. Alleen bij een nieuw account, en per team precies één keer: weg en weer terug geeft
 * niets nieuws. Bestaande collega's hebben geen `nieuw:`-regel en merken dus niets.
 */
export async function pasStartpakketToe(userId: string, teamId: string): Promise<boolean> {
  // Eerst claimen: twee keer tegelijk toevoegen geeft één pakket.
  if (!(await wijzigNieuw(userId, (n) => (!isNogNieuw(n) || n.pakketten.includes(teamId) ? null : { ...n, pakketten: [...n.pakketten, teamId] })))) return false;
  const s = await db.query.spaces.findFirst({ where: eq(spaces.id, teamId), columns: { name: true } });
  const { pakket } = await lees(teamId, s?.name ?? "");
  if (!pakket.aan) return false;
  const u = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!u?.active) return false;
  // Als de nieuwe collega zelf: het staat in zijn eigen privé-ruimte, met hem als maker.
  const wie: CurrentUser = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  if (pakket.lijsten.length) await maakLijsten(wie, pakket.lijsten);
  if (pakket.welkom) {
    const space = await ensurePrivateSpace(wie);
    const [page] = await db.insert(pages).values({ spaceId: space.id, title: pakket.welkom.titel, icon: "👋", createdBy: wie.id, updatedBy: wie.id }).returning({ id: pages.id });
    await paginaKlaargezet(wie.id, page.id);
    if (pakket.welkom.tekst.trim()) await (await import("./api/content")).writeContent(wie, page.id, { markdown: pakket.welkom.tekst, mode: "replace" });
  }
  await maakStappen(wie, pakket.stappen);
  return true;
}

/** Lijsten die er al zijn (zelf gemaakt, of uit het pakket van een ander team), blijven zoals ze zijn. */
async function maakLijsten(user: CurrentUser, lijsten: Startpakket["lijsten"]) {
  const { manageNoteLists } = await import("./notes");
  const kleuren = ["pink", "purple", "orange", "blue", "green", "yellow", "red", "brown"] as const;
  let i = 0;
  for (const l of lijsten) {
    await manageNoteLists(user, { action: "create_list", name: l.naam, type: l.soort === "todo" ? "task" : "note", color: kleuren[i++ % kleuren.length] }).catch((e) => {
      if (!(e instanceof AccessError)) throw e;
    });
  }
}

/**
 * De stappen als gewone to-do's in de eigen Notities, met een datum: zo staan ze in Mijn werk op de dag zelf. Een stap
 * die er al staat (bijvoorbeeld ook in de checklist van beheer), komt er niet nog een keer bij.
 */
export async function maakStappen(user: CurrentUser, stappen: Stap[]) {
  if (!stappen.length) return;
  const { notesDatabaseFor, quickAddTask } = await import("./notes");
  const { closureDays } = await import("./schedule");
  const databaseId = await notesDatabaseFor(user);
  const [al, sluiting] = await Promise.all([
    db.select({ title: pages.title }).from(pages).where(and(eq(pages.parentId, databaseId), eq(pages.kind, "row"), isNull(pages.deletedAt))),
    closureDays().catch(() => []),
  ]);
  const bekend = new Set(al.map((r) => r.title.trim().toLowerCase()));
  const cal = { workdays: true, closures: new Set(sluiting.map((d) => d.date)) };
  const vandaag = localParts(new Date()).day;
  const ids: string[] = [];
  // Van achter naar voren: Mijn werk zet binnen een dag het nieuwste bovenaan, zo staat stap 1 op de eerste plek.
  for (const s of [...stappen].reverse()) {
    if (bekend.has(s.tekst.trim().toLowerCase())) continue;
    bekend.add(s.tekst.trim().toLowerCase());
    ids.push((await quickAddTask(user, s.tekst, datumVan(vandaag, s.dag, cal))).id);
  }
  if (ids.length) await wijzigNieuw(user.id, (n) => ({ ...n, gemaakt: [...n.gemaakt, ...ids] }));
}
