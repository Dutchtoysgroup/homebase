import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { getPageAccess, getPageAccessCached, type CurrentUser } from "./access";

/**
 * Verwijzingen naar een pagina (zoals de backlinks van Notion): pagina's met een @-verwijzing of link naar deze
 * pagina in hun tekst, en rijen die er via een relatieveld naar wijzen. Alleen wat jij zelf kunt openen.
 *
 * De tekst staat als Yjs-document (binair) in de database; verwijzingen bewaren het pagina-id als gewone tekst, dus
 * zoeken op dat id in de bytes is genoeg.
 */

export interface Backlink {
  id: string;
  title: string;
  icon: string | null;
  kind: string;
  via: "tekst" | "relatie";
}

export async function getBacklinks(user: CurrentUser, pageId: string, limit = 30): Promise<Backlink[]> {
  await getPageAccess(user, pageId);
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
  const checks = await Promise.all(rows.map((r) => getPageAccessCached(user, r.id).then(() => true, () => false)));
  const out: Backlink[] = [];
  for (let i = 0; i < rows.length && out.length < limit; i++) {
    if (!checks[i]) continue;
    const r = rows[i]!;
    out.push({ id: r.id, title: r.title || "Naamloos", icon: r.icon, kind: r.kind, via: r.via });
  }
  return out;
}
