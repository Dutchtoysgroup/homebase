import "server-only";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { listPageGrants, listShares, pages, spaceMembers, spaces, users } from "@/db/schema";
import { AccessError, getPageAccess, listColleagues, myTeams, requirePageLevel, type CurrentUser } from "./access";
import { viaApi } from "./api-scope";
import { loadSchema } from "./databases";
import { noteListProperty, notesViewOf, type Color, type DbSchema, type Option, type Props } from "./db-model";
import { vereisLab } from "./labs";
import { gedeeldeLijstKey, type LijstLevel, type Ontvanger } from "./lijst-delen-model";
import { listKind } from "./notes-model";
import { can, maxLevel, type Level } from "./permissions";
import { personalDatabases } from "./personal";
import { t } from "./teksten";

/**
 * Een hele notitielijst delen (docs/ux-voorstel-lijsten-delen.md, variant A). Er staat één regel per lijst en ontvanger
 * in `list_grants`; wie een notitie mag zien, volgt uit de lijst waar die nu in staat (view `effective_page_grants`).
 *
 * De regels:
 * - Alleen lijsten in je eigen Notities, en alleen notitielijsten (besluit 3). Met een collega, of een team van jezelf.
 * - Bekijken, reageren of bewerken; nooit volledige toegang. Wie een notitie via de lijst ziet, verwijdert hem niet
 *   (besluit 2) en zet hem niet in een andere lijst, want dan zou hij bepalen wie er meeleest.
 * - Een collega krijgt de naam van deze lijst te zien, en niets van je andere lijsten, labels en mappen.
 * - Verwijder je de lijst, of wordt het een takenlijst, dan stopt de toegang meteen. Zet je hem terug, dan is hij weer
 *   gedeeld: de regel blijft staan en telt pas weer als de lijst er is.
 */

/** Bekijken en reageren en bewerken: hetzelfde als bij een losse notitie, zonder volledige toegang. */
const isLijstLevel = (l: string): l is LijstLevel => l === "read" || l === "comment" || l === "edit";

/** De lijst uit jouw eigen Notities, op id. Gooit als hij er niet is, of als het een takenlijst is. */
async function eigenLijst(user: CurrentUser, optionId: string) {
  const { notes } = await personalDatabases(user);
  if (!notes) throw new AccessError(t("lijstDelen.weg"));
  const access = await requirePageLevel(user, notes, can.manage);
  const schema = access.page.dbSchema as DbSchema;
  const prop = noteListProperty(schema, notesViewOf(schema));
  const option = prop?.options?.find((o) => o.id === optionId);
  if (!prop || !option) throw new AccessError(t("lijstDelen.weg"));
  return { databaseId: notes, propertyId: prop.id, option };
}

/** De eigen lijst op naam, voor de API en MCP. */
export async function eigenLijstOpNaam(user: CurrentUser, naam: string): Promise<Option> {
  const { notes } = await personalDatabases(user);
  const schema = notes ? await loadSchema(notes) : null;
  const options = (schema && noteListProperty(schema, notesViewOf(schema))?.options) || [];
  const zoek = naam.trim().toLowerCase();
  const option = options.find((o) => o.id === naam) ?? options.find((o) => o.name.trim().toLowerCase() === zoek);
  if (!option) throw new AccessError(t("lijstDelen.bestaatNiet", { naam }));
  return option;
}

const vanLijst = (l: { databaseId: string; propertyId: string; option: Option }) =>
  and(eq(listShares.databaseId, l.databaseId), eq(listShares.propertyId, l.propertyId), eq(listShares.optionId, l.option.id));

/** Met wie een lijst gedeeld is, en met wie nog niet. Dezelfde vorm als `pageSharing`, zodat het scherm hetzelfde is. */
export async function lijstDeling(user: CurrentUser, optionId: string) {
  const lijst = await eigenLijst(user, optionId);
  const [rows, colleagues, teams] = await Promise.all([
    db
      .select({ userId: listShares.userId, spaceId: listShares.spaceId, level: listShares.level, naam: users.name, team: spaces.name, icon: spaces.icon, weg: spaces.deletedAt })
      .from(listShares)
      .leftJoin(users, eq(users.id, listShares.userId))
      .leftJoin(spaces, eq(spaces.id, listShares.spaceId))
      .where(vanLijst(lijst))
      .orderBy(asc(users.name), asc(spaces.name)),
    listColleagues(),
    myTeams(user),
  ]);
  const grants = rows.flatMap((r) => (r.userId ? [{ userId: r.userId, name: r.naam ?? "", level: r.level }] : []));
  const teamGrants = rows.flatMap((r) => (r.spaceId && !r.weg ? [{ spaceId: r.spaceId, name: r.team ?? "", icon: r.icon, level: r.level }] : []));
  const personen = new Set(grants.map((g) => g.userId));
  const gedeeldeTeams = new Set(teamGrants.map((g) => g.spaceId));
  return {
    grants,
    colleagues: colleagues.filter((c) => c.id !== user.id && !personen.has(c.id)).map((c) => ({ id: c.id, name: c.name })),
    teamGrants,
    teams: teams.filter((x) => !gedeeldeTeams.has(x.id)).map((x) => ({ id: x.id, name: x.name, icon: x.icon })),
  };
}

