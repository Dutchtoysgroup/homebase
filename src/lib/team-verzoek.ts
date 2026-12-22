import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { appSettings, auditLog, notifications, spaceMembers, spaces, users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { viaApi } from "./api-scope";
import { t } from "./teksten";

/**
 * "Bij welk team hoor je?" (besluit 22, NC-3): wie nog in geen enkel team zit, vraagt om bij een team te horen. De
 * teamleads van dat team en de beheerders krijgen een melding met Goedkeuren en Afwijzen; goedkeuren maakt lid.
 *
 * Per persoon één verzoek, in `app_settings` onder `teamverzoek:<user-id>` (geen migratie). De rij gaat op slot bij
 * elke wijziging, dus twee keer klikken of twee teamleads tegelijk levert één beslissing op. Regels:
 * - je vraagt altijd voor jezelf, en alleen als je nog geen team hebt;
 * - beslissen mag een teamlead van dat team of een beheerder, nooit over het eigen verzoek (een beheerder komt dus ook
 *   zo niet in een team waar hij niet voor is uitgenodigd, regel 5 in permissions.ts).
 */

const KEY = (userId: string) => `teamverzoek:${userId}`;

export const VERZOEK_STATUS = ["open", "goedgekeurd", "afgewezen", "ingetrokken"] as const;
export type VerzoekStatus = (typeof VERZOEK_STATUS)[number];

const verzoekSchema = z.object({
  id: z.uuid(),
  teamId: z.uuid(),
  status: z.enum(VERZOEK_STATUS),
  gevraagdOp: z.string(),
  /** Wie besliste, en wanneer. */
  door: z.uuid().optional(),
  doorNaam: z.string().optional(),
  op: z.string().optional(),
});
type Opgeslagen = z.infer<typeof verzoekSchema>;

export interface MijnVerzoek {
  id: string;
  teamId: string;
  team: string;
  status: VerzoekStatus;
}

const lees = (value: unknown): Opgeslagen | null => {
  const p = verzoekSchema.safeParse(value);
  return p.success ? p.data : null;
};

const inTeam = async (userId: string) => {
  const [m] = await db
    .select({ id: spaces.id })
    .from(spaceMembers)
    .innerJoin(spaces, and(eq(spaces.id, spaceMembers.spaceId), eq(spaces.kind, "team"), isNull(spaces.deletedAt)))
    .where(eq(spaceMembers.userId, userId))
    .limit(1);
  return Boolean(m);
};

/**
 * Uit welke teams je kunt kiezen, en je lopende of laatste verzoek. Alleen wie nog geen team heeft, krijgt de lijst
 * (namen en iconen, verder niets); teams die voor de API zijn afgeschermd, staan er via de API niet in.
 */
export async function teamKeuze(user: CurrentUser): Promise<{ zonderTeam: boolean; teams: { id: string; name: string; icon: string | null }[]; verzoek: MijnVerzoek | null }> {
  if (!user.active) throw new AccessError();
  if (await inTeam(user.id)) return { zonderTeam: false, teams: [], verzoek: null };
  const [teams, [row]] = await Promise.all([
    db
      .select({ id: spaces.id, name: spaces.name, icon: spaces.icon })
      .from(spaces)
      .where(and(eq(spaces.kind, "team"), isNull(spaces.deletedAt), ...(viaApi() ? [eq(spaces.apiBlocked, false)] : [])))
      .orderBy(asc(spaces.name)),
    db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, KEY(user.id))),
  ]);
  const v = lees(row?.value);
  const team = v && teams.find((s) => s.id === v.teamId);
  return { zonderTeam: true, teams, verzoek: v && team ? { id: v.id, teamId: v.teamId, team: team.name, status: v.status } : null };
}

