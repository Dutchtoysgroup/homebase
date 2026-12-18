import "server-only";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages, users } from "@/db/schema";
import { archivedRowIds } from "./archive-sql";
import { canSeeRow, type BoardPerms } from "./board-model";
import { dependencyProperty, firstOfType, isFinishedGroup, isSubitemRow, schemaForLevel, statusGroupOf, type DbSchema, type Props } from "./db-model";
import { noteDoneProperty } from "./notes-model";
import type { Task } from "./databases";

export type WaitingItem = { rowId: string; title: string; owners: string[]; otherBlockers: boolean };

type Scope = { schema: DbSchema; perms: BoardPerms };
const strings = (v: unknown) => Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s)) : [];

/** Alleen directe opvolgers. Hergebruik de rechten van Mijn werk en haal alleen borden met Wacht op op. */
export async function addTaskImpact(
  tasks: Task[],
  scopes: Map<string, Scope>,
  assigned: { id: string; db_id: string; props: Props | null }[],
) {
  const mine = new Map(tasks.filter(t => t.kind === "item").map(t => [t.id, t]));
  const fields = new Map<string, string>();
  for (const id of new Set([...mine.values()].map(t => t.databaseId))) {
    const scope = scopes.get(id);
    if (!scope?.schema.board) continue;
    const field = dependencyProperty(scope.schema, id);
    if (field && !scope.perms.hiddenColumns.has(field.id)) fields.set(id, field.id);
  }
  if (!fields.size) return;
  // Lege relaties komen vaak voor. Laat die in de database, zonder per rij alle eigen ids te vergelijken.
  const rows = await db.select({ id: pages.id, boardId: pages.parentId, title: pages.title, props: pages.props })
    .from(pages).where(and(eq(pages.kind, "row"), isNull(pages.deletedAt), or(...[...fields].map(([id, field]) =>
      and(eq(pages.parentId, id), sql`jsonb_typeof(${pages.props}->${field}) = 'array' AND ${pages.props}->${field} <> '[]'::jsonb`)))));
  const candidates = rows.flatMap(row => {
    const boardId = row.boardId!;
    const { schema, perms } = scopes.get(boardId)!;
    const props = row.props as Props;
    if (!canSeeRow(schema, perms, props)) return [];
    const deps = [...new Set(strings(props[fields.get(boardId)!]))].filter(id => id !== row.id);
    const targets = deps.filter(id => mine.get(id)?.databaseId === boardId);
    return targets.length ? [{ row, boardId, deps, targets }] : [];
  });
  if (!candidates.length) return;
  const ids = new Set(candidates.flatMap(c => [c.row.id, ...c.deps]));
  // Zowel mijn eigen items als de gevonden opvolgers zijn al opgehaald. Vraag alleen
  // ontbrekende blokkades op en controleer voor alle rijen dezelfde rechten en archiefstatus.
  const known = new Map<string, { id: string; boardId: string | null; props: unknown }>();
  for (const row of assigned) {
    if (ids.has(row.id) && fields.has(row.db_id)) known.set(row.id, { id: row.id, boardId: row.db_id, props: row.props });
  }
  for (const row of rows) if (ids.has(row.id)) known.set(row.id, row);
  const missing = [...ids].filter(id => !known.has(id));
  const [extra, archived] = await Promise.all([
    missing.length ? db.select({ id: pages.id, boardId: pages.parentId, props: pages.props }).from(pages)
      .where(and(inArray(pages.parentId, [...fields.keys()]), inArray(pages.id, missing), eq(pages.kind, "row"), isNull(pages.deletedAt))) : [],
    archivedRowIds([...ids]),
  ]);

  const visible = new Map<string, { boardId: string; done: boolean; owners: string[] }>();
  const people = new Set<string>();
  for (const row of [...known.values(), ...extra]) {
    const boardId = row.boardId!;
    const { schema, perms } = scopes.get(boardId)!;
    const props = (row.props ?? {}) as Props;
    if (archived.has(row.id) || !canSeeRow(schema, perms, props)) continue;
    const level = schemaForLevel(schema, isSubitemRow(schema, props));
    const status = firstOfType(level, "status");
    const box = status ? null : noteDoneProperty(level);
    if ((status && perms.hiddenColumns.has(status.id)) || (box && perms.hiddenColumns.has(box.id))) continue;
    const done = status ? isFinishedGroup(statusGroupOf(status, props[status.id] ?? null)) : !!box && props[box.id] === true;
    const owners = [...new Set(level.properties.filter(p => p.type === "person" && !perms.hiddenColumns.has(p.id)).flatMap(p => strings(props[p.id])))];
    owners.forEach(id => people.add(id));
    visible.set(row.id, { boardId, done, owners });
  }
  const names = new Map(people.size ? (await db.select({ id: users.id, name: users.name }).from(users)
    .where(inArray(users.id, [...people]))).map(u => [u.id, u.name]) : []);
  for (const { row, boardId, deps, targets } of candidates) {
    const item = visible.get(row.id);
    if (!item || item.done || deps.some(id => visible.get(id)?.boardId !== boardId)) continue;
    const remaining = deps.filter(id => !visible.get(id)!.done);
    for (const id of targets) {
      if (!remaining.includes(id)) continue;
      const task = mine.get(id)!;
      (task.waitingItems ??= []).push({
        rowId: row.id, title: row.title, owners: item.owners.flatMap(person => names.get(person) ?? []),
        otherBlockers: remaining.length > 1,
      });
    }
  }
}