export type LijstOntvanger = { userId: string } | { spaceId: string };

/**
 * Een lijst delen met een collega of een team, of het niveau van een bestaande deling aanpassen. Wie erbij komt, krijgt
 * één melding over de lijst (niet één per notitie). Nieuw delen zit achter de Labs-functie; aanpassen en stoppen kan
 * altijd, zodat uitzetten nooit iemand met een deling laat zitten.
 */
export async function deelLijst(user: CurrentUser, optionId: string, met: LijstOntvanger, level: string) {
  if (!isLijstLevel(level)) throw new AccessError(t("lijstDelen.nietVolledig"));
  const lijst = await eigenLijst(user, optionId);
  if (listKind(lijst.option) !== "note") throw new AccessError(t("lijstDelen.geenTaken"));
  const persoon = "userId" in met ? met.userId : null;
  const team = "spaceId" in met ? met.spaceId : null;
  const waar = and(vanLijst(lijst), persoon ? eq(listShares.userId, persoon) : eq(listShares.spaceId, team!));

  const [bijgewerkt] = await db.update(listShares).set({ level }).where(waar).returning({ id: listShares.id });
  if (bijgewerkt) return { nieuw: false };

  await vereisLab(user, "lijsten-delen");
  let ontvangers: string[];
  if (persoon) {
    if (persoon === user.id) throw new AccessError(t("lijstDelen.jezelf"));
    const [collega] = await db.select({ active: users.active }).from(users).where(eq(users.id, persoon));
    if (!collega?.active) throw new AccessError("Deze collega bestaat niet of is niet actief.");
    ontvangers = [persoon];
  } else {
    if (!(await myTeams(user)).some((x) => x.id === team)) throw new AccessError("Je kunt alleen delen met een team waar je zelf lid van bent.");
    ontvangers = (
      await db
        .select({ id: spaceMembers.userId })
        .from(spaceMembers)
        .innerJoin(users, eq(users.id, spaceMembers.userId))
        .where(and(eq(spaceMembers.spaceId, team!), eq(users.active, true)))
    ).map((m) => m.id);
  }
  const [gemaakt] = await db
    .insert(listShares)
    .values({ databaseId: lijst.databaseId, propertyId: lijst.propertyId, optionId, userId: persoon, spaceId: team, level, grantedBy: user.id })
    .onConflictDoNothing()
    .returning({ id: listShares.id });
  // Twee keer tegelijk geklikt: de ander was net eerder. Dan geldt het laatste niveau, zonder tweede melding.
  if (!gemaakt) {
    await db.update(listShares).set({ level }).where(waar);
    return { nieuw: false };
  }
  const { notify } = await import("./notifications");
  await notify({
    userIds: ontvangers.filter((id) => id !== user.id),
    actor: user,
    kind: "share",
    details: { level, lijst: lijst.option.name, lijstKey: gedeeldeLijstKey(lijst.databaseId, optionId), ...(team ? { team } : {}) },
  });
  return { nieuw: true };
}

/** Stoppen met delen. Mag altijd, ook als de Labs-functie uit staat of de lijst intussen een takenlijst is. */
export async function stopLijstDelen(user: CurrentUser, optionId: string, met: LijstOntvanger) {
  const lijst = await eigenLijst(user, optionId);
  await db.delete(listShares).where(and(vanLijst(lijst), "userId" in met ? eq(listShares.userId, met.userId) : eq(listShares.spaceId, met.spaceId)));
}

