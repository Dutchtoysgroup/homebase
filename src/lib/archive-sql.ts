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
  const schema = `${board}.db_schema`;
  const gp = `(${schema} -> 'board' ->> 'groupProperty')`;
  // Met JSON-paden in plaats van het schema per rij uit te pakken: dit staat in Mijn werk en de mails voor iedereen,
  // dus het moet goedkoop zijn. Eerst de snelle vraag of het bord überhaupt een archiefgroep heeft.
  return sql.raw(`COALESCE((
    jsonb_path_exists(${schema}, '$.properties[*].options[*] ? (@.archive == true)')
    AND jsonb_path_query_array(${schema}, '$.properties[*] ? (@.id == $gp).options[*] ? (@.archive == true).id', jsonb_build_object('gp', ${gp}))
      @> to_jsonb(COALESCE(
        (SELECT arch_p.props ->> ${gp}
           FROM pages arch_p
          -- Het hoofditem op de sleutel (snel); een kapotte verwijzing telt als geen hoofditem.
          WHERE arch_p.id = (
              SELECT CASE WHEN arch_ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN arch_ref::uuid END
              FROM (SELECT ${row}.props -> (
                jsonb_path_query_first(${schema}, '$.properties[*] ? (@.type == "relation" && @.subitems == true && @.relation.databaseId == $self).id', jsonb_build_object('self', ${board}.id::text)) #>> '{}'
              ) ->> 0 AS arch_ref) AS arch_r)
            AND arch_p.parent_id = ${board}.id
            AND arch_p.deleted_at IS NULL),
        ${row}.props ->> ${gp}))
  ), false)`);
}

/**
 * Welke van deze pagina's zijn gearchiveerde items (in het archief, of op een gearchiveerd bord)? Voor plekken die hun
 * rijen niet met SQL-aliassen ophalen. Pagina's die geen item zijn, tellen niet.
 */
export async function archivedRowIds(ids: string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Set();
  const rows = await db.execute<{ id: string }>(sql`
    SELECT r.id
    FROM pages r
    JOIN pages d ON d.id = r.parent_id AND d.kind = 'database'
    WHERE r.kind = 'row' AND r.id IN (${sql.join(unique.map((id) => sql`${id}::uuid`), sql`, `)})
      AND (d.archived_at IS NOT NULL OR ${rowArchivedSql("r", "d")})`);
  return new Set([...rows].map((r) => r.id));
}

