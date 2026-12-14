import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { pages } from "@/db/schema";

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
  const props = (alias: string) => `CASE WHEN jsonb_typeof(${alias}.db_schema -> 'properties') = 'array' THEN ${alias}.db_schema -> 'properties' ELSE '[]'::jsonb END`;
  return sql.raw(`EXISTS (
    SELECT 1
    FROM jsonb_array_elements(${props(board)}) AS arch_g,
         jsonb_array_elements(CASE WHEN jsonb_typeof(arch_g -> 'options') = 'array' THEN arch_g -> 'options' ELSE '[]'::jsonb END) AS arch_o
    WHERE arch_g ->> 'id' = ${board}.db_schema -> 'board' ->> 'groupProperty'
      AND arch_o ->> 'archive' = 'true'
      AND arch_o ->> 'id' = COALESCE(
        (SELECT arch_p.props ->> (arch_g ->> 'id')
           FROM pages arch_p
          -- Op de sleutel (snel); een kapotte verwijzing telt als geen hoofditem.
          WHERE arch_p.id = (
              SELECT CASE WHEN arch_ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN arch_ref::uuid END
              FROM (SELECT ${row}.props -> (
                SELECT arch_s ->> 'id' FROM jsonb_array_elements(${props(board)}) AS arch_s
                 WHERE arch_s ->> 'type' = 'relation' AND arch_s ->> 'subitems' = 'true' AND arch_s -> 'relation' ->> 'databaseId' = ${board}.id::text
                 LIMIT 1
              ) ->> 0 AS arch_ref) AS arch_r)
            AND arch_p.parent_id = ${board}.id
            AND arch_p.deleted_at IS NULL),
        ${row}.props ->> (arch_g ->> 'id'))
  )`);
}

/** Niet gearchiveerd: niet in het archief en niet op een gearchiveerd bord. Voor een WHERE met aliassen r en d. */
export function rowNotArchivedSql(row = "r", board = "d"): SQL {
  return sql`(${sql.raw(board)}.archived_at IS NULL AND NOT ${rowArchivedSql(row, board)})`;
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

/**
 * Voor een query op de tabel `pages` zonder alias (drizzle `.from(pages)`): de rij staat niet in het archief. Het bord
 * zelf (gearchiveerd of niet) zit hier niet in.
 */
export function pagesRowNotArchivedSql(): SQL {
  return sql`NOT EXISTS (SELECT 1 FROM pages arch_d WHERE arch_d.id = ${pages.parentId} AND ${rowArchivedSql("pages", "arch_d")})`;
}