/** Vragen om bij een team te horen. Een openstaand verzoek aan een ander team vervalt; nog een keer hetzelfde doet niets. */
export async function vraagTeam(user: CurrentUser, teamId: string): Promise<MijnVerzoek> {
  if (!user.active) throw new AccessError();
  const team = await db.query.spaces.findFirst({ where: and(eq(spaces.id, teamId), eq(spaces.kind, "team"), isNull(spaces.deletedAt)), columns: { id: true, name: true, apiBlocked: true } });
  if (!team || (team.apiBlocked && viaApi())) throw new AccessError(t("teamVerzoek.bestaatNiet"));
  if (await inTeam(user.id)) throw new AccessError(t("teamVerzoek.alInTeam"));
  const nieuw: Opgeslagen = { id: randomUUID(), teamId, status: "open", gevraagdOp: new Date().toISOString() };
  const { verzoek, vervangen, gemaakt } = await db.transaction(async (tx) => {
    await tx.insert(appSettings).values({ key: KEY(user.id), value: {}, updatedBy: user.id }).onConflictDoNothing();
    const [row] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, KEY(user.id))).for("update");
    const oud = lees(row?.value);
    if (oud?.status === "open" && oud.teamId === teamId) return { verzoek: oud, vervangen: null, gemaakt: false };
    await tx.update(appSettings).set({ value: nieuw, updatedBy: user.id, updatedAt: new Date() }).where(eq(appSettings.key, KEY(user.id)));
    return { verzoek: nieuw, vervangen: oud?.status === "open" ? oud.id : null, gemaakt: true };
  });
  if (vervangen) await meldingenBij(vervangen, { status: "ingetrokken" });
  if (gemaakt) {
    // Eerder ingetrokken en nu opnieuw: de oude melding maakt plaats, zodat een teamlead er één ziet staan.
    await db
      .delete(notifications)
      .where(and(eq(notifications.kind, "teamRequest"), eq(notifications.actorId, user.id), eq(notifications.spaceId, teamId), sql`${notifications.details} ->> 'status' = 'ingetrokken'`));
    await db.insert(auditLog).values({ actorId: user.id, action: "teamverzoek.gevraagd", spaceId: teamId });
    const { leads, beheerders } = await beslissers(teamId);
    const { notify } = await import("./notifications");
    const details = { verzoek: verzoek.id, van: user.id, status: "open" };
    await notify({ userIds: leads, actor: user, kind: "teamRequest", spaceId: teamId, details: { ...details, lid: true } });
    await notify({ userIds: beheerders, actor: user, kind: "teamRequest", spaceId: teamId, details });
  }
  return { id: verzoek.id, teamId, team: team.name, status: verzoek.status };
}

/** Wie er over een verzoek voor dit team beslist: de teamleads, en de beheerders die geen teamlead zijn. */
async function beslissers(teamId: string): Promise<{ leads: string[]; beheerders: string[] }> {
  const [leads, beheer] = await Promise.all([
    db
      .select({ id: users.id })
      .from(spaceMembers)
      .innerJoin(users, eq(users.id, spaceMembers.userId))
      .where(and(eq(spaceMembers.spaceId, teamId), eq(spaceMembers.role, "lead"), eq(users.active, true))),
    db.select({ id: users.id }).from(users).where(and(eq(users.isAdmin, true), eq(users.active, true), eq(users.isTest, false))),
  ]);
  const l = leads.map((x) => x.id);
  return { leads: l, beheerders: beheer.map((x) => x.id).filter((id) => !l.includes(id)) };
}

/** Bij iedereen met een melding over dit verzoek: hoe het afliep, en gelezen (er is niets meer te doen). */
async function meldingenBij(verzoekId: string, uitslag: { status: VerzoekStatus; doorNaam?: string }) {
  await db
    .update(notifications)
    .set({ details: sql`${notifications.details} || ${JSON.stringify(uitslag)}::jsonb`, readAt: sql`coalesce(${notifications.readAt}, now())` })
    .where(and(eq(notifications.kind, "teamRequest"), sql`${notifications.details} ->> 'verzoek' = ${verzoekId}`, sql`${notifications.details} ->> 'antwoord' is null`));
}

