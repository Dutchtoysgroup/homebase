import "server-only";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db } from "@/db";
import { commentLikes, comments, decisions, files, pages, spaceMembers, spaces, updateReads, users } from "@/db/schema";
import { AccessError, getPageAccess, getPageAccessCached, pageAudience, type CurrentUser, type PageAccess } from "./access";
import { can } from "./permissions";
import { decisionsForPage, type Decision } from "./decisions";
import { maakBon, uitBon } from "./herstel";
import { t } from "./teksten";
import { markReadOnPage, notify } from "./notifications";
import { describeFileValue, isFileLink, parseFileRef, type DbSchema } from "./db-model";
import { commentExcerpt } from "./comment-format";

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
export const MAX_ATTACHMENTS = 10;

export const commentInput = z.object({
  /** Mag leeg zijn als er een bijlage bij zit. Opmaak: zie comment-format.ts. */
  body: z.string().trim().max(MAX_COMMENT, `Een update mag hoogstens ${MAX_COMMENT} tekens zijn.`),
  /** Bestanden op deze pagina ("id/naam", geüpload met purpose=comment) of https-links, zoals in een bestandsveld. */
  attachments: z.array(z.string().trim().min(1).max(2000)).max(MAX_ATTACHMENTS, `Hoogstens ${MAX_ATTACHMENTS} bijlagen per update.`).optional(),
  copyFromNote: z.object({ noteId: z.uuid(), fileIds: z.array(z.uuid()).min(1).max(MAX_ATTACHMENTS) }).optional(),
  parentId: z.uuid().nullish(),
  /** Reageren op een stuk tekst van de pagina: die tekst. */
  quote: z.string().trim().max(500).nullish(),
  mentions: z.array(z.uuid()).max(50).optional(),
  /** Teams (gedeelde ruimtes) die met @ genoemd zijn: hun leden krijgen een melding (4.5). */
  teams: z.array(z.uuid()).max(10).optional(),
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
  /** Genoemde teams (ruimte-id's). */
  teams: string[];
  /** Bijlagen, zoals in een bestandsveld: "id/naam" (open via /api/files/id) of een https-link. */
  attachments: string[];
  /** Wie een duimpje gaf (namen), en of jij dat deed. */
  likedBy: string[];
  likedByMe: boolean;
  /** Wie de update gezien heeft (namen, zonder de schrijver). */
  seenBy: string[];
}

export interface CommentThread extends CommentItem {
  replies: CommentItem[];
  /** Vastgezet bovenaan, en door wie. */
  pinnedAt: string | null;
  pinnedByName: string | null;
}

export interface CommentList {
  decisions: Decision[];
  threads: CommentThread[];
  /** Jij mag reageren. */
  canComment: boolean;
  /** Namen van wie (en welke teams) in de reacties genoemd is (id → naam), om @-vermeldingen te markeren. */
  people: Record<string, string>;
  /** Jij mag gesprekken vastzetten (bewerkrecht). */
  canPin: boolean;
}

const resolver = alias(users, "resolver");
const pinner = alias(users, "pinner");

export async function listComments(user: CurrentUser, pageId: string): Promise<CommentList> {
  return commentsForPage(user, await getPageAccessCached(user, pageId));
}

/** Ook bruikbaar in het itempaneel na de rechtencontrole voor dezelfde gebruiker en pagina. */
export async function commentsForPage(user: CurrentUser, access: PageAccess): Promise<CommentList> {
  const pageId = access.page.id;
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
      teamMentions: comments.teamMentions,
      pinnedAt: comments.pinnedAt,
      pinnedByName: pinner.name,
      attachments: comments.attachments,
    })
    .from(comments)
    .innerJoin(users, eq(users.id, comments.authorId))
    .leftJoin(resolver, eq(resolver.id, comments.resolvedBy))
    .leftJoin(pinner, eq(pinner.id, comments.pinnedBy))
    .where(eq(comments.pageId, pageId))
    .orderBy(asc(comments.createdAt));
  const ids = rows.map((r) => r.id);
  const mentionIds = [...new Set(rows.flatMap((r) => r.mentions ?? []))];
  const teamIds = [...new Set(rows.flatMap((r) => r.teamMentions ?? []))];
  const [likes, reads, people, teams, decisions] = await Promise.all([
    ids.length
      ? db.select({ commentId: commentLikes.commentId, userId: commentLikes.userId, name: users.name }).from(commentLikes).innerJoin(users, eq(users.id, commentLikes.userId)).where(inArray(commentLikes.commentId, ids)).orderBy(asc(commentLikes.createdAt))
      : [],
    ids.length
      ? db.select({ userId: updateReads.userId, name: users.name, seenAt: updateReads.seenAt }).from(updateReads).innerJoin(users, eq(users.id, updateReads.userId)).where(eq(updateReads.pageId, pageId))
      : [],
    mentionIds.length ? db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, mentionIds)) : [],
    teamIds.length ? db.select({ id: spaces.id, name: spaces.name }).from(spaces).where(inArray(spaces.id, teamIds)) : [],
    decisionsForPage(access),
  ]);

  const likesByComment = new Map<string, string[]>();
  const myLikes = new Set<string>();
  for (const like of likes) {
    const names = likesByComment.get(like.commentId);
    if (names) names.push(like.name);
    else likesByComment.set(like.commentId, [like.name]);
    if (like.userId === user.id) myLikes.add(like.commentId);
  }
  reads.sort((a, b) => a.name.localeCompare(b.name, "nl"));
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
    teams: r.teamMentions ?? [],
    attachments: r.attachments ?? [],
    likedBy: likesByComment.get(r.id) ?? [],
    likedByMe: myLikes.has(r.id),
    seenBy: reads.filter((x) => x.userId !== r.authorId && x.seenAt >= r.createdAt).map((x) => x.name),
  });
  const threads = new Map<string, CommentThread>();
  for (const r of rows) {
    if (!r.parentId) threads.set(r.id, { ...item(r), replies: [], pinnedAt: r.pinnedAt?.toISOString() ?? null, pinnedByName: r.pinnedAt ? r.pinnedByName : null });
  }
  for (const r of rows) if (r.parentId) threads.get(r.parentId)?.replies.push(item(r));
  // Vastgezette gesprekken eerst (laatst vastgezet bovenaan), daarna in volgorde.
  const list = [...threads.values()];
  const pinned = list.filter((t) => t.pinnedAt).sort((a, b) => b.pinnedAt!.localeCompare(a.pinnedAt!));
  return {
    decisions,
    threads: [...pinned, ...list.filter((t) => !t.pinnedAt)],
    canComment: can.comment(access.level) && !access.page.deletedAt,
    people: Object.fromEntries([...people, ...teams].map((p) => [p.id, p.name])),
    canPin: can.edit(access.level) && !access.page.deletedAt,
  };
}

