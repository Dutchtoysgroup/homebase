import "server-only";
import * as Y from "yjs";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { pages } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "@/lib/access";
import { applyDocUpdate } from "@/lib/docs";
import { can } from "@/lib/permissions";
import { templateBlocks, type TemplateName } from "@/components/editor/templates";
import { FRAGMENT, seedEmptyDoc, seedNewLines, toBase64 } from "@/lib/yjs-text";

/**
 * Pagina-inhoud voor de API en de MCP: lezen en schrijven als Markdown, of als BlockNote-blokken (JSON) voor wie
 * niets wil verliezen. Markdown is "lossy": kolommen, ingesloten databases en @-verwijzingen worden platte tekst.
 *
 * Schrijven gaat als Yjs-update via applyDocUpdate, dus met dezelfde rechtencontrole als de editor, en samengevoegd
 * met wat iemand anders op dat moment typt. Vervangen wist de oude blokken; toevoegen zet nieuwe blokken achteraan.
 */

// Eén jsdom-document voor alle omzettingen (Markdown heeft een DOM nodig); het maken ervan kost tijd.
let sharedDocument: Document | undefined;
export async function editor() {
  const [{ ServerBlockNoteEditor }, { getDocument }, { editorSchema }] = await Promise.all([
    import("@blocknote/server-util"),
    import("@blocknote/server-util/dom"),
    import("@/components/editor/schema"),
  ]);
  // Eén document per proces, ook als deze module (in ontwikkeling) twee keer geladen wordt: twee jsdom-documenten
  // botsen in BlockNote ("conflicting DOM globals").
  const g = globalThis as { __homebaseEditorDocument?: Document };
  sharedDocument ??= g.__homebaseEditorDocument ??= getDocument();
  return ServerBlockNoteEditor.create({ schema: editorSchema }, sharedDocument);
}

/** Leeg = geen blokken, of alleen het ene lege tekstblok waar elke nieuwe pagina mee begint. */
function isEmpty(blocks: { type: string; content?: unknown; children?: unknown[] }[]) {
  if (blocks.length === 0) return true;
  if (blocks.length > 1) return false;
  const [b] = blocks;
  return b.type === "paragraph" && (!Array.isArray(b.content) || b.content.length === 0) && !b.children?.length;
}

export async function storedDoc(pageId: string): Promise<Y.Doc> {
  const [row] = await db.select({ doc: pages.doc }).from(pages).where(eq(pages.id, pageId));
  const doc = new Y.Doc();
  if (row?.doc) Y.applyUpdate(doc, new Uint8Array(row.doc));
  return doc;
}

export type ContentFormat = "markdown" | "blocks";

export async function readContent(user: CurrentUser, pageId: string, format: ContentFormat = "markdown") {
  let access = await getPageAccess(user, pageId);
  // Nog niet gevuld (oude pagina, of het vullen bij aanmaken mislukte)? Dan nu, als je mag bewerken.
  if (pendingTemplate(access.page.content) && can.edit(access.level) && !access.page.deletedAt) {
    await fillTemplate(user, pageId);
    access = await getPageAccess(user, pageId);
  }
  const doc = await storedDoc(pageId);
  try {
    const ed = await editor();
    const blocks = ed.yDocToBlocks(doc, FRAGMENT);
    // Een sjabloonpagina wordt normaal al bij het aanmaken gevuld; lukte dat niet, dan staat de markering er nog.
    const templatePending = Boolean(pendingTemplate(access.page.content)) && blocks.length <= 1;
    if (format === "blocks") return { format, blocks, templatePending };
    return { format, markdown: await ed.blocksToMarkdownLossy(blocks), templatePending };
  } finally {
    doc.destroy();
  }
}