/** Je eigen verzoek intrekken. Was het al behandeld, dan staat er wat ermee gebeurde. */
export async function trekVerzoekIn(user: CurrentUser): Promise<{ status: VerzoekStatus | null }> {
  if (!user.active) throw new AccessError();
  const uit = await db.transaction(async (tx) => {
    const [row] = await tx.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, KEY(user.id))).for("update");
    const v = lees(row?.value);
    if (!v || v.status !== "open") return { id: null, status: v?.status ?? null };
    await tx.update(appSettings).set({ value: { ...v, status: "ingetrokken", op: new Date().toISOString() }, updatedBy: user.id, updatedAt: new Date() }).where(eq(appSettings.key, KEY(user.id)));
    return { id: v.id, status: "ingetrokken" as const };
  });
  if (uit.id) await meldingenBij(uit.id, { status: "ingetrokken" });
  return { status: uit.status };
}

export interface Behandeld {
  /** Hoe het verzoek er nu voor staat. */
  status: VerzoekStatus;
  /** Was het al behandeld (of ingetrokken) voordat jij klikte? */
  al: boolean;
  /** In gewone taal, voor de melding op het scherm en in de API. */
  tekst: string;
}

/**
 * Goedkeuren of afwijzen. Is het al behandeld, dan verandert er niets en staat er wie het deed. `toch`: een afgewezen
 * verzoek alsnog goedkeuren (de weg terug na een vergissing).
 */
export async function behandelVerzoek(actor: CurrentUser, verzoekId: string, akkoord: boolean, opts: { toch?: boolean } = {}): Promise<Behandeld> {
  if (!actor.active) throw new AccessError();
  const uit = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ key: appSettings.key, value: appSettings.value })
      .from(appSettings)
      .where(and(sql`${appSettings.key} like 'teamverzoek:%'`, sql`${appSettings.value} ->> 'id' = ${verzoekId}`))
      .for("update");
    const v = lees(row?.value);
    const userId = row?.key.slice("teamverzoek:".length);
    // Bestaat het niet (meer), dan is het vervangen door een nieuw verzoek: voor de teamlead hetzelfde als ingetrokken.
    if (!v || !userId) return { fout: t("teamVerzoek.weg") };
    const [lid] = await tx.select({ role: spaceMembers.role }).from(spaceMembers).where(and(eq(spaceMembers.spaceId, v.teamId), eq(spaceMembers.userId, actor.id)));
    if (!actor.isAdmin && lid?.role !== "lead") return { fout: t("teamVerzoek.magNiet") };
    if (userId === actor.id) return { fout: t("teamVerzoek.eigen") };
    const [[wie], [team]] = await Promise.all([
      tx.select({ name: users.name, active: users.active }).from(users).where(eq(users.id, userId)),
      tx.select({ name: spaces.name, deletedAt: spaces.deletedAt }).from(spaces).where(eq(spaces.id, v.teamId)),
    ]);
    const namen = { naam: wie?.name ?? "", team: team?.name ?? "" };
    const mag = v.status === "open" || (v.status === "afgewezen" && akkoord && opts.toch);
    if (!mag) return { al: true as const, status: v.status, namen, door: v.doorNaam ?? "" };
    if (!wie?.active) return { fout: t("teamVerzoek.accountUit") };
    if (!team || team.deletedAt) return { fout: t("teamVerzoek.bestaatNiet") };
    const status: VerzoekStatus = akkoord ? "goedgekeurd" : "afgewezen";
    let nieuwLid = false;
    if (akkoord) {
      // Al lid (intussen toegevoegd): rechten en rol blijven zoals ze zijn.
      const r = await tx.insert(spaceMembers).values({ spaceId: v.teamId, userId, level: "edit" }).onConflictDoNothing().returning({ id: spaceMembers.userId });
      nieuwLid = r.length > 0;
    }
    await tx
      .update(appSettings)
      .set({ value: { ...v, status, door: actor.id, doorNaam: actor.name, op: new Date().toISOString() }, updatedBy: actor.id, updatedAt: new Date() })
      .where(eq(appSettings.key, row.key));
    await tx.insert(auditLog).values({ actorId: actor.id, action: akkoord ? "teamverzoek.goedgekeurd" : "teamverzoek.afgewezen", spaceId: v.teamId, subjectUserId: userId });
    return { al: false as const, status, namen, userId, teamId: v.teamId, nieuwLid };
  });
  if ("fout" in uit) throw new AccessError(uit.fout);
  if (uit.al) {
    const tekst = uit.status === "ingetrokken" ? t("teamVerzoek.isIngetrokken", uit.namen) : t(uit.status === "goedgekeurd" ? "teamVerzoek.isGoedgekeurd" : "teamVerzoek.isAfgewezen", { door: uit.door });
    return { status: uit.status, al: true, tekst };
  }
  await meldingenBij(verzoekId, { status: uit.status, doorNaam: actor.name });
  const { notify } = await import("./notifications");
  if (uit.nieuwLid) await naLidWorden(actor, uit.teamId, uit.userId, "edit");
  else if (uit.status === "afgewezen") await notify({ userIds: [uit.userId], actor, kind: "teamRequest", spaceId: uit.teamId, details: { verzoek: verzoekId, antwoord: true, status: "afgewezen" } });
  return { status: uit.status, al: false, tekst: t(uit.status === "goedgekeurd" ? "teamVerzoek.goedgekeurd" : "teamVerzoek.afgewezen", uit.namen) };
}

