import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { files, pages, spaceMembers, spaces, users } from "@/db/schema";
import { AccessError, createPage, getPageAccess, getSpaceAccess, requirePageLevel, restoreTree, setPageIcon, trashTree, type CurrentUser, type PageAccess } from "./access";
import { boardsOfBlock, LIVE_BLOCKS } from "./dashboard-model";
import { remapJson } from "./id-remap";
import { viaApi } from "./api-scope";
import { can } from "./permissions";
import { filterBlokken, MAX_KORT, MAX_NAAM, naamUitTitel, schoneBlokken, teamSjabloonTitel, teamSjabloonVan, type TeamSjabloon } from "./team-sjabloon-model";
import { t } from "./teksten";

/**
 * Eigen pagina's als sjabloon voor een team. Opslaan maakt een kopie in het team: je eigen pagina blijft van jou, en het
 * sjabloon verandert niet mee. De rechten zijn die van het team: wie er mag lezen, mag het sjabloon gebruiken; wie er mag
 * bewerken, mag er een maken of aanpassen. Weghalen mag de maker, of wie volledige toegang heeft.
 */

const inhoud = () => import("./api/content");

const kolommen = {
  id: pages.id, naam: pages.title, icoon: pages.icon, content: pages.content, spaceId: pages.spaceId, team: spaces.name, maker: users.name, level: spaceMembers.level,
};

/** De sjablonen van alle teams waar je in zit, laatst bijgewerkt eerst. */
export async function teamSjablonen(user: CurrentUser): Promise<TeamSjabloon[]> {
  if (!user.active) return [];
  const rijen = await db
    .select(kolommen)
    .from(pages)
    .innerJoin(spaces, eq(spaces.id, pages.spaceId))
    .innerJoin(spaceMembers, and(eq(spaceMembers.spaceId, pages.spaceId), eq(spaceMembers.userId, user.id)))
    .leftJoin(users, eq(users.id, pages.createdBy))
    .where(and(
      eq(pages.kind, "page"), isNull(pages.deletedAt), eq(spaces.kind, "team"), isNull(spaces.deletedAt), sql`${pages.content} ? 'teamsjabloon'`,
      viaApi() ? and(eq(pages.apiBlocked, false), eq(spaces.apiBlocked, false)) : undefined,
    ))
    .orderBy(desc(pages.updatedAt))
    .limit(300);
  return rijen.map(({ content, level, ...r }) => ({ ...r, magAanpassen: can.edit(level), naam: r.naam || t("item.naamloos"), ...teamSjabloonVan(content)! }));
}

/** Het sjabloon zelf, als je het mag openen en het niet in de prullenbak staat. */
async function open(user: CurrentUser, id: string) {
  const access = await getPageAccess(user, id);
  const kenmerk = teamSjabloonVan(access.page.content);
  if (!kenmerk || access.space.kind !== "team") throw new AccessError(t("teamsjabloon.bestaatNiet"));
  return { access, kenmerk };
}

async function blokkenVan(user: CurrentUser, id: string): Promise<unknown[]> {
  return (await (await inhoud()).readContent(user, id, "blocks")).blocks as unknown[];
}

const leeg = (blokken: unknown[]) =>
  (blokken as { type: string; content?: unknown; children?: unknown[] }[]).every((b) => Array.isArray(b.content) && !b.content.length && !b.children?.length);

/** Per bord op deze pagina: in welk team het staat, en of het onder de pagina zelf hangt. */
async function bordenOp(blokken: unknown[], bron: PageAccess) {
  const ids = new Set<string>();
  filterBlokken(blokken, (b) => (boardsOfBlock(b.type, b.props).forEach((x) => ids.add(x.toLowerCase())), true));
  const plek = new Map<string, string>();
  if (ids.size) {
    const rijen = await db.select({ id: pages.id, spaceId: pages.spaceId, parentId: pages.parentId }).from(pages).where(and(inArray(pages.id, [...ids]), isNull(pages.deletedAt)));
    for (const r of rijen) if (r.parentId !== bron.page.id) plek.set(r.id, r.spaceId);
  }
  return plek;
}

/**
 * Een bord hoort niet in een sjabloon: elke pagina zou naar hetzelfde bord kijken. Alleen een bord dat elders in dit team
 * staat, blijft: dat is juist bedoeld om op elke weekstart terug te zien.
 */
