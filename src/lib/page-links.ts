import "server-only";
import * as Y from "yjs";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { AccessError, batchPageAccess, getPageAccess, type CurrentUser, type PageAccess } from "./access";
import { applyDocUpdate } from "./docs";
import { FRAGMENT, toBase64 } from "./yjs-text";

/**
 * Koppelingen (#37): notities, taken en pagina's die bij elkaar horen. Een koppeling is een @-verwijzing in de tekst,
 * dus wat je in de editor typt telt ook mee, en het werkt met alles wat al een verwijzing kan krijgen. Hier lezen we
 * ze in beide richtingen uit `page_links` (bijgehouden door een trigger), en zetten of halen we ze weg in de tekst.
 */

export interface PageLink {
  id: string;
  title: string;
  icon: string | null;
  kind: string;
  /** uit: deze pagina verwijst ernaar; in: die pagina verwijst hiernaar; beide: allebei. */
  direction: "uit" | "in" | "beide";
}

/** Gekoppelde pagina's, in beide richtingen. Alleen via de tekst (een relatieveld staat al bij de eigenschappen). */
export async function getPageLinks(user: CurrentUser, pageId: string, limit = 50): Promise<PageLink[]> {
  return linksForPage(user, await getPageAccess(user, pageId), limit);
}

/** Alleen de bron is al gecontroleerd. Ook bij openen vanuit Notities per doel de toegang controleren. */
export async function linksForPage(user: CurrentUser, access: PageAccess, limit = 50): Promise<PageLink[]> {
  const pageId = access.page.id;
  const rows = await db.execute<{ id: string; title: string; icon: string | null; kind: string; uit: boolean; in: boolean }>(sql`
    SELECT p.id, p.title, p.icon, p.kind::text AS kind,
           bool_or(l.source_id = ${pageId}::uuid) AS uit,
           bool_or(l.target_id = ${pageId}::uuid) AS in
      FROM app_homebase.page_links l
      JOIN app_homebase.pages p ON p.id = CASE WHEN l.source_id = ${pageId}::uuid THEN l.target_id ELSE l.source_id END
     WHERE (l.source_id = ${pageId}::uuid OR l.target_id = ${pageId}::uuid)
       AND l.via = 'tekst'
       AND p.deleted_at IS NULL
       AND p.id <> ${pageId}::uuid
     GROUP BY p.id, p.title, p.icon, p.kind, p.updated_at
     ORDER BY p.updated_at DESC
     LIMIT 200`);
  if (!rows.length) return [];
  const levels = await batchPageAccess(user, rows.map((r) => r.id));
  const out: PageLink[] = [];
  for (const r of rows) {
    if (out.length >= limit) break;
    if (!levels.has(r.id)) continue;
    out.push({ id: r.id, title: r.title || "Naamloos", icon: r.icon, kind: r.kind, direction: r.uit && r.in ? "beide" : r.uit ? "uit" : "in" });
  }
  return out;
}

/** Alle @-verwijzingen naar `targetId` in een document. */
function mentionsOf(doc: Y.Doc, targetId: string): Y.XmlElement[] {
  const found: Y.XmlElement[] = [];
  const walk = (n: Y.XmlElement | Y.XmlFragment) => {
    for (const c of n.toArray()) {
      if (!(c instanceof Y.XmlElement)) continue;
      if (c.nodeName === "mention" && c.getAttribute("targetId") === targetId) found.push(c);
      else walk(c);
    }
  };
  walk(doc.getXmlFragment(FRAGMENT));
  return found;
}

async function load(pageId: string) {
  const { storedDoc } = await import("./api/content");
  return storedDoc(pageId);
}

/**
 * Koppelen: een regel met een @-verwijzing naar `targetId` onderaan de tekst van `pageId`. Staat er al een
 * verwijzing, dan verandert er niets. Je moet `pageId` kunnen bewerken en `targetId` kunnen openen.
 */
export async function linkPages(user: CurrentUser, pageId: string, targetId: string) {
  if (pageId === targetId) throw new AccessError("Een pagina koppelen aan zichzelf kan niet.");
  const [, target] = await Promise.all([getPageAccess(user, pageId), getPageAccess(user, targetId)]);
  if (target.page.deletedAt) throw new AccessError("Die pagina staat in de prullenbak.");
  const doc = await load(pageId);
  try {
    if (mentionsOf(doc, targetId).length) return { ok: true, already: true };
  } finally {
    doc.destroy();
  }
  const { writeContent } = await import("./api/content");
  // Een rij (taak, to-do of item) wordt een live chip met vinkje; de rest een gewone verwijzing, net als met @.
  const kind = target.page.kind === "row" ? "task" : "page";
  await writeContent(
    user,
    pageId,
    { blocks: [{ type: "paragraph", content: [{ type: "mention", props: { kind, targetId, label: target.page.title || "Naamloos" } }, " "] }], mode: "append" },
    { versionReason: "Gekoppeld" },
  );
  return { ok: true, already: false };
}

/**
 * Ontkoppelen: de verwijzingen naar elkaar uit de tekst halen, in beide richtingen (in de pagina's die je mag
 * bewerken). Een regel die daarna leeg is, gaat ook weg.
 */
export async function unlinkPages(user: CurrentUser, pageId: string, targetId: string) {
  await getPageAccess(user, pageId);
  let removed = 0;
  for (const [from, to] of [
    [pageId, targetId],
    [targetId, pageId],
  ] as const) {
    const doc = await load(from);
    try {
      const hits = mentionsOf(doc, to);
      if (!hits.length) continue;
      const before = Y.encodeStateVector(doc);
      doc.transact(() => {
        for (const m of hits) {
          const block = m.parent as Y.XmlElement | null;
          if (!block) continue;
          block.delete(block.toArray().indexOf(m), 1);
          // Alleen nog witruimte over? Dan de hele regel weg (niet als het de laatste regel van het document is).
          const left = block.toArray();
          const blank = left.every((c) => c instanceof Y.XmlText && !c.toString().trim());
          const container = block.parent as Y.XmlElement | null;
          const group = container?.parent as Y.XmlElement | null;
          if (blank && container?.nodeName === "blockContainer" && group && group.length > 1 && container.length === 1)
            group.delete(group.toArray().indexOf(container), 1);
        }
      });
      try {
        await applyDocUpdate(user, from, toBase64(Y.encodeStateAsUpdate(doc, before)), { versionReason: "Ontkoppeld" });
        removed += hits.length;
      } catch (e) {
        // De andere kant mag je misschien alleen lezen: dan blijft die verwijzing staan.
        if (from === pageId || !(e instanceof AccessError)) throw e;
      }
    } finally {
      doc.destroy();
    }
  }
  return { ok: true, removed };
}