/**
 * Je hebt de updates van deze pagina gezien, of er zelf een geschreven (4.5: "gezien door"). Jouw meldingen over
 * updates op deze pagina zijn dan ook gelezen (besluit 1, zie markReadOnPage). Het scherm roept dit aan, de API niet.
 * Geeft terug hoeveel meldingen daardoor gelezen zijn.
 */
export async function markUpdatesSeen(user: CurrentUser, pageId: string): Promise<number> {
  await getPageAccess(user, pageId);
  const [, read] = await Promise.all([
    db
      .insert(updateReads)
      .values({ pageId, userId: user.id })
      .onConflictDoUpdate({ target: [updateReads.pageId, updateReads.userId], set: { seenAt: new Date() } }),
    markReadOnPage(user, pageId, "updates"),
  ]);
  return read;
}

/** Een duimpje geven of weer weghalen. Geeft terug of je het nu geeft. */
export async function toggleLike(user: CurrentUser, commentId: string): Promise<{ liked: boolean }> {
  const c = await loadComment(commentId);
  const access = await getPageAccess(user, c.pageId);
  if (!can.comment(access.level) || access.page.deletedAt) throw new AccessError("Je mag hier niet reageren.");
  const removed = await db.delete(commentLikes).where(and(eq(commentLikes.commentId, commentId), eq(commentLikes.userId, user.id))).returning();
  if (removed.length) return { liked: false };
  await db.insert(commentLikes).values({ commentId, userId: user.id }).onConflictDoNothing();
  return { liked: true };
}

/** Een gesprek bovenaan vastzetten, of losmaken. Vraagt bewerkrecht: iedereen ziet het. */
export async function setPinned(user: CurrentUser, commentId: string, pinned: boolean) {
  const c = await loadComment(commentId);
  const access = await getPageAccess(user, c.pageId);
  if (!can.edit(access.level) || access.page.deletedAt) throw new AccessError("Vastzetten kan alleen met bewerkrecht.");
  const rootId = c.parentId ?? c.id;
  await db.update(comments).set(pinned ? { pinnedAt: new Date(), pinnedBy: user.id } : { pinnedAt: null, pinnedBy: null }).where(eq(comments.id, rootId));
}