function zonderLosseBorden(blokken: unknown[], borden: Map<string, string>, spaceId: string) {
  let weg = 0;
  const over = filterBlokken(blokken, ({ type, props }) => {
    if (!(LIVE_BLOCKS as readonly string[]).includes(type)) return true;
    const ids = boardsOfBlock(type, props);
    const blijft = ids.every((id) => borden.get(id.toLowerCase()) === spaceId) && (ids.length > 0 || type !== "database");
    if (!blijft) weg++;
    return blijft;
  });
  return { blokken: over, weg };
}

export interface BewaarVoorstel {
  naam: string;
  datum: boolean;
  /** Teams waar je sjablonen mag maken, met hoeveel borden er dan achterblijven. */
  teams: { id: string; name: string; borden: number }[];
  /** Het team van de pagina, of het enige team; anders kies je zelf. */
  team: string | null;
}

async function bron(user: CurrentUser, pageId: string) {
  const access = await getPageAccess(user, pageId);
  if (access.page.deletedAt || access.ancestors.some((a) => a.deletedAt)) throw new AccessError(t("teamsjabloon.inPrullenbak"));
  if (access.page.kind !== "page") throw new AccessError(t("teamsjabloon.alleenPagina"));
  if (teamSjabloonVan(access.page.content)) throw new AccessError(t("teamsjabloon.isAl"));
  return access;
}

/** Wat het venster "Bewaren als sjabloon" al kan invullen. */
export async function bewaarVoorstel(user: CurrentUser, pageId: string): Promise<BewaarVoorstel> {
  const access = await bron(user, pageId);
  const [leden, blokken] = await Promise.all([
    db.select({ id: spaces.id, name: spaces.name, level: spaceMembers.level }).from(spaceMembers).innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
      .where(and(eq(spaceMembers.userId, user.id), eq(spaces.kind, "team"), isNull(spaces.deletedAt))).orderBy(spaces.name),
    blokkenVan(user, pageId),
  ]);
  const borden = await bordenOp(blokken, access);
  const teams = leden.filter((l) => can.edit(l.level)).map(({ id, name }) => ({ id, name, borden: zonderLosseBorden(blokken, borden, id).weg }));
  const eigen = teams.find((x) => x.id === access.space.id) ?? (teams.length === 1 ? teams[0]! : null);
  return { ...naamUitTitel(access.page.title), teams, team: eigen?.id ?? null };
}

async function naamVrij(spaceId: string, naam: string) {
  const [zelfde] = await db.select({ id: pages.id }).from(pages)
    .where(and(eq(pages.spaceId, spaceId), isNull(pages.deletedAt), sql`${pages.content} ? 'teamsjabloon'`, sql`lower(${pages.title}) = lower(${naam})`)).limit(1);
  if (zelfde) throw new AccessError(t("teamsjabloon.bestaatAl", { naam }));
}

/** De bestanden bij `van` ook bij `naar` zetten, en de blokken naar die kopieën laten wijzen (zoals dupliceren). */
async function metBestanden(user: CurrentUser, blokken: unknown[], van: string, naar: string): Promise<unknown[]> {
  const tekst = JSON.stringify(blokken);
  const rijen = (await db.select().from(files).where(eq(files.pageId, van))).filter((f) => tekst.includes(f.id));
  if (!rijen.length) return blokken;
  const map = new Map(rijen.map((f) => [f.id, randomUUID()]));
  await db.insert(files).values(rijen.map((f) => ({ ...f, id: map.get(f.id)!, pageId: naar, uploadedBy: user.id, createdAt: new Date() })));
  return remapJson(blokken, map);
}

export interface NieuwTeamSjabloon {
  spaceId: string;
  naam: string;
  kort?: string;
  datum?: boolean;
}

