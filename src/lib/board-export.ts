import "server-only";
import { commentPlain } from "./comment-format";
import { describeFileValue } from "./db-model";
import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { comments, users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { boardSheets } from "./board-export-model";
import { getDatabaseForExport } from "./databases";
import { computeRows } from "./db-compute";
import { writeXlsx } from "./xlsx";

/** Tijd in Nederland als "JJJJ-MM-DD UU:MM" (de server draait in UTC). */
const local = (d: Date | string) => new Date(d).toLocaleString("sv-SE", { timeZone: "Europe/Amsterdam" }).slice(0, 16);
const appUrl = () => (process.env.AUTH_URL ?? "https://homebase.dashboard-exit.com").replace(/\/+$/, "");

/** Een bord of database als Excel-bestand (R2), met alles wat jij mag zien: items, subitems en updates. */
export async function boardWorkbook(user: CurrentUser, databaseId: string): Promise<{ title: string; data: Buffer }> {
  const data = await getDatabaseForExport(user, databaseId).catch((e) => {
    throw e instanceof AccessError ? e : new AccessError("Dit is geen bord.");
  });
  const people = Object.fromEntries(data.people.map((p) => [p.id, p.name]));
  const { rows } = computeRows(data.rows, data.schema, { people, related: data.related ?? {} });
  const ids = rows.map((r) => r.id);
  const updates = ids.length
    ? await db
        .select({ pageId: comments.pageId, body: comments.body, attachments: comments.attachments, createdAt: comments.createdAt, parentId: comments.parentId, author: users.name })
        .from(comments)
        .innerJoin(users, eq(users.id, comments.authorId))
        .where(inArray(comments.pageId, ids))
        .orderBy(asc(comments.createdAt))
    : [];
  const sheets = boardSheets({
    title: data.title || "Bord",
    schema: data.schema,
    rows: rows.map((r) => ({ ...r, createdAt: r.createdAt ? local(r.createdAt) : r.createdAt, updatedAt: r.updatedAt ? local(r.updatedAt) : r.updatedAt })),
    people,
    related: data.related ?? {},
    updates: updates.map((u) => ({ pageId: u.pageId, author: u.author, createdAt: local(u.createdAt), body: [commentPlain(u.body), ...(u.attachments ?? []).map((r) => `📎 ${describeFileValue(r).name}`)].filter(Boolean).join("\n"), reply: !!u.parentId })),
    appUrl: appUrl(),
  });
  return { title: data.title || "Bord", data: writeXlsx(sheets) };
}
