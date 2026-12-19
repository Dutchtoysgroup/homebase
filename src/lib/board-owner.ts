import "server-only";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, pages, users } from "@/db/schema";
import { AccessError, getPageAccess, getPageAccessCached, inPageAudience, type CurrentUser } from "./access";
import { can } from "./permissions";
import { isBoard } from "./board-model";
import { notify } from "./notifications";
import { STALE_DAYS } from "./board-owner-model";

/**
 * R40: elk bord heeft een eigenaar (standaard de maker). Een bord dat 90 dagen niet is bijgewerkt, wordt gemeld bij
 * die eigenaar met de vraag "Archiveren?". Een gearchiveerd bord staat onder Gearchiveerd op Borden, telt niet meer
 * mee in Mijn werk en herinneringen, en is met één klik terug te zetten.
 *
 * Wie mag wat: de eigenaar en wie volledige toegang tot het bord heeft, mogen de eigenaar wijzigen en archiveren.
 * Eigenaar kan alleen worden wie het bord mag bewerken.
 */

export interface BoardOwnerInfo {
  ownerId: string;
  ownerName: string;
  archivedAt: string | null;
  archivedByName: string | null;
  /** Laatste wijziging aan het bord of een van zijn items. */
  lastActivity: string;
  /** Langer dan 90 dagen niets gebeurd, en niet gearchiveerd. */
  stale: boolean;
  /** Mag jij de eigenaar wijzigen en archiveren? */
  canManage: boolean;
  isOwner: boolean;
  /** R32: dit bord is niet beschikbaar via de API en MCP (zelf), of via zijn ruimte of een pagina erboven. */
  apiBlocked: boolean;
  apiBlockedInherited: boolean;
}

async function log(actor: CurrentUser, action: string, pageId: string, details: Record<string, unknown>) {
  await db.insert(auditLog).values({ actorId: actor.id, action, pageId, details });
}

/** Laatste wijziging aan een bord of zijn items (rijen tellen mee, ook verwijderde). */
// Houd pages.id hier expliciet gekwalificeerd. Drizzle laat bij één
// buitentabel de tabelnaam weg en dan verwijst id naar de rij zelf.
const lastActivitySql = sql<Date>`greatest(${pages.updatedAt}, coalesce((SELECT max(r.updated_at) FROM app_homebase.pages r WHERE r.parent_id = pages.id AND r.kind = 'row'), ${pages.updatedAt}))`;

async function loadBoard(user: CurrentUser, boardId: string, cached = false) {
  const access = cached ? await getPageAccessCached(user, boardId) : await getPageAccess(user, boardId);
  if (access.page.kind !== "database" || !isBoard(access.page.dbSchema)) throw new AccessError("Dit is geen bord.");
  const ownerId = access.page.ownerId ?? access.page.createdBy;
  return { access, ownerId, canManage: ownerId === user.id || can.manage(access.level) };
}

export async function boardOwnerInfo(user: CurrentUser, boardId: string): Promise<BoardOwnerInfo> {
  const { access, ownerId, canManage } = await loadBoard(user, boardId, true);
  const needIds = [
    ...(ownerId === user.id ? [] : [ownerId]),
    ...(access.page.archivedBy && access.page.archivedBy !== user.id ? [access.page.archivedBy] : []),
  ];
  const [[row], names] = await Promise.all([
    db.select({ last: lastActivitySql }).from(pages).where(eq(pages.id, boardId)),
    needIds.length ? db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, needIds)) : Promise.resolve([]),
  ]);
  const nameOf = (id: string) => (id === user.id ? user.name : names.find((n) => n.id === id)?.name);
  const last = new Date(row?.last ?? access.page.updatedAt);
  const archivedAt = access.page.archivedAt;
  return {
    ownerId,
    ownerName: nameOf(ownerId) ?? "Onbekend",
    archivedAt: archivedAt ? archivedAt.toISOString() : null,
    archivedByName: access.page.archivedBy ? nameOf(access.page.archivedBy) ?? null : null,
    lastActivity: last.toISOString(),
    stale: !archivedAt && Date.now() - last.getTime() > STALE_DAYS * 86_400_000,
    canManage,
    isOwner: ownerId === user.id,
    apiBlocked: access.page.apiBlocked,
    apiBlockedInherited: access.space.apiBlocked || access.ancestors.some((a) => a.apiBlocked),
  };
}

/** Wie eigenaar kan worden: actieve collega's die het bord mogen bewerken. */
export async function ownerCandidates(user: CurrentUser, boardId: string) {
  const { access } = await loadBoard(user, boardId);
  const scope = inPageAudience(boardId, "edit");
  if (!access.ancestors.some((p) => p.kind === "row")) {
    const people = await db.select({ id: users.id, name: users.name }).from(users).where(scope);
    return people.sort((a, b) => a.name.localeCompare(b.name, "nl"));
  }
  // Onder een item kan het bovenliggende bord de groep afschermen of
  // alleen-lezen maken. Controleer dan ook de groepsregels per kandidaat.
  const people = await db.select({ id: users.id, name: users.name, isAdmin: users.isAdmin, active: users.active, email: users.email }).from(users).where(scope);
  const ok = await Promise.all(people.map(async (p) => ((await getPageAccess(p, boardId).then((a) => can.edit(a.level), () => false)) ? { id: p.id, name: p.name } : null)));
  return ok.filter((p): p is { id: string; name: string } => !!p).sort((a, b) => a.name.localeCompare(b.name, "nl"));
}

