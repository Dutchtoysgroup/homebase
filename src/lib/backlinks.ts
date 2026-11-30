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
    SELECT id, title, icon, kind::text AS kind,
           CASE WHEN doc IS NOT NULL AND position(convert_to(${pageId}, 'UTF8') in doc) > 0 THEN 'tekst' ELSE 'relatie' END AS via
      FROM app_homebase.pages
     WHERE deleted_at IS NULL AND id <> ${pageId}::uuid AND parent_id IS DISTINCT FROM ${pageId}::uuid
       AND (
         (doc IS NOT NULL AND position(convert_to(${pageId}, 'UTF8') in doc) > 0)
         OR (kind = 'row' AND props IS NOT NULL AND props::text LIKE ${"%" + pageId + "%"})
       )
     ORDER BY updated_at DESC
     LIMIT 200`);
  const out: Backlink[] = [];
  for (const r of rows) {
    if (out.length >= limit) break;
    const ok = await getPageAccessCached(user, r.id).then(() => true, () => false);
    if (ok) out.push({ id: r.id, title: r.title || "Naamloos", icon: r.icon, kind: r.kind, via: r.via });
  }
  return out;
}
