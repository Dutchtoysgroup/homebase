import "server-only";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { pageGrants, pages, pageTeamGrants, spaceMembers, spaces, users } from "@/db/schema";
import { getSidebar, personalListSql, type CurrentUser } from "./access";
import { t } from "./teksten";

/**
 * Eén betekenis van "gedeeld met mij" (F7; NT-4, NT-5, NAV-8).
 *
 * Gedeeld met mij = een pagina, bord of item dat een collega met jou deelde (met jou zelf of met een team waar je in
 * zit), en dat niet in je eigen privé-ruimte of een van je teamruimtes staat. De bron is `getSidebar(user).sharedWithMe`
 * (src/lib/access.ts): de zijbalk, de slimme lijst Gedeeld in Notities (`sharedNotes`), `list_notes` en Ctrl+K lezen
 * het daar. Een gedeelde notitie of to-do is zo'n item uit de Notities, To Do of Kalender en taken van een collega: die
 * heet overal "Van <voornaam>" en opent overal in Notities & taken.
 *
 * Wat jij zelf deelde ("door mij gedeeld") hoort hier niet bij; dat is `sharedWith` op je eigen notities.
 */
export async function gedeeldMetMij(user: CurrentUser) {
  return (await getSidebar(user)).sharedWithMe;
}

/** Een pagina, bord of item (geen notitie of to-do) dat een collega met jou deelde. */
export interface GedeeldePagina {
  id: string;
  title: string;
  icon: string | null;
  soort: "pagina" | "dashboard" | "bord" | "tabel" | "item";
  updatedAt: string;
  /** Wie hem met jou deelde; bij een oude deling waarvan dat onbekend is, wie hem maakte. */
  owner: { id: string; name: string };
}

/**
 * De pagina's en borden bij Gedeeld met mij, met wie ze deelde (NT-4). Precies wat de zijbalk onder Gedeeld met mij
 * toont: dezelfde bron en dus dezelfde rechten; hier komt alleen de naam erbij. Het laatst gewijzigde staat bovenaan.
 */
export async function paginasMetMij(user: CurrentUser): Promise<GedeeldePagina[]> {
  const mee = (await gedeeldMetMij(user)).filter((p) => !p.note && !p.archived);
  if (!mee.length) return [];
  const ids = mee.map((p) => p.id);
  const [direct, team, info] = await Promise.all([
    db.select({ id: pageGrants.pageId, door: pageGrants.grantedBy }).from(pageGrants).where(and(eq(pageGrants.userId, user.id), inArray(pageGrants.pageId, ids))),
    db.select({ id: pageTeamGrants.pageId, door: pageTeamGrants.grantedBy }).from(pageTeamGrants)
      .innerJoin(spaceMembers, and(eq(spaceMembers.spaceId, pageTeamGrants.spaceId), eq(spaceMembers.userId, user.id)))
      .where(inArray(pageTeamGrants.pageId, ids)),
    db.select({ id: pages.id, updatedAt: pages.updatedAt, maker: pages.createdBy }).from(pages).where(inArray(pages.id, ids)),
  ]);
  const van = new Map(info.map((p) => [p.id, p]));
  // Deelde je hem zelf door met een team, dan telt van wie jij hem kreeg.
  const door = new Map<string, string>();
  for (const g of [...direct, ...team]) if (g.door !== user.id && !door.has(g.id)) door.set(g.id, g.door);
  const wie = (id: string) => door.get(id) ?? van.get(id)!.maker;
  const bekend = mee.filter((p) => van.has(p.id));
  const namen = new Map((bekend.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [...new Set(bekend.map((p) => wie(p.id)))])) : []).map((u) => [u.id, u.name]));
  return bekend
    .map((p) => ({
      id: p.id, title: p.title, icon: p.icon,
      soort: p.board ? ("bord" as const) : p.dashboard ? ("dashboard" as const) : p.kind === "row" ? ("item" as const) : p.kind === "database" ? ("tabel" as const) : ("pagina" as const),
      updatedAt: van.get(p.id)!.updatedAt.toISOString(),
      owner: { id: wie(p.id), name: namen.get(wie(p.id)) ?? "" },
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export type PersoonlijkeLijst = "notes" | "todo" | "calendar";

/** Van wie zijn deze databases de eigen Notities, To Do of Kalender en taken? Per database-id de eigenaar. */
export async function eigenarenVanLijsten(dbIds: string[]): Promise<Map<string, { id: string; name: string; lijst: PersoonlijkeLijst }>> {
  const out = new Map<string, { id: string; name: string; lijst: PersoonlijkeLijst }>();
  const ids = [...new Set(dbIds)];
  if (!ids.length) return out;
  const owners = await db
    .select({ id: users.id, name: users.name, notes: users.notesPageId, todo: users.todoPageId, calendar: users.calendarPageId })
    .from(users)
    .where(or(inArray(users.notesPageId, ids), inArray(users.todoPageId, ids), inArray(users.calendarPageId, ids)));
  for (const o of owners) {
    for (const lijst of ["notes", "todo", "calendar"] as const) {
      const db = o[lijst];
      if (db && ids.includes(db)) out.set(db, { id: o.id, name: o.name, lijst });
    }
  }
  return out;
}

/** Voornaam, voor "Van Nikita". */
export const voornaam = (name: string) => name.trim().split(/\s+/)[0] || name;

/**
 * Waar een collega vindt wat jij net deelde, voor "Nikita ziet dit nu onder …" (besluit 33). Is die collega lid van het
 * team waar de pagina in staat, dan staat hij daar; anders onder Gedeeld met mij, met de nieuwe Notities onder jouw
 * naam. Zonder `pageId` gaat het om een hele lijst.
 */
export async function plekVoorCollega(user: CurrentUser, userId: string, pageId?: string): Promise<string> {
  const { labVoor } = await import("./labs");
  const [nieuw, [pagina]] = await Promise.all([
    labVoor({ id: userId }, "alleen-notities").catch(() => false),
    pageId
      ? db.select({ note: sql<boolean>`${pages.kind} = 'row' AND ${personalListSql}`, team: spaces.name, lid: spaceMembers.userId })
          .from(pages)
          .innerJoin(spaces, eq(spaces.id, pages.spaceId))
          .leftJoin(spaceMembers, and(eq(spaceMembers.spaceId, pages.spaceId), eq(spaceMembers.userId, userId)))
          .where(eq(pages.id, pageId))
      : Promise.resolve([]),
  ]);
  if (pagina?.lid) return pagina.team;
  if (nieuw) return t("delen2.plekNieuw", { jij: voornaam(user.name) });
  return pagina?.note ? t("delen2.plekOud") : t("teller.gedeeldMetMij");
}

/** Hoe een gedeelde notitie of to-do overal heet: "Van Nikita". */
export const vanCollega = (name: string) => t("teller.gedeeldVan", { naam: voornaam(name) });

/** Waar een gedeelde notitie of to-do opent: in Notities & taken, net als via de zijbalk. */
export const gedeeldeNotitieHref = (id: string) => `/notities?notitie=${id}`;