export async function setBoardOwner(user: CurrentUser, boardId: string, newOwnerId: string) {
  const { access, ownerId, canManage } = await loadBoard(user, boardId);
  if (!canManage) throw new AccessError("Alleen de eigenaar en wie volledige toegang heeft, mogen de eigenaar wijzigen.");
  if (newOwnerId === ownerId) return { ownerId };
  const target = await db.query.users.findFirst({ where: eq(users.id, newOwnerId), columns: { id: true, isAdmin: true, active: true, name: true, email: true } });
  if (!target?.active) throw new AccessError("Deze collega bestaat niet of het account staat uit.");
  const level = await getPageAccess(target, boardId).then((a) => a.level, () => null);
  if (!level || !can.edit(level)) throw new AccessError(`${target.name} mag dit bord niet bewerken. Deel het eerst, of kies iemand anders.`);
  await assignBoardOwner(user, { id: boardId, spaceId: access.page.spaceId, ownerId }, newOwnerId);
  return { ownerId: newOwnerId };
}

/** Het eigenlijke overzetten, zonder rechtencontrole (die doet de aanroeper: setBoardOwner, of Werk overdragen). */
export async function assignBoardOwner(actor: CurrentUser, board: { id: string; spaceId: string; ownerId: string }, newOwnerId: string) {
  // Nieuwe eigenaar: de vraag "Archiveren?" mag opnieuw komen.
  await db.update(pages).set({ ownerId: newOwnerId, staleNotifiedAt: null }).where(eq(pages.id, board.id));
  await log(actor, "bord.eigenaar", board.id, { from: board.ownerId, to: newOwnerId });
  await notify({ userIds: [newOwnerId], actor, kind: "boardOwner", pageId: board.id, spaceId: board.spaceId });
}

export async function setBoardArchived(user: CurrentUser, boardId: string, archived: boolean) {
  const { access, canManage } = await loadBoard(user, boardId);
  if (!canManage) throw new AccessError("Alleen de eigenaar en wie volledige toegang heeft, mogen een bord archiveren.");
  if (access.page.deletedAt) throw new AccessError("Dit bord staat in de prullenbak.");
  if (!!access.page.archivedAt === archived) return { archived };
  await db
    .update(pages)
    .set(archived ? { archivedAt: new Date(), archivedBy: user.id } : { archivedAt: null, archivedBy: null, staleNotifiedAt: new Date() })
    .where(eq(pages.id, boardId));
  await log(user, archived ? "bord.gearchiveerd" : "bord.teruggezet", boardId, {});
  return { archived };
}

/** "Nog in gebruik": de vraag verdwijnt, en komt pas terug als het bord weer 90 dagen stil ligt na een wijziging. */
export async function keepBoard(user: CurrentUser, boardId: string) {
  const { canManage } = await loadBoard(user, boardId);
  if (!canManage) throw new AccessError("Alleen de eigenaar en wie volledige toegang heeft, mogen dit.");
  await db.update(pages).set({ staleNotifiedAt: new Date() }).where(eq(pages.id, boardId));
  return { ok: true };
}

/**
 * Elke dag: borden die 90 dagen stil liggen, melden bij de eigenaar. Eén keer per stille periode: is het bord na de
 * melding weer gewijzigd en ligt het daarna weer 90 dagen stil, dan komt de vraag opnieuw.
 */
export async function runStaleBoardCheck(now = new Date()) {
  const cutoff = new Date(now.getTime() - STALE_DAYS * 86_400_000);
  const candidates = await db
    .select({ id: pages.id, spaceId: pages.spaceId, ownerId: sql<string>`coalesce(${pages.ownerId}, ${pages.createdBy})`, last: lastActivitySql, notified: pages.staleNotifiedAt })
    .from(pages)
    .where(and(
      eq(pages.kind, "database"), isNull(pages.deletedAt), isNull(pages.archivedAt),
      // Een recent aangepast bord hoeft zijn items niet meer na te lopen.
      lt(pages.updatedAt, cutoff),
      sql`jsonb_typeof(${pages.dbSchema} #> '{board,groupProperty}') = 'string'`,
    ));
  let sent = 0;
  for (const b of candidates) {
    const last = new Date(b.last);
    if (last >= cutoff) continue;
    if (b.notified && b.notified >= last) continue;
    const [owner] = await db.update(pages).set({ staleNotifiedAt: now }).where(eq(pages.id, b.id))
      .returning({ active: sql<boolean>`EXISTS (SELECT 1 FROM ${users} WHERE ${users.id} = ${b.ownerId} AND ${users.active})` });
    // Eigenaar weg (account uit): niemand om het te vragen. De beheerder ziet het bij Werk overdragen.
    if (!owner?.active) continue;
    const days = Math.floor((now.getTime() - last.getTime()) / 86_400_000);
    await notify({ userIds: [b.ownerId], actor: { id: b.ownerId }, allowSelf: true, kind: "staleBoard", pageId: b.id, spaceId: b.spaceId, details: { days } });
    sent++;
  }
  return { sent };
}

/** Voor Werk overdragen (R37): alle borden waarvan `fromUserId` eigenaar is. */
export async function boardsOwnedBy(fromUserId: string) {
  return db
    .select({ id: pages.id, title: pages.title, spaceId: pages.spaceId, archivedAt: pages.archivedAt })
    .from(pages)
    .where(
      and(
        eq(pages.kind, "database"),
        isNull(pages.deletedAt),
        sql`(${pages.dbSchema} -> 'board') IS NOT NULL`,
        sql`coalesce(${pages.ownerId}, ${pages.createdBy}) = ${fromUserId}`,
      ),
    );
}
