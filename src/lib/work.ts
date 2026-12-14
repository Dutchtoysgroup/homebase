import "server-only";
import { archivedRowIds } from "./archive-sql";
import { and, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { comments, pageFollows, pages, rowAssignees, users } from "@/db/schema";
import type { CurrentUser } from "./access";
import { canSeeRow } from "./board-model";
import { commentExcerpt } from "./comment-format";
import { dayKey, type Props } from "./db-model";
import { chartSource } from "./charts";
import { ME, MAX_WORK_BOARDS, battery, deadlinesThisWeek, personWork, resolvePeople, workItems, workload, type WorkItem, type WorkKind } from "./work-blocks";

/**
 * Werkblokken op de server (plan 4.8 punt 3): de recente updates van borden voor het blok, en alle werkblokken voor de
 * API en de MCP, met de rechten van wie het vraagt.
 */

export interface BoardUpdate {
  id: string;
  boardId: string;
  boardTitle: string;
  rowId: string;
  rowTitle: string;
  authorName: string;
  automation: string | null;
  excerpt: string;
  at: string;
  reply: boolean;
}

/** De nieuwste updates (en antwoorden) op items van deze borden. Items en borden die je niet mag zien, vallen weg. */
export async function recentBoardUpdates(user: CurrentUser, boardIds: string[], limit = 10): Promise<BoardUpdate[]> {
  const { databaseScope } = await import("./databases");
  const n = Math.min(Math.max(limit, 1), 50);
  const out: BoardUpdate[] = [];
  for (const boardId of [...new Set(boardIds)].slice(0, MAX_WORK_BOARDS)) {
    let scope;
    try {
      scope = await databaseScope(user, boardId);
    } catch {
      continue;
    }
    const [board] = await db.select({ title: pages.title }).from(pages).where(eq(pages.id, boardId));
    const rows = await db
      .select({ c: comments, rowTitle: pages.title, props: pages.props, author: users.name })
      .from(comments)
      .innerJoin(pages, and(eq(pages.id, comments.pageId), eq(pages.parentId, boardId), eq(pages.kind, "row"), isNull(pages.deletedAt)))
      .innerJoin(users, eq(users.id, comments.authorId))
      .orderBy(desc(comments.createdAt))
      .limit(n * 3);
    // Gearchiveerde items (1.64) laten we weg; alleen de opgehaalde rijen nakijken.
    const archived = await archivedRowIds(rows.map((r) => r.c.pageId));
    for (const r of rows) {
      if (archived.has(r.c.pageId)) continue;
      if (!canSeeRow(scope.schema, scope.perms, (r.props as Props | null) ?? {})) continue;
      out.push({
        id: r.c.id,
        boardId,
        boardTitle: board?.title || "Naamloos",
        rowId: r.c.pageId,
        rowTitle: r.rowTitle || "Naamloos",
        authorName: r.author,
        automation: r.c.automation,
        excerpt: commentExcerpt(r.c.body),
        at: r.c.createdAt.toISOString(),
        reply: Boolean(r.c.parentId),
      });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, n);
}

export interface BoardWorkInput {
  kind: WorkKind;
  boardIds: string[];
  /** Gebruikers-id's, of "@me" voor jezelf (bij person en workload). */
  people?: string[];
  /** Bij deadlines: ook wat te laat is (standaard aan). */
  overdue?: boolean;
  limit?: number;
}

const brief = (i: WorkItem, names: Record<string, string>) => ({
  board: i.boardTitle,
  rowId: i.rowId,
  title: i.title,
  parent: i.parentTitle,
  due: i.due,
  status: i.status?.label ?? null,
  people: i.people.map((p) => names[p] ?? p),
});

export async function boardWork(user: CurrentUser, input: BoardWorkInput) {
  const ids = [...new Set(input.boardIds)].slice(0, MAX_WORK_BOARDS);
  if (input.kind === "updates") return { kind: input.kind, updates: await recentBoardUpdates(user, ids, input.limit ?? 10) };
  const sources = await Promise.all(ids.map((id) => chartSource(user, id)));
  const names = Object.assign({}, ...sources.map((s) => s.people ?? {})) as Record<string, string>;
  const items = workItems(sources);
  const today = dayKey(new Date());
  const people = resolvePeople(input.people?.length ? input.people : [ME], user.id);
  switch (input.kind) {
    case "person":
      return { kind: input.kind, people: people.map((p) => names[p] ?? p), sections: personWork(items, people, today).map((s) => ({ label: s.label, items: s.items.map((i) => brief(i, names)) })) };
    case "workload":
      return { kind: input.kind, people: workload(items, today, input.people?.length ? people : []).map((r) => ({ ...r, name: names[r.person] ?? r.person })) };
    case "battery":
      return { kind: input.kind, boards: battery(sources, items) };
    case "deadlines": {
      const d = deadlinesThisWeek(items, today, input.overdue ?? true);
      return { kind: input.kind, overdue: d.overdue.map((i) => brief(i, names)), week: d.week.map((i) => brief(i, names)) };
    }
  }
}

/**
 * Updates van anderen op items waar jij in een personenkolom staat of die je volgt (Overzicht, plan 4.8): nieuwste
 * eerst. Items die je niet (meer) mag zien, vallen weg.
 */
export async function myRecentUpdates(user: CurrentUser, limit = 6): Promise<BoardUpdate[]> {
  const n = Math.min(Math.max(limit, 1), 30);
  const board = sql<string>`(select b.title from app_homebase.pages b where b.id = ${pages.parentId})`;
  const rows = await db
    .select({ c: comments, rowTitle: pages.title, boardId: pages.parentId, boardTitle: board, props: pages.props, author: users.name })
    .from(comments)
    .innerJoin(pages, and(eq(pages.id, comments.pageId), eq(pages.kind, "row"), isNull(pages.deletedAt)))
    .innerJoin(users, eq(users.id, comments.authorId))
    .where(
      and(
        ne(comments.authorId, user.id),
        // Niet op een gearchiveerd bord (1.64); gearchiveerde items vallen hieronder weg.
        sql`NOT EXISTS (SELECT 1 FROM app_homebase.pages ab WHERE ab.id = ${pages.parentId} AND ab.archived_at IS NOT NULL)`,
        or(
          inArray(comments.pageId, db.select({ id: rowAssignees.rowId }).from(rowAssignees).where(eq(rowAssignees.userId, user.id))),
          inArray(comments.pageId, db.select({ id: pageFollows.pageId }).from(pageFollows).where(eq(pageFollows.userId, user.id))),
        ),
      ),
    )
    .orderBy(desc(comments.createdAt))
    .limit(n * 4);
  const { databaseScopes } = await import("./databases");
  const boardIds = [...new Set(rows.map((r) => r.boardId).filter((x): x is string => Boolean(x)))];
  const scopes = await databaseScopes(user, boardIds);
  const out: BoardUpdate[] = [];
  const archived = await archivedRowIds(rows.map((r) => r.c.pageId));
  for (const r of rows) {
    if (!r.boardId || archived.has(r.c.pageId)) continue;
    const scope = scopes.get(r.boardId);
    if (!scope || !canSeeRow(scope.schema, scope.perms, (r.props as Props | null) ?? {})) continue;
    out.push({
      id: r.c.id,
      boardId: r.boardId,
      boardTitle: r.boardTitle || "Naamloos",
      rowId: r.c.pageId,
      rowTitle: r.rowTitle || "Naamloos",
      authorName: r.author,
      automation: r.c.automation,
      excerpt: commentExcerpt(r.c.body),
      at: r.c.createdAt.toISOString(),
      reply: Boolean(r.c.parentId),
    });
    if (out.length >= n) break;
  }
  return out;
}