/** Met wie je je eigen lijsten deelt, per lijst (optie-id). Alleen lijsten die er nog zijn en notitielijsten zijn. */
export async function mijnGedeeldeLijsten(notes: string | null): Promise<Record<string, Ontvanger[]>> {
  if (!notes) return {};
  const rows = await db
    .select({ optionId: listShares.optionId, propertyId: listShares.propertyId, level: listShares.level, userId: listShares.userId, naam: users.name, team: spaces.name })
    .from(listShares)
    .leftJoin(users, eq(users.id, listShares.userId))
    .leftJoin(spaces, eq(spaces.id, listShares.spaceId))
    .where(and(eq(listShares.databaseId, notes), isNull(spaces.deletedAt)))
    .orderBy(asc(spaces.name), asc(users.name));
  if (!rows.length) return {};
  const schema = await loadSchema(notes);
  const out: Record<string, Ontvanger[]> = {};
  for (const r of rows) {
    const option = schema.properties.find((p) => p.id === r.propertyId)?.options?.find((o) => o.id === r.optionId);
    if (!option || listKind(option) !== "note") continue;
    (out[r.optionId] ??= []).push({ id: r.userId, name: r.userId ? (r.naam ?? "") : `Team ${r.team}`, level: r.level as LijstLevel });
  }
  return out;
}

/** Een lijst die een collega met jou deelt. Verder krijg je niets te weten over de Notities van je collega. */
export interface GedeeldeLijst {
  key: string;
  databaseId: string;
  optionId: string;
  name: string;
  color: Color;
  owner: { id: string; name: string };
  level: LijstLevel;
  /** Hoeveel notities erin staan. */
  aantal: number;
}

/** De lijsten die collega's met jou delen, met jou zelf of via een team. Ook lege lijsten: daar komt nog iets in. */
export async function lijstenMetMij(user: Pick<CurrentUser, "id">): Promise<GedeeldeLijst[]> {
  const rows = await db.execute<{ database_id: string; property_id: string; option_id: string; level: LijstLevel; option: Option | null; owner_id: string; owner: string }>(sql`
    SELECT lg.database_id, lg.property_id, lg.option_id, max(lg.level) AS level, u.id AS owner_id, u.name AS owner,
           jsonb_path_query_first(d.db_schema, '$.properties[*] ? (@.id == $p).options[*] ? (@.id == $o)',
             jsonb_build_object('p', lg.property_id, 'o', lg.option_id)) AS option
      FROM list_grants lg
      JOIN pages d ON d.id = lg.database_id AND d.deleted_at IS NULL
      JOIN spaces ds ON ds.id = d.space_id AND ds.deleted_at IS NULL
      JOIN users u ON u.notes_page_id = d.id AND u.id <> ${user.id}
     WHERE (lg.user_id = ${user.id} OR EXISTS (
             SELECT 1 FROM space_members m JOIN spaces s ON s.id = m.space_id AND s.deleted_at IS NULL
              WHERE m.space_id = lg.space_id AND m.user_id = ${user.id}))
       ${viaApi() ? sql`AND NOT d.api_blocked AND NOT ds.api_blocked` : sql``}
     GROUP BY lg.database_id, lg.property_id, lg.option_id, d.db_schema, u.id, u.name`);
  const lijsten = rows.filter((r) => r.option && listKind(r.option) === "note");
  if (!lijsten.length) return [];
  const telling = await db
    .select({ databaseId: listPageGrants.databaseId, optionId: listPageGrants.optionId, aantal: sql<number>`count(*)::int` })
    .from(listPageGrants)
    .innerJoin(pages, eq(pages.id, listPageGrants.pageId))
    .where(and(eq(listPageGrants.userId, user.id), isNull(pages.deletedAt), isNull(pages.archivedAt)))
    .groupBy(listPageGrants.databaseId, listPageGrants.optionId);
  const aantal = new Map(telling.map((x) => [gedeeldeLijstKey(x.databaseId, x.optionId), x.aantal]));
  return lijsten
    .map((r) => {
      const key = gedeeldeLijstKey(r.database_id, r.option_id);
      return { key, databaseId: r.database_id, optionId: r.option_id, name: r.option!.name, color: r.option!.color, owner: { id: r.owner_id, name: r.owner }, level: r.level, aantal: aantal.get(key) ?? 0 };
    })
    .sort((a, b) => a.owner.name.localeCompare(b.owner.name) || a.name.localeCompare(b.name));
}

/** Welke notities je via een gedeelde lijst ziet: per notitie het niveau en de lijst. */
export async function notitiesViaLijsten(user: Pick<CurrentUser, "id">): Promise<Map<string, { level: Level; key: string }>> {
  const rows = await db
    .select({ id: listPageGrants.pageId, level: listPageGrants.level, databaseId: listPageGrants.databaseId, optionId: listPageGrants.optionId })
    .from(listPageGrants)
    .innerJoin(pages, eq(pages.id, listPageGrants.pageId))
    .where(and(eq(listPageGrants.userId, user.id), isNull(pages.deletedAt), isNull(pages.archivedAt)));
  return new Map(rows.map((r) => [r.id, { level: r.level, key: gedeeldeLijstKey(r.databaseId, r.optionId) }]));
}

