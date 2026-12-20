import "server-only";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { placementChannel } from "./live";
import { boardPlacements, pages } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { archivedRowIds } from "./archive-sql";
import { canSeeRow, groupPropertyOf, isBoard, redactProps, redactSchema } from "./board-model";
import { databaseScope, databaseScopes, databaseTitles } from "./databases";
import { firstOfType, isSubitemRow, schemaForLevel, type DateValue, type Props } from "./db-model";
import { statusDueProperty } from "./notes-model";
import { can } from "./permissions";
import { t } from "./teksten";

export const placementInput = z.object({
  boardId: z.uuid(), rowId: z.uuid(), groupId: z.string().min(1).max(100), position: z.number().int().min(0).max(1000000),
});

/**
 * Geplaatste items van andere borden op dit bord, met wat het bord nodig heeft om ze als gewone rij te tekenen
 * (besluit 27, BO-12): de status met kleur en statusgroep, de deadline als datumwaarde en de eigenaar. Alles zoals jij
 * het op het bronbord mag zien.
 */
export async function placementRows(user: CurrentUser, boardId: string, checked?: Awaited<ReturnType<typeof databaseScope>>) {
  const target = checked ?? await databaseScope(user, boardId);
  if (!isBoard(target.schema)) throw new AccessError();
  const links = await db.select({ placement: boardPlacements, title: pages.title, props: pages.props, sourceId: pages.parentId })
    .from(boardPlacements).innerJoin(pages, eq(boardPlacements.rowId, pages.id))
    .where(and(eq(boardPlacements.boardId, boardId), isNull(pages.deletedAt), eq(pages.kind, "row")))
    .orderBy(asc(boardPlacements.position), desc(boardPlacements.placedAt));
  if (!links.length) return [];
  const [sources, archived] = await Promise.all([
    databaseScopes(user, [...new Set(links.map(l => l.sourceId!))]),
    archivedRowIds(links.map(l => l.placement.rowId)),
  ]);
  const titles = await databaseTitles([...sources.keys()]);
  const groups = groupPropertyOf(target.schema)?.options ?? [];
  return links.flatMap(({ placement: p, title, sourceId, props }) => {
    const source = sourceId && sources.get(sourceId);
    if (!source || !sourceId || !source.schema.board || sourceId === boardId || archived.has(p.rowId) ||
      !groups.some(g => g.id === p.groupId && !g.archive) || target.perms.hiddenGroups.has(p.groupId) ||
      !canSeeRow(source.schema, source.perms, props as Props)) return [];
    const fields = schemaForLevel(redactSchema(source.schema, source.perms), isSubitemRow(source.schema, props as Props));
    const values = redactProps((props ?? {}) as Props, source.perms);
    const status = firstOfType(fields, "status");
    const date = statusDueProperty(fields);
    const owner = firstOfType(fields, "person");
    const option = status?.options?.find(o => o.id === values[status.id]);
    const dueValue = date ? (values[date.id] as DateValue | null) ?? null : null;
    const owners = owner && Array.isArray(values[owner.id]) ? (values[owner.id] as string[]) : [];
    return [{
      boardId, rowId: p.rowId, title, sourceId, sourceTitle: titles[sourceId], groupId: p.groupId, position: p.position,
      status: option?.name ?? null,
      due: dueValue?.start ?? null,
      editable: can.edit(target.level) && !target.perms.readOnlyGroups.has(p.groupId),
      statusColor: option?.color ?? null,
      statusGroup: option?.group ?? null,
      dueValue,
      owners,
    }];
  });
}

export type Placement = Awaited<ReturnType<typeof placementRows>>[number];

/** Voor de API en de MCP (`list_placed_items`): hetzelfde antwoord als voorheen, zonder de velden voor het raster. */
export async function listPlacements(user: CurrentUser, boardId: string, checked?: Awaited<ReturnType<typeof databaseScope>>) {
  return (await placementRows(user, boardId, checked)).map(({ statusColor: _c, statusGroup: _g, dueValue: _d, owners: _o, ...rest }) => rest);
}

async function editableTarget(user: CurrentUser, boardId: string) {
  const { schema, level, perms } = await databaseScope(user, boardId);
  const { page } = await getPageAccess(user, boardId);
  if (!schema.board || !can.edit(level) || page.deletedAt || page.archivedAt) throw new AccessError();
  return (group: string, adding = false) => {
    if (perms.hiddenGroups.has(group) || perms.readOnlyGroups.has(group) ||
      (adding && !groupPropertyOf(schema)?.options?.some(g => g.id === group && !g.archive))) throw new AccessError();
  };
}

export async function placeItem(user: CurrentUser, input: z.infer<typeof placementInput>) {
  const values = placementInput.parse(input);
  const { boardId, rowId, groupId } = values;
  const check = await editableTarget(user, boardId);
  check(groupId, true);
  const { page } = await getPageAccess(user, rowId);
  if (page.kind !== "row" || !page.parentId || page.parentId === boardId || page.deletedAt ||
    !(await databaseScope(user, page.parentId)).schema.board || (await archivedRowIds([rowId])).size) {
    throw new AccessError(t("plaats.anders"));
  }
  return db.transaction(async tx => {
    const where = and(eq(boardPlacements.boardId, boardId), eq(boardPlacements.rowId, rowId));
    const [existing] = await tx.select().from(boardPlacements).where(where).for("update");
    if (existing) {
      check(existing.groupId);
      await tx.update(boardPlacements).set({ ...values, placedAt: new Date() }).where(where);
    } else await tx.insert(boardPlacements).values(values);
    await tx.execute(sql`select pg_notify('homebase_db', ${placementChannel(boardId)})`);
    return values;
  });
}

export async function unplaceItem(user: CurrentUser, boardId: string, rowId: string) {
  const check = await editableTarget(user, boardId);
  await getPageAccess(user, rowId);
  return db.transaction(async tx => {
    const where = and(eq(boardPlacements.boardId, boardId), eq(boardPlacements.rowId, rowId));
    const [existing] = await tx.select().from(boardPlacements).where(where).for("update");
    if (!existing) throw new AccessError();
    check(existing.groupId);
    await tx.delete(boardPlacements).where(where);
    await tx.execute(sql`select pg_notify('homebase_db', ${placementChannel(boardId)})`);
    return { boardId, rowId };
  });
}