/**
 * Wat er gebeurt als iemand lid wordt van een team, via een verzoek of doordat iemand hem toevoegt: een melding, het
 * startpakket (alleen bij een nieuwe collega), en een openstaand verzoek voor dit team is dan klaar.
 */
export async function naLidWorden(actor: CurrentUser, teamId: string, userId: string, level: string) {
  const { notify } = await import("./notifications");
  await notify({ userIds: [userId], actor, kind: "space", spaceId: teamId, details: { level } });
  const klaar = await db
    .update(appSettings)
    .set({ value: sql`${appSettings.value} || ${JSON.stringify({ status: "goedgekeurd", door: actor.id, doorNaam: actor.name, op: new Date().toISOString() })}::jsonb`, updatedBy: actor.id, updatedAt: new Date() })
    .where(and(eq(appSettings.key, KEY(userId)), sql`${appSettings.value} ->> 'teamId' = ${teamId}`, sql`${appSettings.value} ->> 'status' = 'open'`))
    .returning({ value: appSettings.value });
  const v = lees(klaar[0]?.value);
  if (v) await meldingenBij(v.id, { status: "goedgekeurd", doorNaam: actor.name });
  // Mag het lid worden nooit tegenhouden.
  await (await import("./startpakket")).pasStartpakketToe(userId, teamId).catch((e) => console.error("Startpakket toepassen mislukt", e));
}

/** Openstaande verzoeken waar jij over mag beslissen: van je eigen teams als teamlead, en als beheerder van alle teams. */
export async function openVerzoeken(actor: CurrentUser, teamId?: string): Promise<{ id: string; userId: string; name: string; teamId: string; team: string; gevraagdOp: string }[]> {
  if (!actor.active) throw new AccessError();
  return db
    .select({
      id: sql<string>`${appSettings.value} ->> 'id'`,
      userId: users.id,
      name: users.name,
      teamId: spaces.id,
      team: spaces.name,
      gevraagdOp: sql<string>`${appSettings.value} ->> 'gevraagdOp'`,
    })
    .from(appSettings)
    .innerJoin(users, sql`${appSettings.key} = 'teamverzoek:' || ${users.id}::text`)
    .innerJoin(spaces, sql`${spaces.id}::text = ${appSettings.value} ->> 'teamId'`)
    .where(
      and(
        sql`${appSettings.value} ->> 'status' = 'open'`,
        eq(users.active, true),
        isNull(spaces.deletedAt),
        sql`${users.id} <> ${actor.id}`,
        ...(viaApi() ? [eq(spaces.apiBlocked, false)] : []),
        ...(teamId ? [eq(spaces.id, teamId)] : []),
        actor.isAdmin ? undefined : sql`exists (select 1 from ${spaceMembers} m where m.space_id = ${spaces.id} and m.user_id = ${actor.id} and m.role = 'lead')`,
      ),
    )
    .orderBy(sql`${appSettings.value} ->> 'gevraagdOp'`);
}
