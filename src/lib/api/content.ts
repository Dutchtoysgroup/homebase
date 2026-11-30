import "server-only";
import * as Y from "yjs";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pages } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "@/lib/access";
import { applyDocUpdate } from "@/lib/docs";
import { FRAGMENT, toBase64 } from "@/lib/yjs-text";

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

async function storedDoc(pageId: string): Promise<Y.Doc> {
  const [row] = await db.select({ doc: pages.doc }).from(pages).where(eq(pages.id, pageId));
  const doc = new Y.Doc();
  if (row?.doc) Y.applyUpdate(doc, new Uint8Array(row.doc));
  return doc;
}

export type ContentFormat = "markdown" | "blocks";

export async function readContent(user: CurrentUser, pageId: string, format: ContentFormat = "markdown") {
  const access = await getPageAccess(user, pageId);
  const doc = await storedDoc(pageId);
  try {
    const ed = await editor();
    const blocks = ed.yDocToBlocks(doc, FRAGMENT);
    // Een sjabloonpagina krijgt zijn inhoud pas bij de eerste keer openen in de browser.
    const templatePending = Boolean((access.page.content as { template?: string } | null)?.template) && blocks.length <= 1;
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
  if (access.page.kind === "database") throw new AccessError("Een database heeft geen tekst; gebruik de rijen.");

  const ed = await editor();
  const incoming = input.markdown !== undefined ? await ed.tryParseMarkdownToBlocks(input.markdown) : input.blocks!;

  const doc = await storedDoc(pageId);
  try {
    const before = Y.encodeStateVector(doc);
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