/** Los en via een lijst gedeeld: het hoogste niveau telt, net als in de rechtencontrole. */
export function samenGedeeld(los: { id: string; level: Level }[], viaLijst: Map<string, { level: Level; key: string }>): Map<string, { level: Level; key?: string }> {
  const out = new Map<string, { level: Level; key?: string }>(viaLijst);
  for (const p of los) {
    const l = out.get(p.id);
    out.set(p.id, l ? { ...l, level: maxLevel(l.level, p.level) } : { level: p.level });
  }
  return out;
}

/**
 * De lijst van een notitie verzetten mag alleen wie bij de hele lijst van notities kan: de eigenaar. Anders zou een
 * collega een notitie in een andere gedeelde lijst zetten, of eruit halen, en zo bepalen wie hem ziet.
 */
export async function magLijstWijzigen(user: CurrentUser, databaseId: string, schema: DbSchema, before: Props, patch: Props): Promise<boolean> {
  const prop = noteListProperty(schema, notesViewOf(schema));
  if (!prop || !(prop.id in patch) || (patch[prop.id] ?? null) === (before[prop.id] ?? null)) return true;
  const [notities] = await db.select({ id: users.id }).from(users).where(eq(users.notesPageId, databaseId));
  if (!notities) return true;
  return getPageAccess(user, databaseId).then((a) => can.edit(a.level), (e) => {
    if (e instanceof AccessError) return false;
    throw e;
  });
}

/** Zie je deze notitie via een gedeelde lijst? Dan verwijder je hem alleen als je hem zelf toevoegde (besluit 2). */
export async function magNotitieWeg(user: CurrentUser, page: { id: string; createdBy: string | null }): Promise<boolean> {
  if (page.createdBy === user.id) return true;
  const [viaLijst] = await db.select({ id: listPageGrants.pageId }).from(listPageGrants).where(and(eq(listPageGrants.pageId, page.id), eq(listPageGrants.userId, user.id)));
  return !viaLijst;
}

/** Via welke lijst deze notitie gedeeld is, en met wie: voor het deelpaneel van de notitie zelf. */
export async function delingViaLijst(user: CurrentUser, page: { parentId: string | null; props: unknown }): Promise<{ name: string; people: Ontvanger[] } | null> {
  const { notes } = await personalDatabases(user);
  if (!notes || page.parentId !== notes) return null;
  const schema = await loadSchema(notes);
  const prop = noteListProperty(schema, notesViewOf(schema));
  const id = prop && (page.props as Props | null)?.[prop.id];
  const option = prop?.options?.find((o) => o.id === id);
  const people = option && (await mijnGedeeldeLijsten(notes))[option.id];
  return option && people?.length ? { name: option.name, people } : null;
}

/**
 * Een notitie toevoegen aan de lijst van een collega (besluit 1), bij het niveau bewerken. Hij staat dan in de Notities
 * van je collega, met jouw naam als maker. Je kiest alleen de titel en de tekst; de rest is van de eigenaar.
 */
export async function voegToeAanLijst(user: CurrentUser, key: string, input: { title: string; markdown?: string }) {
  const lijst = (await lijstenMetMij(user)).find((l) => l.key === key);
  if (!lijst) throw new AccessError(t("lijstDelen.wegOfTaken"));
  if (!can.edit(lijst.level)) throw new AccessError(t("lijstDelen.alleenLezen", { naam: lijst.owner.name }));
  const [bord] = await db.select({ spaceId: pages.spaceId, schema: pages.dbSchema }).from(pages).where(eq(pages.id, lijst.databaseId));
  const prop = bord && noteListProperty(bord.schema as DbSchema, notesViewOf(bord.schema as DbSchema));
  if (!prop) throw new AccessError(t("lijstDelen.wegOfTaken"));
  const { createRow } = await import("./databases");
  const row = await createRow(user, lijst.databaseId, { title: input.title, props: { [prop.id]: lijst.optionId } }, { spaceId: bord.spaceId, lijst: true });
  if (input.markdown) await (await import("./api/content")).writeContent(user, row.id, { markdown: input.markdown, mode: "replace" });
  return { id: row.id, url: `/notities?notitie=${row.id}`, lijst: { name: lijst.name, owner: lijst.owner.name } };
}
