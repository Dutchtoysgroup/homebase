import "server-only";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { pages, personalCells, personalColumns } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { canSeeRow, isBoard } from "./board-model";
import { databaseScope } from "./databases";
import type { Props } from "./db-model";
import { t } from "./teksten";

export const columnInput = z.object({ boardId: z.uuid(), columnId: z.uuid().optional(), name: z.string().trim().min(1).max(64) });
export const cellInput = z.object({ boardId: z.uuid(), columnId: z.uuid(), rowId: z.uuid(), value: z.string().trim().max(1000) });
export type PrivateColumn = { id: string; name: string; values: Record<string, string> };

async function scope(user: CurrentUser, boardId: string) {
  const { schema, perms } = await databaseScope(user, boardId);
  if (!isBoard(schema)) throw new AccessError();
  return { schema, perms };
}

// Ook een beheerder kan uitsluitend de eigen kolommen benaderen.
const owned = (user: CurrentUser, boardId: string, id?: string) =>
  and(eq(personalColumns.boardId, boardId), eq(personalColumns.userId, user.id), id ? eq(personalColumns.id, id) : undefined);

export async function listPrivateColumns(user: CurrentUser, boardId: string, checked?: Awaited<ReturnType<typeof databaseScope>>): Promise<PrivateColumn[]> {
  const { schema, perms } = checked ?? await scope(user, boardId);
  const columns = await db.select({ id: personalColumns.id, name: personalColumns.name }).from(personalColumns)
    .where(owned(user, boardId)).orderBy(asc(personalColumns.createdAt));
  if (!columns.length) return [];
  const cells = await db.select({ cell: personalCells, props: pages.props }).from(personalCells)
    .innerJoin(pages, eq(pages.id, personalCells.rowId))
    .where(and(inArray(personalCells.columnId, columns.map(c => c.id)), eq(pages.parentId, boardId), eq(pages.kind, "row"), isNull(pages.deletedAt)));
  const byId = new Map(columns.map(c => [c.id, { ...c, values: {} as Record<string, string> }]));
  for (const { cell, props } of cells) {
    if (canSeeRow(schema, perms, props as Props)) byId.get(cell.columnId)!.values[cell.rowId] = cell.value;
  }
  return [...byId.values()];
}

export async function savePrivateColumn(user: CurrentUser, input: z.infer<typeof columnInput>) {
  const { boardId, columnId, name } = columnInput.parse(input);
  await scope(user, boardId);
  const projection = { id: personalColumns.id, name: personalColumns.name };
  try {
    const [saved] = columnId
      ? await db.update(personalColumns).set({ name }).where(owned(user, boardId, columnId)).returning(projection)
      : await db.insert(personalColumns).values({ boardId, userId: user.id, name }).onConflictDoNothing().returning(projection);
    if (!saved) throw new AccessError(t("prive.naamFout"));
    return saved;
  } catch (e) {
    if (e instanceof Error && (e.cause as { code?: string })?.code === "23505") throw new AccessError(t("prive.naamFout"));
    throw e;
  }
}

export async function deletePrivateColumn(user: CurrentUser, boardId: string, columnId: string) {
  await scope(user, boardId);
  const [deleted] = await db.delete(personalColumns).where(owned(user, boardId, z.uuid().parse(columnId))).returning({ id: personalColumns.id });
  if (!deleted) throw new AccessError();
  return deleted;
}

export async function setPrivateCell(user: CurrentUser, input: z.infer<typeof cellInput>) {
  const { boardId, rowId, columnId, value } = cellInput.parse(input);
  const [{ schema, perms }, [column], [row]] = await Promise.all([
    scope(user, boardId),
    db.select({ id: personalColumns.id }).from(personalColumns).where(owned(user, boardId, columnId)),
    db.select({ props: pages.props }).from(pages)
      .where(and(eq(pages.id, rowId), eq(pages.parentId, boardId), eq(pages.kind, "row"), isNull(pages.deletedAt))),
  ]);
  if (!column || !row || !canSeeRow(schema, perms, row.props as Props)) throw new AccessError();
  if (value) {
    await db.insert(personalCells).values({ columnId, rowId, value })
      .onConflictDoUpdate({ target: [personalCells.columnId, personalCells.rowId], set: { value } });
  } else {
    await db.delete(personalCells).where(and(eq(personalCells.columnId, columnId), eq(personalCells.rowId, rowId)));
  }
  return { columnId, rowId, value };
}