/** Een kopie van de tekst als sjabloon in een team. `borden` = hoeveel borden er achterbleven. */
export async function bewaarAlsTeamSjabloon(user: CurrentUser, pageId: string, input: NieuwTeamSjabloon) {
  const access = await bron(user, pageId);
  const team = await getSpaceAccess(user, input.spaceId);
  if (team.space.kind !== "team") throw new AccessError(t("teamsjabloon.kiesTeam"));
  if (!can.edit(team.level)) throw new AccessError(t("teamsjabloon.magNiet", { team: team.space.name }));
  const naam = input.naam.trim().slice(0, MAX_NAAM);
  if (!naam) throw new AccessError(t("teamsjabloon.naamNodig"));
  await naamVrij(team.space.id, naam);

  const origineel = await blokkenVan(user, pageId);
  if (leeg(origineel)) throw new AccessError(t("teamsjabloon.leeg"));
  const { blokken, weg } = zonderLosseBorden(origineel, await bordenOp(origineel, access), team.space.id);
  const kenmerk = { kort: (input.kort ?? "").trim().slice(0, MAX_KORT), datum: input.datum === true };
  const page = await createPage(user, { spaceId: team.space.id, title: naam });
  try {
    // Eerst het kenmerk: ook als het hierna misgaat, staat er nooit een halve pagina in de zijbalk van het team.
    await db.update(pages).set({
      content: { teamsjabloon: kenmerk }, icon: access.page.icon, fullWidth: access.page.fullWidth,
      apiBlocked: access.page.apiBlocked || access.space.apiBlocked || access.ancestors.some((a) => a.apiBlocked),
    }).where(eq(pages.id, page.id));
    const klaar = await metBestanden(user, schoneBlokken(blokken), pageId, page.id);
    if (klaar.length) await (await inhoud()).writeContent(user, page.id, { blocks: klaar, mode: "replace" });
  } catch (e) {
    await db.delete(pages).where(eq(pages.id, page.id)).catch(() => undefined);
    throw e;
  }
  return { id: page.id, naam, spaceId: team.space.id, team: team.space.name, borden: weg };
}

/** De uitleg en de datum. Naam, icoon en tekst pas je aan op de pagina van het sjabloon zelf. */
export async function wijzigTeamSjabloon(user: CurrentUser, id: string, input: { kort?: string; datum?: boolean }) {
  const { kenmerk } = await open(user, id);
  const { page } = await requirePageLevel(user, id, can.edit);
  const nieuw = { kort: input.kort?.trim().slice(0, MAX_KORT) ?? kenmerk.kort, datum: input.datum ?? kenmerk.datum };
  await db.update(pages).set({ content: { ...(page.content as object), teamsjabloon: nieuw }, updatedBy: user.id, updatedAt: new Date() }).where(eq(pages.id, id));
  return { id, ...nieuw };
}

export const magTeamSjabloonWeg = (user: CurrentUser, access: Pick<PageAccess, "level" | "page">) =>
  can.manage(access.level) || (can.edit(access.level) && access.page.createdBy === user.id);

/** Naar de prullenbak, of er weer uit. Pagina's die al uit het sjabloon gemaakt zijn, veranderen niet. */
export async function haalTeamSjabloonWeg(user: CurrentUser, id: string, terug = false) {
  const { access } = await open(user, id);
  if (!magTeamSjabloonWeg(user, access)) throw new AccessError(t("teamsjabloon.magNietWeg"));
  if (terug) {
    if (access.page.deletedAt) await restoreTree(id, access.page.deletedAt);
  } else if (!access.page.deletedAt) await trashTree(id, user.id);
  return { id, naam: access.page.title };
}

/** De blokken om te bekijken, zonder iets te kopiëren. */
export async function teamSjabloonVoorbeeld(user: CurrentUser, id: string) {
  const { access } = await open(user, id);
  if (access.page.deletedAt) throw new AccessError(t("teamsjabloon.bestaatNiet"));
  return { blokken: await blokkenVan(user, id) };
}

/** De blokken voor de pagina `naar`, met eigen kopieën van de afbeeldingen. De aanroeper zet ze erin. */
export async function teamSjabloonOpPagina(user: CurrentUser, id: string, naar: string) {
  const { access, kenmerk } = await open(user, id);
  if (access.page.deletedAt) throw new AccessError(t("teamsjabloon.bestaatNiet"));
  await requirePageLevel(user, naar, can.edit);
  const blokken = await metBestanden(user, schoneBlokken(await blokkenVan(user, id)), id, naar);
  const naam = access.page.title;
  return { naam, icoon: access.page.icon, titel: teamSjabloonTitel({ naam, datum: kenmerk.datum }), blokken };
}

/** Voor de API: meteen een nieuwe pagina. */
export async function paginaUitTeamSjabloon(user: CurrentUser, id: string, target: { spaceId?: string; parentId?: string | null }, over: { title?: string; icon?: string } = {}) {
  const { access, kenmerk } = await open(user, id);
  if (access.page.deletedAt) throw new AccessError(t("teamsjabloon.bestaatNiet"));
  const page = await createPage(user, { ...target, title: over.title ?? teamSjabloonTitel({ naam: access.page.title, datum: kenmerk.datum }).trim() });
  const icon = over.icon ?? access.page.icon;
  if (icon) await setPageIcon(user, page.id, icon);
  const { blokken } = await teamSjabloonOpPagina(user, id, page.id);
  if (blokken.length) await (await inhoud()).writeContent(user, page.id, { blocks: blokken, mode: "replace" });
  return page;
}