export async function writeContent(
  user: CurrentUser,
  pageId: string,
  input: { markdown?: string; blocks?: unknown[]; mode: "replace" | "append" },
  opts: { versionReason?: string } = {},
) {
  if ((input.markdown === undefined) === (input.blocks === undefined)) {
    throw new AccessError("Geef óf markdown óf blocks mee.");
  }
  // Rechten vooraf, zodat iemand zonder bewerkrecht geen omzetwerk laat doen; applyDocUpdate controleert opnieuw.
  const access = await getPageAccess(user, pageId);
  if (access.page.kind === "database") throw new AccessError("Een bord heeft geen tekst; gebruik de items.");

  const ed = await editor();
  const incoming = input.markdown !== undefined ? await ed.tryParseMarkdownToBlocks(input.markdown) : input.blocks!;

  const doc = await storedDoc(pageId);
  try {
    // Leeg document: eerst de vaste beginstand, die een open editor ook maakt. Zo vervangen we die beginstand in
    // plaats van er een tweede blokgroep naast te zetten (dat gaf dubbele tekst).
    const before = Y.encodeStateVector(doc);
    seedEmptyDoc(doc);
    seedNewLines(doc);
    const fragment = doc.getXmlFragment(FRAGMENT);
    const group = fragment.length === 1 ? fragment.get(0) : null;
    const canAppend =
      input.mode === "append" && group instanceof Y.XmlElement && group.nodeName === "blockGroup" && !isEmpty(ed.yDocToBlocks(doc, FRAGMENT));
    if (canAppend) {
      // Alleen de nieuwe blokken achteraan in de bestaande blokgroep: wat er al stond blijft onaangeroerd, ook als
      // iemand er nu in typt.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const temp = ed.blocksToYDoc(incoming as any, FRAGMENT);
      const tempGroup = temp.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement;
      const clones = tempGroup.toArray().map((n) => (n as Y.XmlElement).clone());
      doc.transact(() => (group as Y.XmlElement).insert((group as Y.XmlElement).length, clones));
      temp.destroy();
    } else {
      doc.transact(() => {
        fragment.delete(0, fragment.length);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ed.blocksToYXmlFragment(incoming as any, fragment);
      });
    }
    await applyDocUpdate(user, pageId, toBase64(Y.encodeStateAsUpdate(doc, before)), opts);
  } finally {
    doc.destroy();
  }
  return { ok: true, blocks: incoming.length };
}

// ---------------------------------------------------------------------------------------------
// Sjabloonpagina's vullen (welkom, werkplek, tips, logboek, notulen, …)
// ---------------------------------------------------------------------------------------------

type TemplateMarker = { template?: TemplateName; type?: string; refs?: Record<string, string> } | null;

/** Het sjabloon dat nog in een pagina moet, uit `pages.content` (ook de oude vorm `{ type: "welcome" }`). */
export function pendingTemplate(content: unknown): { name: TemplateName; refs: Record<string, string> } | null {
  const c = content as TemplateMarker;
  if (c?.template) return { name: c.template, refs: c.refs ?? {} };
  if (c?.type === "welcome") return { name: "welcome", refs: {} };
  return null;
}

/**
 * Vult een sjabloonpagina op de server: de blokken uit `templateBlocks` gaan in het opgeslagen Yjs-document, en pas
 * daarna verdwijnt de markering uit `pages.content` (de verwijzingen in `refs` blijven bewaard). Er hoeft dus niets
 * in de browser te gebeuren, en een tabblad dat meteen weer dichtgaat kan de inhoud niet meer kwijtraken.
 *
 * Een advisory lock per pagina zorgt dat twee gelijktijdige aanroepen (twee tabbladen, API en browser) het sjabloon
 * er niet twee keer in zetten: de tweede wacht, ziet daarna geen markering meer en doet niets. Staat er al tekst in
 * de pagina, dan wordt alleen de markering weggehaald. Geeft `true` als deze aanroep de pagina heeft afgehandeld.
 */
export async function fillTemplate(user: CurrentUser, pageId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`homebase:template:${pageId}`}, 0))`);
    const [row] = await tx.select({ content: pages.content, doc: pages.doc }).from(pages).where(eq(pages.id, pageId));
    const template = pendingTemplate(row?.content);
    if (!row || !template) return false;

    const doc = new Y.Doc();
    try {
      if (row.doc) Y.applyUpdate(doc, new Uint8Array(row.doc));
      const ed = await editor();
      if (isEmpty(ed.yDocToBlocks(doc, FRAGMENT))) {
        // Via de gewone schrijfweg (eigen transactie, met rechtencontrole). Mislukt die, dan blijft de markering
        // staan en probeert de volgende keer openen het opnieuw.
        await writeContent(user, pageId, { blocks: templateBlocks(template.name, template.refs), mode: "replace" });
      }
    } finally {
      doc.destroy();
    }
    const refs = (row.content as TemplateMarker)?.refs;
    await tx
      .update(pages)
      .set({ content: refs && Object.keys(refs).length ? { refs } : null })
      .where(eq(pages.id, pageId));
    return true;
  });
}

/** Vult alle sjabloonpagina's die iemand zelf heeft aangemaakt en die nog wachten (na de eerste login). */
export async function fillPendingTemplates(user: CurrentUser): Promise<number> {
  const rows = await db
    .select({ id: pages.id, content: pages.content })
    .from(pages)
    .where(
      and(
        eq(pages.createdBy, user.id),
        isNull(pages.deletedAt),
        sql`(${pages.content} ->> 'template' IS NOT NULL OR ${pages.content} ->> 'type' = 'welcome')`,
      ),
    );
  let filled = 0;
  for (const r of rows) {
    if (!pendingTemplate(r.content)) continue;
    try {
      if (await fillTemplate(user, r.id)) filled++;
    } catch (e) {
      // Niet erg: de pagina wordt dan bij de eerste keer openen alsnog gevuld.
      console.error("Sjabloonpagina vullen mislukt", r.id, e);
    }
  }
  return filled;
}
