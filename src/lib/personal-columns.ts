import "server-only";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { pages, personalCells, personalColumns } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { canSeeRow, isBoard } from "./board-model";
import { databaseScope } from "./databases";
import type { Props } from "./db-model";
import { t } from "./teksten";

export const columnInput = z.object({ boardId: z.uuid(), columnId: z.uuid().optional(), name: z.string().trim().min(1).max(64) });
export const cellInput = z.object({ boardId: z.uuid(), columnId: z.uuid(), rowId: z.uuid(), value: z.string().trim().max(1000),
  /** Alleen wijzigen als dit er nu staat (Ongedaan maken: wat je intussen elders wijzigde, blijft staan). */
  expected: z.string().trim().max(1000).optional() });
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
  return db.transaction(async (tx) => {
    const cells = await tx.select({ rowId: personalCells.rowId, value: personalCells.value }).from(personalCells)
      .innerJoin(personalColumns, eq(personalColumns.id, personalCells.columnId))
      .where(owned(user, boardId, z.uuid().parse(columnId)));
    const [deleted] = await tx.delete(personalColumns).where(owned(user, boardId, columnId))
      .returning({ id: personalColumns.id, name: personalColumns.name, createdAt: personalColumns.createdAt });
    if (!deleted) throw new AccessError();
    return { id: deleted.id, name: deleted.name, createdAt: deleted.createdAt.toISOString(), values: Object.fromEntries(cells.map(c => [c.rowId, c.value])) };
  });
}

export const restoreInput = z.object({
  id: z.uuid(), name: z.string().trim().min(1).max(64), createdAt: z.iso.datetime(), values: z.record(z.uuid(), z.string().max(1000)),
});

/** Een net verwijderde kolom terugzetten (Ongedaan maken): op dezelfde plek, met alle waarden van items die er nog zijn. */
export async function restorePrivateColumn(user: CurrentUser, boardId: string, input: z.infer<typeof restoreInput>) {
  const { id, name, createdAt, values } = restoreInput.parse(input);
  await scope(user, boardId);
  return db.transaction(async (tx) => {
    const [column] = await tx.insert(personalColumns).values({ id, boardId, userId: user.id, name, createdAt: new Date(createdAt) })
      .onConflictDoNothing().returning({ id: personalColumns.id, name: personalColumns.name });
    if (!column) throw new AccessError(t("prive.naamFout"));
    const ids = Object.keys(values);
    const rows = ids.length ? await tx.select({ id: pages.id }).from(pages).where(and(inArray(pages.id, ids), eq(pages.parentId, boardId), eq(pages.kind, "row"))) : [];
    if (rows.length) await tx.insert(personalCells).values(rows.map(r => ({ columnId: id, rowId: r.id, value: values[r.id]! })));
    return column;
  });
}

export async function setPrivateCell(user: CurrentUser, input: z.infer<typeof cellInput>) {
  const { boardId, rowId, columnId, value, expected } = cellInput.parse(input);
  const [{ schema, perms }, [column], [row]] = await Promise.all([
    scope(user, boardId),
    db.select({ id: personalColumns.id }).from(personalColumns).where(owned(user, boardId, columnId)),
    db.select({ props: pages.props }).from(pages)
      .where(and(eq(pages.id, rowId), eq(pages.parentId, boardId), eq(pages.kind, "row"), isNull(pages.deletedAt))),
  ]);
  if (!column || !row || !canSeeRow(schema, perms, row.props as Props)) throw new AccessError();
  if (expected !== undefined) {
    const [now] = await db.select({ value: personalCells.value }).from(personalCells)
      .where(and(eq(personalCells.columnId, columnId), eq(personalCells.rowId, rowId)));
    if ((now?.value ?? "") !== expected) return { columnId, rowId, value: now?.value ?? "", changed: false };
  }
  if (value) {
    await db.insert(personalCells).values({ columnId, rowId, value })
      .onConflictDoUpdate({ target: [personalCells.columnId, personalCells.rowId], set: { value } });
  } else {
    await db.delete(personalCells).where(and(eq(personalCells.columnId, columnId), eq(personalCells.rowId, rowId)));
  }
  return { columnId, rowId, value, changed: true };
}
