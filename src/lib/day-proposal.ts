import "server-only";
import { and, count, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { comments, itemActivity, users } from "@/db/schema";
import type { CurrentUser } from "./access";
import { localParts } from "./automation-model";
import { getDayPlan } from "./day-plan";
import { myTasks, type Task } from "./databases";
import { dayProposal, OFTEN_POSTPONED, type OpenQuestion, type ProposalItem } from "./day-proposal-model";
import { vereisLab } from "./labs";

/** Zo ver kijken we terug naar vragen; ouder is meestal al op een andere manier beantwoord. */
const QUESTION_DAYS = 14;

const root = alias(comments, "root");
const reply = alias(comments, "reply");

/**
 * Vragen aan jou zonder antwoord, op werk waar jij bij staat. Dezelfde regel als "Terug na afwezigheid" (een update met
 * een vraagteken, van een collega, in een gesprek dat nog open is), met twee aanscherpingen: noemt de update iemand
 * anders en jou niet, dan is de vraag niet aan jou; en schreef je daarna zelf iets bij het item, dan is hij beantwoord.
 * De taken zijn al op rechten gecontroleerd, dus hier staat alleen wat je mag zien.
 */
export async function openQuestions(user: Pick<CurrentUser, "id">, tasks: Pick<Task, "id" | "kind">[]): Promise<Map<string, OpenQuestion>> {
  const ids = tasks.filter((t) => t.kind === "item").map((t) => t.id);
  const out = new Map<string, OpenQuestion>();
  if (!ids.length) return out;
  const found = await db
    .select({ pageId: comments.pageId, author: users.name, at: comments.createdAt })
    .from(comments)
    .innerJoin(users, eq(users.id, comments.authorId))
    .leftJoin(root, eq(root.id, comments.parentId))
    .where(and(
      inArray(comments.pageId, ids),
      ne(comments.authorId, user.id),
      gte(comments.createdAt, new Date(Date.now() - QUESTION_DAYS * 86_400_000)),
      isNull(comments.resolvedAt), isNull(root.resolvedAt), isNull(comments.automation),
      sql`${comments.body} like '%?%'`,
      sql`(jsonb_array_length(${comments.mentions}) = 0 or ${comments.mentions} ? ${user.id})`,
      sql`not exists (select 1 from ${comments} as reply where ${reply.pageId} = ${comments.pageId} and ${reply.authorId} = ${user.id} and ${reply.createdAt} > ${comments.createdAt})`,
    ))
    .orderBy(comments.createdAt);
  // De oudste open vraag per item: daar wacht iemand het langst op.
  for (const q of found) if (!out.has(q.pageId)) out.set(q.pageId, { author: q.author, at: q.at.toISOString() });
  return out;
}

/** Eigen to-do's die je steeds naar later schuift: hoe vaak ging de datum vooruit (elke dag telt hooguit één keer)? */
export async function oftenPostponed(tasks: Task[], today = localParts(new Date()).day): Promise<string[]> {
  const ids = tasks.filter((t) => t.kind === "todo" && t.day && t.day <= today && !t.repeat).map((t) => t.id);
  if (!ids.length) return [];
  const found = await db
    .select({ id: itemActivity.rowId, n: count(sql`distinct ${itemActivity.after} ->> 'start'`) })
    .from(itemActivity)
    .where(and(inArray(itemActivity.rowId, ids), eq(itemActivity.kind, "updated"), sql`${itemActivity.after} ->> 'start' > ${itemActivity.before} ->> 'start'`))
    .groupBy(itemActivity.rowId);
  return found.filter((f) => f.n >= OFTEN_POSTPONED).map((f) => f.id);
}

/** Alles wat Mijn werk voor Dagstart nodig heeft, bij de taken die er al zijn. */
export async function dayStart(user: CurrentUser, tasks: Task[]) {
  const [questions, postponed] = await Promise.all([openQuestions(user, tasks), oftenPostponed(tasks)]);
  return { questions: Object.fromEntries(questions), postponed };
}
export type DayStart = Awaited<ReturnType<typeof dayStart>>;

/** Voor de API en MCP (get_day_proposal): hetzelfde voorstel als op Mijn werk, met titels en redenen. */
export async function dayProposalView(user: CurrentUser) {
  await vereisLab(user, "dagstart");
  const today = localParts(new Date()).day;
  const [plan, tasks] = await Promise.all([getDayPlan(user), myTasks(user)]);
  const p = dayProposal(tasks, { today, plan, questions: await openQuestions(user, tasks) });
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const describe = ({ id, reason }: ProposalItem) => {
    const t = byId.get(id)!;
    return { id, title: t.title, kind: t.kind, deadline: t.day, ...(t.kind === "item" ? { board: t.databaseTitle, status: t.statusName } : {}), reason };
  };
  return { day: today, items: p.items.map(describe), rest: p.rest.map(describe), late: p.late.length };
}
