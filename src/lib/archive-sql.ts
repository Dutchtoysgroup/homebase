import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";

/**
 * Staat een item in het archief? (1.64) Eén regel voor alle plekken die met SQL items ophalen (Mijn werk, herinneringen,
 * zoeken, automatiseringen, werk overdragen…), zodat gearchiveerd werk nergens meer als open werk opduikt.
 *
 * Een item is gearchiveerd als zijn groep een archiefgroep is (`archive: true` in het schema van het bord). Een subitem
 * hoort bij de groep van zijn hoofditem, net als op het bord (groupResolver in databases.ts): staat het hoofditem in het
 * archief, dan het subitem ook. We rekenen het uit het schema uit in plaats van het bij te houden in een kolom: zo kan het
 * nooit uit de pas lopen met het bord, hoe een item ook verplaatst, geïmporteerd of teruggezet wordt.
 *
 * `row` en `board` zijn de aliassen in de query: de rij (kind 'row') en zijn bord (de database, `board.id = row.parent_id`).
 * Een gearchiveerd bord (board.archived_at) zit hier niet in; dat filter je apart.
 */
export function rowArchivedSql(row = "r", board = "d"): SQL {
  if (!/^[a-z_][a-z0-9_]*$/i.test(row) || !/^[a-z_][a-z0-9_]*$/i.test(board)) throw new Error("Ongeldige alias");
  const { group, archives, subitems } = archiveFields(board);
  // Sla de verwijzing naar het hoofditem over op borden zonder archiefgroep.
  return sql.raw(`COALESCE((
    jsonb_path_exists(${board}.db_schema, '$.properties[*].options[*] ? (@.archive == true)')
    AND ${archives} @> to_jsonb(${itemGroup(row, board, group, subitems)})
  ), false)`);
}

function archiveFields(board: string) {
  const schema = `${board}.db_schema`;
  const group = `(${schema} -> 'board' ->> 'groupProperty')`;
  const archives = `jsonb_path_query_array(${schema}, '$.properties[*] ? (@.id == $gp).options[*] ? (@.archive == true).id', jsonb_build_object('gp', ${group}))`;
  const subitems = `(jsonb_path_query_first(${schema}, '$.properties[*] ? (@.type == "relation" && @.subitems == true && @.relation.databaseId == $self).id', jsonb_build_object('self', ${board}.id::text)) #>> '{}')`;
  return { group, archives, subitems };
}

// Zoek eerst op de unieke sleutel om geen andere items van het bord te
// doorlopen. Alleen een actief hoofditem op hetzelfde bord telt.
function itemGroup(row: string, board: string, group: string, subitems: string) {
  return `COALESCE(
    (SELECT CASE WHEN arch_p.parent_id = ${board}.id AND arch_p.deleted_at IS NULL
                 THEN arch_p.props ->> ${group} END
       FROM pages arch_p
      WHERE arch_p.id = (
          SELECT CASE WHEN arch_ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN arch_ref::uuid END
          FROM (SELECT ${row}.props -> ${subitems} ->> 0 AS arch_ref) AS arch_r)),
    ${row}.props ->> ${group})`;
}

/**
 * Welke van deze pagina's zijn gearchiveerde items (in het archief, of op een gearchiveerd bord)? Voor plekken die hun
 * rijen niet met SQL-aliassen ophalen. Pagina's die geen item zijn, tellen niet.
 */
export async function archivedRowIds(ids: string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Set();
  // Bereken de archiefgroepen en de subitemkolom één keer per bord.
  const { group, archives, subitems } = archiveFields("d");
  const rows = await db.execute<{ id: string }>(sql`
    WITH items AS MATERIALIZED (
      SELECT id, parent_id, props FROM pages
       WHERE kind = 'row' AND id = ANY(${sql.param(unique)}::uuid[])
    ), boards AS MATERIALIZED (
      SELECT d.id, d.archived_at, ${sql.raw(group)} AS gp, ${sql.raw(archives)} AS archives, ${sql.raw(subitems)} AS sub
      FROM pages d WHERE d.kind = 'database' AND d.id IN (SELECT parent_id FROM items)
    )
    SELECT r.id FROM items r JOIN boards d ON d.id = r.parent_id
     WHERE d.archived_at IS NOT NULL OR (jsonb_array_length(d.archives) > 0
       AND d.archives @> to_jsonb(${sql.raw(itemGroup("r", "d", "d.gp", "d.sub"))}))`);
  return new Set([...rows].map((r) => r.id));
}

