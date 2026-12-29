import "server-only";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages, users } from "@/db/schema";
import { AccessError, batchPageAccess, breadcrumbPages, createPage, geenTeamSjabloon, getPageAccess, getSidebar, getSpaceAccess, recentPages, type CurrentUser } from "./access";
import { taskChips } from "./action-items";
import { can } from "./permissions";
import { personalDatabases } from "./personal";
import { mentionTargets } from "./search";
import { t } from "./teksten";
import { bestaatAl, type VerwijsMenu, type VerwijzingKaart } from "./verwijzen-model";

/**
 * Slim verwijzen (Labs `slim-verwijzen`): het menu achter @ en [[, een nieuwe pagina vanuit dat menu, en de kaart bij
 * een verwijzing. Alles loopt via de gewone rechtencontrole; wat je niet mag openen, bestaat hier niet.
 */

/** Hoeveel er zonder zoekwoord in elk kopje van het menu staat. */
const PER_KOP = 6;

/** Wat er verder in de ruimte van deze pagina staat, laatst bijgewerkt eerst. De rechten controleert `verwijsMenu`. */
async function uitDezeRuimte(user: CurrentUser, pageId: string) {
  const { space } = await getPageAccess(user, pageId);
  const rows = await db.select({ id: pages.id, title: pages.title, kind: pages.kind }).from(pages)
    .where(and(eq(pages.spaceId, space.id), ne(pages.kind, "row"), isNull(pages.deletedAt), isNull(pages.archivedAt), geenTeamSjabloon))
    .orderBy(desc(pages.updatedAt)).limit(40);
  const spaceName = space.kind === "team" ? space.name : t("verwijzen.prive");
  return rows.map((r) => ({ ...r, spaceName }));
}

/** Waar een nieuwe pagina komt: in de ruimte van deze pagina, als je daar mag schrijven. Anders niet aanbieden. */
async function nieuwePlek(user: CurrentUser, pageId: string) {
  const { space, viaSpace } = await getPageAccess(user, pageId);
  if (!viaSpace) return null;
  const { level } = await getSpaceAccess(user, space.id);
  return can.edit(level) ? { spaceId: space.id, plek: space.kind === "private" ? t("verwijzen.prive") : space.name } : null;
}

export async function verwijsMenu(user: CurrentUser, query: string, pageId: string, opts: { anyone?: boolean } = {}): Promise<VerwijsMenu> {
  const q = query.trim();
  const [{ pages: gevonden, people, teams }, recent, ruimte, plek] = await Promise.all([
    mentionTargets(user, q, pageId, opts),
    q ? [] : getSidebar(user).then((s) => recentPages(s, 12)),
    q ? [] : uitDezeRuimte(user, pageId),
    q ? nieuwePlek(user, pageId) : null,
  ]);
  // Je eigen Notities en To Do zijn lijsten van jou alleen: daar verwijs je niet naar, wel naar wat erin staat.
  const eigen = new Set<string | null>(!q ? Object.values(await personalDatabases(user)) : []);
  const mag = !q ? await batchPageAccess(user, [...recent, ...ruimte].map((r) => r.id)) : new Map();
  const kan = (r: { id: string; title: string }) => r.id !== pageId && !eigen.has(r.id) && mag.has(r.id) && Boolean(r.title.trim());
  const laatst = recent.filter(kan).slice(0, PER_KOP);
  const andere = gevonden.filter((p) => p.id !== pageId);
  return {
    recent: laatst.map((r) => ({ id: r.id, title: r.title, spaceName: r.spaceName, kind: r.kind })),
    ruimte: ruimte.filter((r) => kan(r) && !laatst.some((l) => l.id === r.id)).slice(0, PER_KOP),
    pages: andere,
    people,
    teams,
    nieuw: plek && !bestaatAl(q, gevonden) ? { titel: q, plek: plek.plek } : null,
  };
}

/** "Nieuwe pagina … maken": in de ruimte van `pageId`. Je moet die pagina zelf ook kunnen bewerken. */
export async function maakVerwezenPagina(user: CurrentUser, pageId: string, titel: string) {
  const { level } = await getPageAccess(user, pageId);
  const plek = await nieuwePlek(user, pageId);
  if (!plek || !can.edit(level)) throw new AccessError("Je mag hier geen pagina's maken.");
  const page = await createPage(user, { spaceId: plek.spaceId, title: titel.trim().slice(0, 300) });
  return { id: page.id, title: page.title, plek: plek.plek };
}

/** De kaart bij een verwijzing. Null als het weg is, of als je er niet bij kunt. */
export async function verwijzingKaart(user: CurrentUser, id: string): Promise<VerwijzingKaart | null> {
  const access = await getPageAccess(user, id).catch((e) => {
    if (e instanceof AccessError) return null;
    throw e;
  });
  if (!access || access.page.deletedAt || access.ancestors.some((a) => a.deletedAt)) return null;
  const { page } = access;
  // Wat hoger in het pad voor jou dicht is, komt leeg terug en valt hier weg.
  const pad = (await breadcrumbPages(user, access)).map((k) => k.title).filter(Boolean);
  if (page.kind === "row") {
    const [chip] = await taskChips(user, [id]);
    if (!chip || chip.missing) return null;
    const namen = chip.owners.length ? await db.select({ name: users.name }).from(users).where(inArray(users.id, chip.owners)).orderBy(users.name) : [];
    return {
      id, soort: "item", titel: chip.title, icon: page.icon, plek: pad.at(-1) ?? t("verwijzen.gedeeld"),
      status: chip.status && { name: chip.status.name, color: chip.status.color }, klaar: chip.done, due: chip.due,
      eigenaren: namen.map((n) => n.name), bijgewerkt: null, door: null,
    };
  }
  const [meta] = await db.select({ door: users.name, op: pages.updatedAt, bord: sql<boolean>`(${pages.dbSchema} -> 'board') IS NOT NULL` })
    .from(pages).leftJoin(users, eq(users.id, pages.updatedBy)).where(and(eq(pages.id, id), isNull(pages.deletedAt), ne(pages.kind, "row")));
  const ruimte = !access.viaSpace ? t("verwijzen.gedeeld") : access.space.kind === "private" ? t("verwijzen.prive") : access.space.name;
  return {
    id, soort: page.kind === "database" && meta?.bord ? "bord" : "pagina", titel: page.title || t("item.naamloos"), icon: page.icon,
    plek: [ruimte, ...pad].join(" › "),
    status: null, klaar: false, due: null, eigenaren: [], bijgewerkt: meta?.op ? new Date(meta.op).toISOString() : null, door: meta?.door ?? null,
  };
}
