import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db } from "@/db";
import { comments, pages, users } from "@/db/schema";
import { AccessError, getPageAccess, pageAudience, type CurrentUser } from "./access";
import { can } from "./permissions";
import { notify } from "./notifications";
import type { DbSchema } from "./db-model";

/**
 * Reacties (Notion) en updates (Monday): een gesprek onder een pagina of een item.
 *
 * - Lezen mag iedereen die de pagina mag lezen; schrijven vraagt minstens "Kan reageren".
 * - Je eigen reactie mag je aanpassen en verwijderen; wie volledige toegang heeft, mag ook andermans reactie weghalen.
 * - Een gesprek (de eerste reactie met zijn antwoorden) kun je op opgelost zetten, en weer openen.
 * - Meldingen: wie je met @ noemt, wie al in het gesprek zat, en bij een item ook de mensen in de persoonskolommen.
 *   Alleen mensen die de pagina kunnen openen; nooit aan jezelf.
 */

export const MAX_COMMENT = 5000;

export const commentInput = z.object({
  body: z.string().trim().min(1, "Schrijf eerst iets.").max(MAX_COMMENT, `Een reactie mag hoogstens ${MAX_COMMENT} tekens zijn.`),
  parentId: z.uuid().nullish(),
  /** Reageren op een stuk tekst van de pagina: die tekst. */
  quote: z.string().trim().max(500).nullish(),
  mentions: z.array(z.uuid()).max(50).optional(),
});
export type CommentInput = z.infer<typeof commentInput>;

export interface CommentItem {
  id: string;
  parentId: string | null;
  authorId: string;
  authorName: string;
  body: string;
  mentions: string[];
  automation: string | null;
  quote: string | null;
  createdAt: string;
  editedAt: string | null;
  resolvedAt: string | null;
  resolvedByName: string | null;
  /** Jij mag hem aanpassen (alleen je eigen reactie). */
  canEdit: boolean;
  /** Jij mag hem verwijderen (je eigen, of je hebt volledige toegang). */
  canDelete: boolean;
}

export interface CommentThread extends CommentItem {
  replies: CommentItem[];
}

export interface CommentList {
  threads: CommentThread[];
  /** Jij mag reageren. */
  canComment: boolean;
  /** Namen van wie in de reacties genoemd is (id → naam), om @-vermeldingen te markeren. */
  people: Record<string, string>;
}

const resolver = alias(users, "resolver");

export async function listComments(user: CurrentUser, pageId: string): Promise<CommentList> {
  const access = await getPageAccess(user, pageId);
  const rows = await db
    .select({
      id: comments.id,
      parentId: comments.parentId,
      authorId: comments.authorId,
      authorName: users.name,
      body: comments.body,
      mentions: comments.mentions,
      automation: comments.automation,
      quote: comments.quote,
      createdAt: comments.createdAt,
      editedAt: comments.editedAt,
      resolvedAt: comments.resolvedAt,
      resolvedByName: resolver.name,
    })
    .from(comments)
    .innerJoin(users, eq(users.id, comments.authorId))
    .leftJoin(resolver, eq(resolver.id, comments.resolvedBy))
    .where(eq(comments.pageId, pageId))
    .orderBy(asc(comments.createdAt));

  const manage = can.manage(access.level);
  const item = (r: (typeof rows)[number]): CommentItem => ({
    id: r.id,
    parentId: r.parentId,
    authorId: r.authorId,
    authorName: r.authorName,
    body: r.body,
    mentions: r.mentions ?? [],
    automation: r.automation,
    quote: r.quote,
    createdAt: r.createdAt.toISOString(),
    editedAt: r.editedAt?.toISOString() ?? null,
    resolvedAt: r.resolvedAt?.toISOString() ?? null,
    resolvedByName: r.resolvedAt ? r.resolvedByName : null,
    canEdit: r.authorId === user.id && !r.automation,
    canDelete: r.authorId === user.id || manage,
  });
  const threads = new Map<string, CommentThread>();
  for (const r of rows) if (!r.parentId) threads.set(r.id, { ...item(r), replies: [] });
  for (const r of rows) if (r.parentId) threads.get(r.parentId)?.replies.push(item(r));
  const mentionIds = [...new Set(rows.flatMap((r) => r.mentions ?? []))];
  const people = mentionIds.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, mentionIds)) : [];
  return {
    threads: [...threads.values()],
    canComment: can.comment(access.level) && !access.page.deletedAt,
    people: Object.fromEntries(people.map((p) => [p.id, p.name])),
  };
}

/** Aantal open gesprekken per pagina (voor het tekstballonnetje bij items op een bord of in een tabel). */
export async function openThreadCounts(pageIds: string[]): Promise<Record<string, number>> {
  if (!pageIds.length) return {};
  const rows = await db
    .select({ pageId: comments.pageId, n: sql<number>`count(*)::int` })
    .from(comments)
    .where(and(inArray(comments.pageId, pageIds), isNull(comments.parentId), isNull(comments.resolvedAt)))
    .groupBy(comments.pageId);
  return Object.fromEntries(rows.map((r) => [r.pageId, r.n]));
}

async function loadComment(commentId: string) {
  const [c] = await db.select().from(comments).where(eq(comments.id, commentId));
  if (!c) throw new AccessError("Deze reactie bestaat niet (meer).");
  return c;
}

