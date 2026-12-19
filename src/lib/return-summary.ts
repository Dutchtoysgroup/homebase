import "server-only";
import { and, asc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { comments, decisions, itemActivity, pages, users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { archivedRowIds } from "./archive-sql";
import { localParts } from "./automation-model";
import { awayUntilNow } from "./away";
import { canSeeRow } from "./board-model";
import { commentExcerpt } from "./comment-format";
import { databaseScopes } from "./databases";
import { addDays, isSubitemRow, oneDeadline, schemaForLevel, validDate, type DateValue, type Props } from "./db-model";
import { statusDueProperty } from "./notes-model";
import { t } from "./teksten";

export async function pendingReturn(user: CurrentUser) {
  const [row] = await db.select({ start: users.awayStartedAt }).from(users)
    .where(and(eq(users.id, user.id), isNull(awayUntilNow)));
  return row?.start?.toISOString() ?? null;
}

export async function dismissReturn(user: CurrentUser, start: string) {
  // Een oud tabblad mag een nieuwere afwezigheid niet wegklikken.
  const rows = await db.update(users).set({ awayStartedAt: null })
    .where(and(eq(users.id, user.id), isNull(awayUntilNow), eq(users.awayStartedAt, new Date(start))))
    .returning({ id: users.id });
  return { dismissed: rows.length === 1 };
}

export type ReturnChange =
  | { kind: "deadline"; from: string | null; to: string | null; at: string }
  | { kind: "decision"; decisionId: string; text: string; reason: string; at: string }
  | { kind: "question"; commentId: string; author: string; text: string; at: string };
export type ReturnItem = { pageId: string; title: string; changes: ReturnChange[] };
export type ReturnProject = { boardId: string; title: string; items: ReturnItem[] };

const root = alias(comments, "root");
const successor = alias(decisions, "successor");

export async function getReturnSummary(user: CurrentUser, since?: string) {
  if (!user.active) throw new AccessError();
  const pending = await pendingReturn(user);
  const today = localParts(new Date()).day;
  const day = since ?? (pending ? localParts(new Date(pending)).day : addDays(today, -7));
  if (day.length !== 10 || !validDate(day) || day > today) throw new AccessError(t("terug.datum"));
  // Voor een eigen begindag telt middernacht in Nederland, ook bij zomer- en wintertijd.
  const start = !since && pending ? new Date(pending) : sql`(${day}::date::timestamp at time zone 'Europe/Amsterdam')`;
  const boards = await db.select({ id: pages.id, title: pages.title }).from(pages)
    .where(and(eq(pages.kind, "database"), isNull(pages.archivedAt), isNull(pages.deletedAt), sql`${pages.dbSchema} -> 'board' IS NOT NULL`));
  const scopes = await databaseScopes(user, boards.map(b => b.id));
  const ids = [...scopes.keys()];
  const projects: ReturnProject[] = [];
  if (!ids.length) return { day, pending, projects };

  const fields = { id: pages.id, title: pages.title, props: pages.props, parentId: pages.parentId, kind: pages.kind };
  const relevant = and(isNull(pages.deletedAt), or(inArray(pages.id, ids), and(eq(pages.kind, "row"), inArray(pages.parentId, ids))));
  const [activity, questions, recentDecisions] = await Promise.all([
    db.select({ page: fields, property: itemActivity.property, before: itemActivity.before, after: itemActivity.after, at: itemActivity.at })
      .from(itemActivity).innerJoin(pages, and(eq(pages.id, itemActivity.rowId), eq(pages.parentId, itemActivity.databaseId)))
      .where(and(inArray(itemActivity.databaseId, ids), isNull(pages.deletedAt), eq(itemActivity.kind, "updated"), gte(itemActivity.at, start),
        sql`(${itemActivity.before} ? 'start' OR ${itemActivity.after} ? 'start')`))
      .orderBy(asc(itemActivity.at), asc(itemActivity.id)),
    db.select({ page: fields, id: comments.id, body: comments.body, author: users.name, at: comments.createdAt })
      .from(comments).innerJoin(pages, eq(pages.id, comments.pageId)).innerJoin(users, eq(users.id, comments.authorId))
      .leftJoin(root, eq(root.id, comments.parentId))
      .where(and(relevant, gte(comments.createdAt, start), ne(comments.authorId, user.id),
        isNull(comments.resolvedAt), isNull(root.resolvedAt), isNull(comments.automation), sql`${comments.body} like '%?'`)),
    db.select({ page: fields, id: decisions.id, body: decisions.body, reason: decisions.reason, at: decisions.createdAt })
      .from(decisions).innerJoin(pages, eq(pages.id, decisions.pageId)).leftJoin(successor, eq(successor.replacesId, decisions.id))
      .where(and(relevant, isNull(successor.id), gte(decisions.createdAt, start))),
  ]);
  const archived = await archivedRowIds([...activity, ...questions, ...recentDecisions].map(x => x.page.id));
  type Page = (typeof questions)[number]["page"];
  const grouped = new Map<string, Map<string, ReturnItem>>();
  const visible = (p: Page) => {
    const boardId = p.kind === "database" ? p.id : p.parentId;
    const scope = boardId && scopes.get(boardId);
    if (!scope || archived.has(p.id) || !canSeeRow(scope.schema, scope.perms, p.props as Props)) return;
    return { ...scope, boardId };
  };
  const add = (boardId: string, page: Page, change: ReturnChange) => {
    const items = grouped.get(boardId) ?? new Map<string, ReturnItem>();
    const item = items.get(page.id) ?? { pageId: page.id, title: page.title, changes: [] };
    item.changes.push(change);
    items.set(page.id, item);
    grouped.set(boardId, items);
  };

  const dates = new Map<string, { page: Page; boardId: string; from: string | null; to: string | null; at: string }>();
  for (const a of activity) {
    const scope = visible(a.page);
    if (!scope || !a.property || scope.perms.hiddenColumns.has(a.property)) continue;
    const due = statusDueProperty(schemaForLevel(scope.schema, isSubitemRow(scope.schema, a.page.props as Props)));
    if (!due || a.property !== due.id) continue;
    const date = (v: unknown) => v && validDate((v as DateValue).start) ? oneDeadline(due, v as DateValue).start : null;
    const previous = dates.get(a.page.id);
    dates.set(a.page.id, { page: a.page, boardId: scope.boardId, from: previous ? previous.from : date(a.before), to: date(a.after), at: a.at.toISOString() });
  }
  for (const { page, boardId, from, to, at } of dates.values()) {
    if (from !== to) add(boardId, page, { kind: "deadline", from, to, at });
  }
  for (const q of questions) {
    const scope = visible(q.page);
    if (scope) add(scope.boardId, q.page, { kind: "question", commentId: q.id, text: commentExcerpt(q.body), author: q.author, at: q.at.toISOString() });
  }
  for (const d of recentDecisions) {
    const scope = visible(d.page);
    if (scope) add(scope.boardId, d.page, { kind: "decision", decisionId: d.id, text: commentExcerpt(d.body), reason: d.reason, at: d.at.toISOString() });
  }
  for (const b of boards) {
    const map = grouped.get(b.id);
    if (!map) continue;
    const items = [...map.values()];
    for (const item of items) item.changes.sort((a, b) => b.at.localeCompare(a.at));
    items.sort((a, b) => b.changes[0]!.at.localeCompare(a.changes[0]!.at));
    projects.push({ boardId: b.id, title: b.title, items });
  }
  projects.sort((a, b) => a.title.localeCompare(b.title, "nl"));
  return { day, pending, projects };
}
