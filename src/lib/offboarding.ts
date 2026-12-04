import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, boardAutomations, pages, reminders, rowAssignees, spaceMembers, spaces, users } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { can } from "./permissions";
import { dbSchemaSchema, firstOfType, isFinishedGroup, isSubitemRow, schemaForLevel, statusGroupOf } from "./db-model";

/**
 * R37: Werk overdragen bij vertrek, in één keer. Binnen de teamruimtes die je mag beheren (een beheerder: alle
 * teamruimtes) gaat naar de opvolger:
 *  1. het open werk: in elk open item en subitem komt de opvolger op de plek van de vertrekker in de personenkolommen;
 *  2. de automatiseringen die de vertrekker maakte (die draaien met de rechten van de maker, en stoppen anders);
 *  3. het eigenaarschap van borden (R40).
 * Alleen waar de opvolger het bord mag bewerken; de rest wordt overgeslagen en genoemd.
 *
 * Wat privé is, gaat niet mee: persoonlijke herinneringen op items vervallen (het scherm waarschuwt), en de
 * privé-ruimte (notities, to-do's, eigen pagina's) verhuist alleen als een beheerder daar uitdrukkelijk voor kiest.
 * Een beheerder kan het account daarna uitzetten.
 *
 * Externe weergaven (4.11) bestaan nog niet; als ze er komen, horen ze hier ook bij.
 */

export interface OffboardingScope {
  /** Teamruimtes waarin overgedragen wordt. */
  spaces: { id: string; name: string }[];
}

export interface OffboardingPreview extends OffboardingScope {
  person: { id: string; name: string; active: boolean };
  /** Open items en subitems met de vertrekker in een personenkolom. */
  openItems: number;
  automations: { id: string; name: string; boardId: string; boardTitle: string }[];
  boards: { id: string; title: string; archived: boolean }[];
  /** Persoonlijke herinneringen op items: die gaan niet mee (privé). */
  privateReminders: number;
  /** Alleen voor beheerders: pagina's in de privé-ruimte (incl. notities en to-do's). */
  privatePages: number | null;
  isAdmin: boolean;
}

export interface OffboardingResult {
  items: { moved: number; skipped: number; notAllowed: number };
  automations: { moved: number; skipped: string[] };
  boards: { moved: number; skipped: string[] };
  privatePages: { containerId: string; count: number } | null;
  deactivated: boolean;
}

async function scopeFor(actor: CurrentUser, spaceId?: string): Promise<OffboardingScope> {
  if (!actor.active) throw new AccessError("Je account staat uit.");
  let list: { id: string; name: string }[];
  if (actor.isAdmin) {
    list = await db.select({ id: spaces.id, name: spaces.name }).from(spaces).where(and(eq(spaces.kind, "team"), isNull(spaces.deletedAt)));
  } else {
    const rows = await db
      .select({ id: spaces.id, name: spaces.name, level: spaceMembers.level })
      .from(spaceMembers)
      .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
      .where(and(eq(spaceMembers.userId, actor.id), eq(spaces.kind, "team"), isNull(spaces.deletedAt)));
    list = rows.filter((r) => can.manage(r.level)).map(({ id, name }) => ({ id, name }));
  }
  if (spaceId) {
    list = list.filter((s) => s.id === spaceId);
    if (!list.length) throw new AccessError("Alleen teamleads en leden met volledige toegang mogen werk in deze ruimte overdragen.");
  }
  if (!list.length) throw new AccessError("Je beheert geen gedeelde ruimte, dus je kunt geen werk overdragen.");
  return { spaces: list.sort((a, b) => a.name.localeCompare(b.name, "nl")) };
}

async function person(id: string) {
  const u = await db.query.users.findFirst({ where: eq(users.id, id), columns: { id: true, name: true, active: true, isAdmin: true, email: true } });
  if (!u) throw new AccessError("Deze collega bestaat niet.");
  return u;
}

/** Open items en subitems in deze ruimtes met `fromUserId` in een personenkolom, met de wijziging die erbij hoort. */
async function openWork(spaceIds: string[], fromUserId: string, toUserId: string | null) {
  if (!spaceIds.length) return { open: [] as { id: string; boardId: string; patch: Record<string, string[]> }[], done: 0 };
  const rows = await db.execute<{ id: string; board_id: string; props: Record<string, unknown> | null; db_schema: unknown }>(sql`
    SELECT r.id, d.id AS board_id, r.props, d.db_schema
    FROM ${pages} r
    JOIN ${pages} d ON d.id = r.parent_id AND d.kind = 'database' AND d.deleted_at IS NULL
    WHERE r.space_id IN (${sql.join(spaceIds.map((s) => sql`${s}::uuid`), sql`, `)}) AND r.kind = 'row' AND r.deleted_at IS NULL
      AND r.id IN (SELECT a.row_id FROM ${rowAssignees} a WHERE a.user_id = ${fromUserId})`);
  const open: { id: string; boardId: string; patch: Record<string, string[]> }[] = [];
  let done = 0;
  for (const r of rows) {
    const parsed = dbSchemaSchema.safeParse(r.db_schema);
    if (!parsed.success) continue;
    const props = (r.props ?? {}) as Record<string, never>;
    const schema = schemaForLevel(parsed.data, isSubitemRow(parsed.data, props));
    const status = firstOfType(schema, "status");
    if (status && isFinishedGroup(statusGroupOf(status, props[status.id] ?? null))) {
      done++;
      continue;
    }
    const patch: Record<string, string[]> = {};
    for (const p of parsed.data.properties) {
      if (p.type !== "person") continue;
      const ids = Array.isArray(props[p.id]) ? (props[p.id] as string[]) : [];
      if (!ids.includes(fromUserId)) continue;
      patch[p.id] = toUserId ? [...new Set(ids.map((x) => (x === fromUserId ? toUserId : x)))] : ids;
    }
    if (Object.keys(patch).length) open.push({ id: r.id, boardId: r.board_id, patch });
  }
  return { open, done };
}