/** Mensen in de persoonskolommen van een item: die volgen het item, zoals in Monday. */
async function rowPeople(pageId: string): Promise<string[]> {
  const [row] = await db.select({ kind: pages.kind, parentId: pages.parentId, props: pages.props }).from(pages).where(eq(pages.id, pageId));
  if (row?.kind !== "row" || !row.parentId) return [];
  const [parent] = await db.select({ dbSchema: pages.dbSchema }).from(pages).where(eq(pages.id, row.parentId));
  const schema = parent?.dbSchema as DbSchema | null;
  const props = (row.props ?? {}) as Record<string, unknown>;
  return (schema?.properties ?? [])
    .filter((p) => p.type === "person")
    .flatMap((p) => (Array.isArray(props[p.id]) ? (props[p.id] as unknown[]).filter((v): v is string => typeof v === "string") : []));
}

export async function addComment(
  user: CurrentUser,
  pageId: string,
  input: CommentInput,
  opts: { automation?: string; notify?: boolean } = {},
): Promise<{ id: string }> {
  const { body, parentId, mentions = [], quote } = commentInput.parse(input);
  const access = await getPageAccess(user, pageId);
  if (access.page.deletedAt) throw new AccessError("Deze pagina staat in de prullenbak.");
  if (!can.comment(access.level)) throw new AccessError("Je mag hier niet reageren.");

  let rootId: string | null = null;
  if (parentId) {
    const parent = await loadComment(parentId);
    if (parent.pageId !== pageId) throw new AccessError("Dit antwoord hoort bij een andere pagina.");
    rootId = parent.parentId ?? parent.id;
  }

  // Alleen vermeldingen van mensen die de pagina kunnen openen tellen mee.
  const audience = await pageAudience(pageId);
  const mentioned = [...new Set(mentions)].filter((id) => audience.has(id));

  const [c] = await db
    .insert(comments)
    .values({ pageId, parentId: rootId, authorId: user.id, body, mentions: mentioned, automation: opts.automation ?? null, quote: rootId ? null : quote || null })
    .returning({ id: comments.id });

  // Wie antwoordt op een opgelost gesprek, opent het weer.
  if (rootId) await db.update(comments).set({ resolvedAt: null, resolvedBy: null }).where(eq(comments.id, rootId));

  if (opts.notify !== false) {
    const excerpt = body.length > 140 ? body.slice(0, 139) + "…" : body;
    const details = { commentId: c.id, excerpt, ...(opts.automation ? { automation: opts.automation } : {}) };
    await notify({ userIds: mentioned, actor: user, kind: "mention", pageId, details: { ...details, comment: true } });

    const followers = new Set<string>();
    if (rootId) {
      const thread = await db
        .select({ authorId: comments.authorId, mentions: comments.mentions })
        .from(comments)
        .where(sql`${comments.id} = ${rootId} OR ${comments.parentId} = ${rootId}`);
      for (const t of thread) {
        followers.add(t.authorId);
        for (const m of t.mentions ?? []) followers.add(m);
      }
    } else {
      for (const id of await rowPeople(pageId)) followers.add(id);
    }
    for (const id of await (await import("./follows")).followersOf(pageId)) followers.add(id);
    const others = [...followers].filter((id) => audience.has(id) && !mentioned.includes(id));
    await notify({ userIds: others, actor: user, kind: "comment", pageId, details: { ...details, reply: Boolean(rootId) } });
  }
  return c;
}

export async function editComment(user: CurrentUser, commentId: string, input: { body: string; mentions?: string[] }) {
  const c = await loadComment(commentId);
  const { body, mentions = [] } = commentInput.pick({ body: true, mentions: true }).parse(input);
  const access = await getPageAccess(user, c.pageId);
  if (c.authorId !== user.id || c.automation || !can.comment(access.level)) throw new AccessError("Je kunt alleen je eigen reacties aanpassen.");
  const audience = await pageAudience(c.pageId);
  const mentioned = [...new Set(mentions)].filter((id) => audience.has(id));
  await db.update(comments).set({ body, mentions: mentioned, editedAt: new Date() }).where(eq(comments.id, commentId));
  // Wie er pas bij het aanpassen bij genoemd is, krijgt alsnog een melding.
  const added = mentioned.filter((id) => !(c.mentions ?? []).includes(id));
  await notify({ userIds: added, actor: user, kind: "mention", pageId: c.pageId, details: { commentId, comment: true, excerpt: body.slice(0, 140) } });
}

export async function deleteComment(user: CurrentUser, commentId: string) {
  const c = await loadComment(commentId);
  const access = await getPageAccess(user, c.pageId);
  const own = c.authorId === user.id && can.comment(access.level);
  if (!own && !can.manage(access.level)) throw new AccessError("Je kunt alleen je eigen reacties verwijderen.");
  // Antwoorden gaan mee (cascade).
  await db.delete(comments).where(eq(comments.id, commentId));
}

export async function setResolved(user: CurrentUser, commentId: string, resolved: boolean) {
  const c = await loadComment(commentId);
  const access = await getPageAccess(user, c.pageId);
  if (!can.comment(access.level)) throw new AccessError("Je mag hier niet reageren.");
  const rootId = c.parentId ?? c.id;
  await db
    .update(comments)
    .set(resolved ? { resolvedAt: new Date(), resolvedBy: user.id } : { resolvedAt: null, resolvedBy: null })
    .where(eq(comments.id, rootId));
}
