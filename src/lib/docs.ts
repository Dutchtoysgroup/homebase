import "server-only";
import * as Y from "yjs";
import { and, eq, gt, isNotNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { pagePresence, pageVersions, pages, users } from "@/db/schema";
import { can } from "./permissions";
import { AccessError, getPageAccess, getPageAccessCached, requirePageLevel, type CurrentUser } from "./access";
import { extractText, FRAGMENT, fromBase64, personMentions, toBase64 } from "./yjs-text";

/**
 * Pagina-inhoud als Yjs-document.
 *
 * Waarom Yjs al in versie 1: wijzigingen van twee mensen worden samengevoegd in plaats van overschreven,
 * en in versie 1.1 kan live samen bewerken (Hocuspocus) erop aansluiten zonder dat bestaande pagina's
 * omgezet hoeven te worden. In versie 1 stuurt de browser wijzigingen op en haalt hij elke paar seconden
 * die van anderen op.
 */

const MAX_DOC_BYTES = 10 * 1024 * 1024;
const PRESENCE_WINDOW_SECONDS = 20;

export async function loadDoc(user: CurrentUser, pageId: string): Promise<string | null> {
  await getPageAccessCached(user, pageId);
  const [row] = await db.select({ doc: pages.doc }).from(pages).where(eq(pages.id, pageId));
  return row?.doc ? toBase64(row.doc) : null;
}

/**
 * Een notitie openen in de TickTick-weergave: het document en of je mag bewerken, in één ronde. Dezelfde
 * rechtencontrole als het openen van de pagina zelf.
 */
export async function openNote(user: CurrentUser, pageId: string): Promise<{ state: string | null; editable: boolean }> {
  const access = await getPageAccess(user, pageId);
  if (access.page.kind !== "row") throw new AccessError("Dit is geen notitie.");
  const [row] = await db.select({ doc: pages.doc }).from(pages).where(eq(pages.id, pageId));
  return { state: row?.doc ? toBase64(row.doc) : null, editable: can.edit(access.level) && !access.page.deletedAt };
}

/** Hoogstens eens per zoveel minuten per pagina een versie bewaren (src/lib/versions.ts). */
export const VERSION_EVERY_MINUTES = 10;

/**
 * Voegt een wijziging (Yjs-update) samen met de opgeslagen pagina. Vereist bewerkrechten.
 * Bewaart vlak ervoor de stand van de pagina als versie, als de laatste versie ouder is dan tien minuten (of altijd,
 * met `versionReason`, bijvoorbeeld bij het terugzetten van een oudere versie).
 */
export async function applyDocUpdate(user: CurrentUser, pageId: string, updateB64: string, opts: { versionReason?: string } = {}): Promise<void> {
  const access = await requirePageLevel(user, pageId, can.edit);
  if (access.page.deletedAt) throw new AccessError("Deze pagina staat in de prullenbak.");
  const update = fromBase64(updateB64);
  if (update.byteLength > MAX_DOC_BYTES) throw new AccessError("Deze wijziging is te groot.");

  // Een nieuwe @-vermelding kan alleen in een update zitten die het woord "targetId" bevat; anders niet zoeken.
  const mayMention = Buffer.from(update).includes("targetId");
  let newMentions: string[] = [];
  await db.transaction(async (tx) => {
    // Rij vergrendelen zodat twee gelijktijdige opslagen elkaar niet overschrijven.
    const [row] = await tx.execute<{ doc: Buffer | null; title: string; updated_at: Date | string; updated_by: string | null }>(
      sql`SELECT doc, title, updated_at, updated_by FROM pages WHERE id = ${pageId} FOR UPDATE`,
    );
    const doc = new Y.Doc();
    if (row?.doc) Y.applyUpdate(doc, new Uint8Array(row.doc));
    const before = mayMention ? personMentions(doc) : null;
    const vectorBefore = Y.encodeStateVector(doc);
    // Een pagina zonder tekst (net gemaakt) is het bewaren niet waard; met een reden (terugzetten) altijd wel.
    const worthKeeping = Boolean(opts.versionReason) || extractText(doc).trim().length > 0 || doc.getXmlFragment(FRAGMENT).toString().includes("<image");
    Y.applyUpdate(doc, update);
    const changed = !Buffer.from(Y.encodeStateVector(doc)).equals(Buffer.from(vectorBefore));
    if (!changed && !opts.versionReason) {
      doc.destroy();
      return;
    }
    if (row?.doc && row.doc.byteLength > 0 && worthKeeping) {
      const [recent] = opts.versionReason
        ? []
        : await tx.execute<{ id: string }>(
            sql`SELECT id FROM page_versions WHERE page_id = ${pageId} AND created_at > now() - make_interval(mins => ${VERSION_EVERY_MINUTES}) LIMIT 1`,
          );
      if (!recent) {
        await tx.insert(pageVersions).values({
          pageId,
          doc: Buffer.from(row.doc),
          title: row.title ?? "",
          editedBy: row.updated_by,
          editedAt: new Date(row.updated_at),
          reason: opts.versionReason ?? null,
        });
      }
    }
    if (before) newMentions = [...personMentions(doc)].filter((id) => !before.has(id));
    const state = Y.encodeStateAsUpdate(doc);
    if (state.byteLength > MAX_DOC_BYTES) throw new AccessError("Deze pagina is te groot geworden. Verdeel hem over subpagina's.");
    await tx
      .update(pages)
      .set({ doc: Buffer.from(state), searchText: extractText(doc), updatedAt: new Date(), updatedBy: user.id })
      .where(eq(pages.id, pageId));
    doc.destroy();
  });
  // Melding voor wie je net noemde, als die de pagina kan openen.
  if (newMentions.length) {
    const [{ pageAudience }, { notify }] = await Promise.all([import("./access"), import("./notifications")]);
    const audience = await pageAudience(pageId);
    await notify({ userIds: newMentions.filter((id) => audience.has(id)), actor: user, kind: "mention", pageId });
  }
}

export interface PullResult {
  /** Wijzigingen die de browser nog niet heeft (leeg als er niets nieuws is). */
  update: string | null;
  /** Andere mensen die de pagina nu open hebben. */
  others: { name: string; editing: boolean }[];
}

/**
 * Haalt wijzigingen van anderen op sinds `stateVectorB64`, en meldt dat deze gebruiker de pagina open heeft.
 */
export async function pullDoc(user: CurrentUser, pageId: string, stateVectorB64: string | null, editing: boolean): Promise<PullResult> {
  await getPageAccess(user, pageId);

  await db
    .insert(pagePresence)
    .values({ pageId, userId: user.id, editing, seenAt: new Date() })
    .onConflictDoUpdate({ target: [pagePresence.pageId, pagePresence.userId], set: { editing, seenAt: new Date() } });

  const others = await db
    .select({ name: users.name, editing: pagePresence.editing })
    .from(pagePresence)
    .innerJoin(users, eq(users.id, pagePresence.userId))
    .where(
      and(
        eq(pagePresence.pageId, pageId),
        ne(pagePresence.userId, user.id),
        gt(pagePresence.seenAt, sql`now() - make_interval(secs => ${PRESENCE_WINDOW_SECONDS})`),
      ),
    );

  const [row] = await db.select({ doc: pages.doc }).from(pages).where(eq(pages.id, pageId));
  let update: string | null = null;
  if (row?.doc) {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, new Uint8Array(row.doc));
    const diff = stateVectorB64 ? Y.encodeStateAsUpdate(doc, fromBase64(stateVectorB64)) : Y.encodeStateAsUpdate(doc);
    // Een lege diff is 2 bytes; dan is er niets nieuws.
    if (diff.byteLength > 2) update = toBase64(diff);
    doc.destroy();
  }
  return { update, others };
}

/**
 * Sjabloonpagina's (welkom, werkplek, notulen, logboek, tips) krijgen hun blokken in de browser bij de eerste keer
 * openen, met de editor zelf. Daarna wordt de markering weggehaald.
 */
export async function setTemplate(user: CurrentUser, pageId: string, template: string, refs: Record<string, string> = {}) {
  await requirePageLevel(user, pageId, can.edit);
  await db.update(pages).set({ content: { template, refs } }).where(eq(pages.id, pageId));
}

/**
 * Claimt het vullen van een sjabloonpagina: alleen de eerste browser die dit aanroept krijgt `true` en voegt het
 * sjabloon in. Openen twee mensen (of twee tabbladen) een nieuwe sjabloonpagina tegelijk, dan komt het sjabloon er
 * zo maar één keer in.
 */
export async function claimTemplate(user: CurrentUser, pageId: string): Promise<boolean> {
  await requirePageLevel(user, pageId, can.edit);
  const won = await db
    .update(pages)
    .set({ content: null })
    .where(and(eq(pages.id, pageId), isNotNull(pages.content)))
    .returning({ id: pages.id });
  return won.length > 0;
}
