import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * R32: alle id's die niet via de API en MCP bereikbaar zijn: afgeschermde ruimtes, alles daarin, en afgeschermde
 * borden (of pagina's) met alles eronder. Leeg zolang niemand iets afschermt, en dan ook snel.
 */
export async function apiBlockedIds(): Promise<Set<string>> {
  const rows = await db.execute<{ id: string }>(sql`
    WITH RECURSIVE blocked AS (
      SELECT p.id FROM pages p
      WHERE p.api_blocked OR p.space_id IN (SELECT s.id FROM spaces s WHERE s.api_blocked)
      UNION
      SELECT c.id FROM pages c JOIN blocked b ON c.parent_id = b.id
    )
    SELECT id FROM blocked
    UNION ALL
    SELECT id FROM spaces WHERE api_blocked`);
  return new Set(rows.map((r) => r.id));
}