/**
 * @team (4.5): de leden van genoemde teams die de pagina kunnen openen, zonder jezelf. Je kunt alleen teams noemen
 * waar je zelf in zit.
 */
export async function expandTeams(user: CurrentUser, teamIds: string[], audience: Set<string>): Promise<{ teams: { id: string; name: string; members: string[] }[] }> {
  if (!teamIds.length) return { teams: [] };
  const mine = await db
    .select({ id: spaces.id, name: spaces.name })
    .from(spaces)
    .innerJoin(spaceMembers, and(eq(spaceMembers.spaceId, spaces.id), eq(spaceMembers.userId, user.id)))
    .where(and(inArray(spaces.id, [...new Set(teamIds)]), eq(spaces.kind, "team"), isNull(spaces.deletedAt)));
  if (!mine.length) return { teams: [] };
  const members = await db.select({ spaceId: spaceMembers.spaceId, userId: spaceMembers.userId }).from(spaceMembers).where(inArray(spaceMembers.spaceId, mine.map((t) => t.id)));
  return {
    teams: mine.map((t) => ({ ...t, members: members.filter((m) => m.spaceId === t.id && m.userId !== user.id && audience.has(m.userId)).map((m) => m.userId) })),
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

/** Zelfde telling maar direct via de database-id: voorkomt een grote IN(...)-lijst en kan parallel met rowsOf draaien. */
export async function openThreadCountsForDatabase(databaseId: string): Promise<Record<string, number>> {
  const rows = await db
    .select({ pageId: comments.pageId, n: sql<number>`count(*)::int` })
    .from(comments)
    .innerJoin(pages, eq(pages.id, comments.pageId))
    .where(and(eq(pages.parentId, databaseId), eq(pages.kind, "row"), isNull(pages.deletedAt), isNull(comments.parentId), isNull(comments.resolvedAt)))
    .groupBy(comments.pageId);
  return Object.fromEntries(rows.map((r) => [r.pageId, r.n]));
}

/**
 * Bijlagen controleren: een geüpload bestand moet bij deze pagina horen (anders zou je via een update een bestand
 * van een pagina kunnen tonen die de lezers niet mogen zien); een link moet https zijn. Dubbele gaan eruit.
 */
async function checkAttachments(pageId: string, refs: string[]): Promise<string[]> {
  const clean = [...new Set(refs.map((r) => r.trim()).filter(Boolean))];
  const uploads = clean.filter((r) => !isFileLink(r));
  const ids = uploads.map((r) => parseFileRef(r).id);
  if (ids.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) throw new AccessError("Een bijlage is geen bestand of https-link.");
  if (ids.length) {
    const found = await db.select({ id: files.id }).from(files).where(and(inArray(files.id, ids), eq(files.pageId, pageId)));
    if (found.length !== new Set(ids).size) throw new AccessError("Een bijlage hoort niet bij deze pagina. Upload hem opnieuw bij deze update.");
  }
  return clean;
}

const attachmentNames = (refs: string[]) => refs.map((r) => describeFileValue(r).name);

async function loadComment(commentId: string) {
  const [c] = await db.select().from(comments).where(eq(comments.id, commentId));
  if (!c) throw new AccessError("Deze update bestaat niet (meer).");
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

/** Alleen een geselecteerde eigen notitie. De beheerder krijgt geen toegang tot privéwerk van anderen. */
async function ownNote(user: CurrentUser, noteId: string) {
  const { page, level } = await getPageAccess(user, noteId);
  const { notesDatabaseFor } = await import("./notes");
  if (page.deletedAt || page.kind !== "row" || !can.manage(level) || page.parentId !== await notesDatabaseFor(user, null, { create: false })) {
    throw new AccessError();
  }
  return page;
}

export async function previewNoteUpdate(user: CurrentUser, noteId: string) {
  const page = await ownNote(user, noteId);
  const { readContent } = await import("./api/content");
  const { markdown } = await readContent(user, noteId);
  const uploads = await db.select({ id: files.id, name: files.name }).from(files).where(eq(files.pageId, noteId));
  // Een privé-URL is geen bruikbare bijlage voor andere lezers. De gebruiker kiest bestanden apart.
  const text = (markdown ?? "").replace(/\/api\/files\/[a-f0-9-]{36}/gi, "");
  return { body: [page.title, text].filter(Boolean).join("\n\n"), files: uploads.filter(f => markdown?.includes(f.id)) };
}

export async function addComment(
  user: CurrentUser,
  pageId: string,
  input: CommentInput,
  opts: { automation?: string; notify?: boolean; defer?: (work: () => Promise<void>) => void } = {},
): Promise<{ id: string }> {
  const { body, parentId, mentions = [], quote, teams: teamInput = [], attachments: attachInput = [] } = commentInput.parse(input);
  const access = await getPageAccess(user, pageId);
  if (access.page.deletedAt) throw new AccessError("Deze pagina staat in de prullenbak.");
  if (!can.comment(access.level)) throw new AccessError("Je mag hier niet reageren.");
  const attachments = await checkAttachments(pageId, attachInput);
  const copy = input.copyFromNote;
  if (!body && !attachments.length && !copy) throw new AccessError("Schrijf eerst iets.");
  if (copy && attachments.length + copy.fileIds.length > MAX_ATTACHMENTS) throw new AccessError(t("updates.teVeel"));
  if (copy) await ownNote(user, copy.noteId);

  let rootId: string | null = null;
  if (parentId) {
    const parent = await loadComment(parentId);
    if (parent.pageId !== pageId) throw new AccessError("Dit antwoord hoort bij een andere pagina.");
    rootId = parent.parentId ?? parent.id;
  }

  // Alleen vermeldingen van mensen die de pagina kunnen openen tellen mee.
  const audience = await pageAudience(pageId);
  const mentioned = [...new Set(mentions)].filter((id) => audience.has(id));
  const { teams } = await expandTeams(user, teamInput, audience);
  const teamOnly = [...new Set(teams.flatMap((t) => t.members))].filter((id) => !mentioned.includes(id));

  const save = async (tx: Pick<typeof db, "insert" | "select">) => {
    if (copy) {
      // Net als bij dupliceren krijgt elke kopie een nieuwe id met de rechten van de doelpagina.
      const source = await tx.select().from(files).where(and(eq(files.pageId, copy.noteId), inArray(files.id, copy.fileIds)));
      if (source.length !== copy.fileIds.length) throw new AccessError(t("updates.bronBestand"));
      const copies = await tx.insert(files).values(source.map(({ name, contentType, size, storageKey }) =>
        ({ pageId, name, contentType, size, storageKey, uploadedBy: user.id }))).returning({ id: files.id, name: files.name });
      for (const f of copies) attachments.push(f.id + "/" + f.name);
    }
    const [saved] = await tx.insert(comments)
      .values({ pageId, parentId: rootId, authorId: user.id, body, attachments, mentions: mentioned, teamMentions: teams.map((t) => t.id), automation: opts.automation ?? null, quote: rootId ? null : quote || null })
      .returning({ id: comments.id });
    return saved;
  };
  const c = copy ? await db.transaction(save) : await save(db);

  // Wie antwoordt op een opgelost gesprek, opent het weer.
  if (rootId) await db.update(comments).set({ resolvedAt: null, resolvedBy: null }).where(eq(comments.id, rootId));

  // De web-app kan meteen antwoorden nadat de update vastligt. API en MCP wachten op de gevolgen.
  const followUp = async () => {
    if (opts.notify !== false) {
      const excerpt = commentExcerpt(body, attachmentNames(attachments));
      const details = { commentId: c.id, excerpt, ...(opts.automation ? { automation: opts.automation } : {}) };
      await notify({ userIds: mentioned, actor: user, kind: "mention", pageId, details: { ...details, comment: true } });
      for (const t of teams) {
        const ids = t.members.filter((id) => teamOnly.includes(id));
        await notify({ userIds: ids, actor: user, kind: "mention", pageId, details: { ...details, comment: true, team: t.name } });
        for (const id of ids) teamOnly.splice(teamOnly.indexOf(id), 1);
      }
      const reached = new Set([...mentioned, ...teams.flatMap((t) => t.members)]);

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
      const others = [...followers].filter((id) => audience.has(id) && !reached.has(id));
      await notify({ userIds: others, actor: user, kind: "comment", pageId, details: { ...details, reply: Boolean(rootId) } });
    }
    // 4.7: trigger "Als er een update bij komt" (een nieuwe update, geen antwoord, en niet van een automatisering zelf).
    if (!rootId && !opts.automation) await (await import("./databases")).fireCommentEvent(user, pageId);
  };
  if (opts.defer) opts.defer(followUp);
  else await followUp();
  return c;
}

export const editCommentInput = commentInput.pick({ body: true, mentions: true, attachments: true });

/** Je eigen update aanpassen. Zonder `attachments` blijven de bijlagen zoals ze waren. */
export async function editComment(user: CurrentUser, commentId: string, input: { body: string; mentions?: string[]; attachments?: string[] }) {
  const c = await loadComment(commentId);
  const { body, mentions = [], attachments: attachInput } = editCommentInput.parse(input);
  const access = await getPageAccess(user, c.pageId);
  if (c.authorId !== user.id || c.automation || !can.comment(access.level)) throw new AccessError("Je kunt alleen je eigen updates aanpassen.");
  const attachments = attachInput ? await checkAttachments(c.pageId, attachInput) : (c.attachments ?? []);
  if (!body && !attachments.length) throw new AccessError("Schrijf eerst iets.");
  const audience = await pageAudience(c.pageId);
  const mentioned = [...new Set(mentions)].filter((id) => audience.has(id));
  await db.update(comments).set({ body, attachments, mentions: mentioned, editedAt: new Date() }).where(eq(comments.id, commentId));
  // Wie er pas bij het aanpassen bij genoemd is, krijgt alsnog een melding.
  const added = mentioned.filter((id) => !(c.mentions ?? []).includes(id));
  await notify({ userIds: added, actor: user, kind: "mention", pageId: c.pageId, details: { commentId, comment: true, excerpt: commentExcerpt(body, attachmentNames(attachments)) } });
}

export async function deleteComment(user: CurrentUser, commentId: string) {
  const c = await loadComment(commentId);
  const access = await getPageAccess(user, c.pageId);
  const own = c.authorId === user.id && can.comment(access.level);
  if (!own && !can.manage(access.level)) throw new AccessError("Je kunt alleen je eigen updates verwijderen.");
  // Antwoorden gaan mee. Wat er stond, gaat op de herstelbon (Ongedaan maken).
  return db.transaction(async (tx) => {
    const ids = (await tx.select({ id: comments.id }).from(comments).where(or(eq(comments.id, commentId), eq(comments.parentId, commentId))).for("update")).map((x) => x.id);
    const likes = await tx.select().from(commentLikes).where(inArray(commentLikes.commentId, ids));
    const besluiten = await tx.select({ id: decisions.id, commentId: decisions.commentId }).from(decisions).where(inArray(decisions.commentId, ids));
    const rijen = await tx.delete(comments).where(inArray(comments.id, ids)).returning();
    return { bon: maakBon(user, "update", { rijen, likes, besluiten } satisfies WegUpdate) };
  });
}

interface WegUpdate {
  rijen: (typeof comments.$inferSelect)[];
  likes: (typeof commentLikes.$inferSelect)[];
  besluiten: { id: string; commentId: string | null }[];
}

/** Een net verwijderde update met zijn antwoorden terug (Ongedaan maken): zelfde schrijver, tijd en duimpjes, geen nieuwe meldingen. */
export async function restoreComment(user: CurrentUser, wat: unknown) {
  const weg = wat as WegUpdate;
  // De eerste update vóór de antwoorden: die wijzen ernaar.
  const rijen = weg.rijen.map((r) => uitBon(comments, r)).sort((a, b) => Number(Boolean(a.parentId)) - Number(Boolean(b.parentId)));
  const eerste = rijen[0];
  if (!eerste) return;
  const access = await getPageAccess(user, eerste.pageId);
  if (!(eerste.authorId === user.id && can.comment(access.level)) && !can.manage(access.level)) throw new AccessError();
  await db.transaction(async (tx) => {
    if (eerste.parentId) {
      const [gesprek] = await tx.select({ id: comments.id }).from(comments).where(eq(comments.id, eerste.parentId)).for("key share");
      if (!gesprek) throw new AccessError(t("herstel.gesprekWeg"));
    }
    await tx.insert(comments).values(rijen).onConflictDoNothing();
    if (weg.likes.length) await tx.insert(commentLikes).values(weg.likes.map((l) => uitBon(commentLikes, l))).onConflictDoNothing();
    for (const b of weg.besluiten) await tx.update(decisions).set({ commentId: b.commentId }).where(and(eq(decisions.id, b.id), isNull(decisions.commentId)));
  });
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