async function boardsIn(spaceIds: string[]) {
  if (!spaceIds.length) return [];
  return db
    .select({ id: pages.id, title: pages.title, spaceId: pages.spaceId, ownerId: sql<string>`coalesce(${pages.ownerId}, ${pages.createdBy})`, archivedAt: pages.archivedAt })
    .from(pages)
    .where(and(inArray(pages.spaceId, spaceIds), eq(pages.kind, "database"), isNull(pages.deletedAt), sql`(${pages.dbSchema} -> 'board') IS NOT NULL`));
}

export async function offboardingPreview(actor: CurrentUser, fromUserId: string, opts: { spaceId?: string } = {}): Promise<OffboardingPreview> {
  const scope = await scopeFor(actor, opts.spaceId);
  const from = await person(fromUserId);
  const ids = scope.spaces.map((s) => s.id);
  const [work, boards, [rem]] = await Promise.all([
    openWork(ids, from.id, null),
    boardsIn(ids),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(reminders)
      .innerJoin(pages, eq(pages.id, reminders.pageId))
      .where(and(eq(reminders.userId, from.id), eq(pages.kind, "row"), isNull(pages.deletedAt))),
  ]);
  const boardIds = boards.map((b) => b.id);
  const autos = boardIds.length
    ? await db
        .select({ id: boardAutomations.id, name: boardAutomations.name, boardId: boardAutomations.pageId })
        .from(boardAutomations)
        .where(and(eq(boardAutomations.createdBy, from.id), inArray(boardAutomations.pageId, boardIds)))
    : [];
  let privatePages: number | null = null;
  if (actor.isAdmin && !opts.spaceId) {
    const [p] = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM ${pages} p JOIN ${spaces} s ON s.id = p.space_id
      WHERE s.kind = 'private' AND s.owner_id = ${from.id} AND p.deleted_at IS NULL AND p.kind <> 'row'`);
    privatePages = p?.n ?? 0;
  }
  const title = new Map(boards.map((b) => [b.id, b.title || "Naamloos"]));
  return {
    ...scope,
    person: { id: from.id, name: from.name, active: from.active },
    openItems: work.open.length,
    automations: autos.map((a) => ({ id: a.id, name: a.name || "Naamloos", boardId: a.boardId, boardTitle: title.get(a.boardId) ?? "" })),
    boards: boards.filter((b) => b.ownerId === from.id).map((b) => ({ id: b.id, title: b.title || "Naamloos", archived: !!b.archivedAt })),
    privateReminders: rem?.n ?? 0,
    privatePages,
    isAdmin: actor.isAdmin,
  };
}

export async function transferAllWork(
  actor: CurrentUser,
  input: {
    fromUserId: string;
    toUserId: string;
    spaceId?: string;
    items?: boolean;
    automations?: boolean;
    boards?: boolean;
    /** Alleen beheerders: de privé-ruimte verhuizen naar deze ruimte (zie admin.transferWork). */
    privatePagesTo?: string | null;
    /** Alleen beheerders: het account daarna uitzetten. */
    deactivate?: boolean;
  },
): Promise<OffboardingResult> {
  const scope = await scopeFor(actor, input.spaceId);
  if (input.fromUserId === input.toUserId) throw new AccessError("Kies een andere collega om het werk aan over te dragen.");
  if ((input.privatePagesTo || input.deactivate) && !actor.isAdmin) throw new AccessError("Alleen beheerders mogen de privé-ruimte verhuizen of een account uitzetten.");
  const [from, to] = await Promise.all([person(input.fromUserId), person(input.toUserId)]);
  if (!to.active) throw new AccessError("Het account van de opvolger staat uit.");

  const editCache = new Map<string, boolean>();
  const canEdit = async (who: CurrentUser, boardId: string) => {
    const key = `${who.id}:${boardId}`;
    if (!editCache.has(key)) editCache.set(key, await getPageAccess(who, boardId).then((a) => can.edit(a.level) && !a.page.deletedAt, () => false));
    return editCache.get(key)!;
  };

  const result: OffboardingResult = {
    items: { moved: 0, skipped: 0, notAllowed: 0 },
    automations: { moved: 0, skipped: [] },
    boards: { moved: 0, skipped: [] },
    privatePages: null,
    deactivated: false,
  };

  // 0. Eerst (als een beheerder dat kiest) de privé-ruimte verhuizen: borden daarin kunnen dan meteen mee.
  if (input.privatePagesTo) {
    const { transferWork } = await import("./admin");
    result.privatePages = await transferWork(actor, { fromUserId: from.id, toSpaceId: input.privatePagesTo, deactivate: false });
    if (!scope.spaces.some((s) => s.id === input.privatePagesTo)) {
      const [s] = await db.select({ id: spaces.id, name: spaces.name, kind: spaces.kind }).from(spaces).where(eq(spaces.id, input.privatePagesTo));
      if (s?.kind === "team") scope.spaces.push({ id: s.id, name: s.name });
    }
  }
  const ids = scope.spaces.map((s) => s.id);

  // 1. Open items en subitems. Door wie het mag; anders (alleen bij een beheerder) door de opvolger zelf, die het
  //    bord moet kunnen bewerken: het werk komt dan in het activiteitenlog als "Werk overdragen".
  if (input.items !== false) {
    const { updateRow } = await import("./databases");
    const work = await openWork(ids, from.id, to.id);
    result.items.skipped = work.done;
    for (const r of work.open) {
      if (!(await canEdit(to, r.boardId))) {
        result.items.notAllowed++;
        continue;
      }
      const by = (await canEdit(actor, r.boardId)) ? actor : actor.isAdmin ? to : null;
      if (!by) {
        result.items.notAllowed++;
        continue;
      }
      try {
        await updateRow(by, r.id, { props: r.patch }, { via: "Werk overdragen" });
        result.items.moved++;
      } catch {
        result.items.notAllowed++;
      }
    }
  }

  const boards = await boardsIn(ids);
  const title = new Map(boards.map((b) => [b.id, b.title || "Naamloos"]));

  // 2. Automatiseringen: draaien voortaan met de rechten van de opvolger.
  if (input.automations !== false && boards.length) {
    const autos = await db
      .select({ id: boardAutomations.id, name: boardAutomations.name, boardId: boardAutomations.pageId })
      .from(boardAutomations)
      .where(and(eq(boardAutomations.createdBy, from.id), inArray(boardAutomations.pageId, boards.map((b) => b.id))));
    for (const a of autos) {
      if (!(await canEdit(to, a.boardId))) {
        result.automations.skipped.push(`${a.name || "Naamloos"} (${title.get(a.boardId)})`);
        continue;
      }
      await db.update(boardAutomations).set({ createdBy: to.id, lastError: null, updatedAt: new Date() }).where(eq(boardAutomations.id, a.id));
      result.automations.moved++;
    }
  }

  // 3. Bordeigenaar (R40).
  if (input.boards !== false) {
    const { assignBoardOwner } = await import("./board-owner");
    for (const b of boards.filter((x) => x.ownerId === from.id)) {
      if (!(await canEdit(to, b.id))) {
        result.boards.skipped.push(title.get(b.id)!);
        continue;
      }
      await assignBoardOwner(actor, b, to.id);
      result.boards.moved++;
    }
  }

  if (input.deactivate) {
    await db.update(users).set({ active: false }).where(eq(users.id, from.id));
    result.deactivated = true;
  }

  await db.insert(auditLog).values({
    actorId: actor.id,
    action: "werk.vertrek_overgedragen",
    subjectUserId: from.id,
    spaceId: input.spaceId ?? null,
    details: { to: to.id, items: result.items, automations: result.automations.moved, boards: result.boards.moved, privatePages: result.privatePages?.count ?? null, deactivated: result.deactivated },
  });
  return result;
}

/** Het resultaat als korte zinnen, voor het scherm en de API. */
export function describeResult(r: OffboardingResult, toName: string): string[] {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const out = [`${n(r.items.moved, "open item", "open items")} op naam van ${toName}.`];
  if (r.items.skipped) out.push(`${n(r.items.skipped, "item was", "items waren")} al klaar en ${r.items.skipped === 1 ? "bleef" : "bleven"} staan.`);
  if (r.items.notAllowed) out.push(`${n(r.items.notAllowed, "item", "items")} niet overgedragen: ${toName} mag dat bord niet bewerken.`);
  if (r.automations.moved || r.automations.skipped.length) out.push(`${n(r.automations.moved, "automatisering", "automatiseringen")} overgezet.${r.automations.skipped.length ? ` Niet: ${r.automations.skipped.join(", ")}.` : ""}`);
  if (r.boards.moved || r.boards.skipped.length) out.push(`${toName} is eigenaar van ${n(r.boards.moved, "bord", "borden")}.${r.boards.skipped.length ? ` Niet: ${r.boards.skipped.join(", ")}.` : ""}`);
  if (r.privatePages) out.push(`${n(r.privatePages.count, "pagina", "pagina's")} uit de privé-ruimte verhuisd.`);
  if (r.deactivated) out.push("Het account staat uit.");
  return out;
}
