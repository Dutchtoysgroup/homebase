import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { batchPageAccess, getPageAccessCached, type CurrentUser, type PageAccess } from "./access";

/**
 * Verwijzingen naar een pagina (zoals de backlinks van Notion): pagina's met een @-verwijzing of link naar deze
 * pagina in hun tekst, en rijen die er via een relatieveld naar wijzen. Alleen wat jij zelf kunt openen.
 *
 * Gebruikt de geindexeerde tabel `page_links` (bijgehouden via triggers uit migraties 0051 en 0052) in plaats van een
 * volledige tabelscan met TOAST-decompressie op `pages.doc`.
 */

export interface Backlink {
  id: string;
  title: string;
  icon: string | null;
  kind: string;
  via: "tekst" | "relatie";
}

export async function getBacklinks(user: CurrentUser, pageId: string, limit = 30): Promise<Backlink[]> {
  return backlinksForPage(user, await getPageAccessCached(user, pageId), limit);
}

/** Deel de rechtencontrole met het itempaneel. De bronpagina's worden altijd afzonderlijk gecontroleerd. */
export async function backlinksForPage(user: CurrentUser, access: PageAccess, limit = 30): Promise<Backlink[]> {
  const pageId = access.page.id;
  const rows = await db.execute<{ id: string; title: string; icon: string | null; kind: string; via: "tekst" | "relatie" }>(sql`
    SELECT p.id, p.title, p.icon, p.kind::text AS kind,
           CASE WHEN bool_or(l.via = 'tekst') THEN 'tekst' ELSE 'relatie' END AS via
      FROM app_homebase.page_links l
      JOIN app_homebase.pages p ON p.id = l.source_id
     WHERE l.target_id = ${pageId}::uuid
       AND p.deleted_at IS NULL
       AND p.id <> ${pageId}::uuid
       AND p.parent_id IS DISTINCT FROM ${pageId}::uuid
     GROUP BY p.id, p.title, p.icon, p.kind, p.updated_at
     ORDER BY p.updated_at DESC
     LIMIT 200`);
  if (!rows.length) return [];
  const levels = await batchPageAccess(user, rows.map((r) => r.id));
  const out: Backlink[] = [];
  for (const r of rows) {
    if (out.length >= limit) break;
    if (levels.has(r.id)) out.push({ id: r.id, title: r.title || "Naamloos", icon: r.icon, kind: r.kind, via: r.via });
  }
  return out;
}
