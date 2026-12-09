import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { localParts } from "./automation-model";

/**
 * Nachtelijke controle van de werkindex (R11).
 *
 * De werkindex (`row_assignees`: wie staat in een personenkolom van welke rij) wordt bijgehouden door een trigger in de
 * database (migratie 0029). Dat is het ene schrijfpad: scherm, API, automatiseringen en imports gaan er allemaal
 * doorheen. Toch kan de index verouderen, bijvoorbeeld na een terugzetactie of import met triggers uit, of een
 * handmatige correctie in de database. Mijn werk, Overzicht en de deadlinemails lezen uit de index, dus een gat valt
 * pas op als iemand een mail mist.
 *
 * Daarom bouwt deze controle de index elke nacht opnieuw op uit de rijen zelf, met precies dezelfde regel als de
 * trigger, herstelt wat ontbreekt of te veel is, en logt de verschillen.
 */

export type WorkIndexCheck = {
  /** Paren (rij, persoon) die in de rijen staan maar niet in de index. */
  missing: number;
  /** Paren die in de index staan maar niet (meer) in de rijen. */
  extra: number;
  /** Een paar voorbeelden, om in het log te kunnen zoeken. */
  examples: { rowId: string; userId: string; kind: "missing" | "extra" }[];
  fixed: boolean;
  ms: number;
};

// Dezelfde regel als de trigger in 0029: elke lijst in props, elke waarde die een bestaande gebruiker is.
const expected = sql`
  SELECT DISTINCT p.id AS row_id, u.id AS user_id
  FROM app_homebase.pages p
  CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(p.props) = 'object' THEN p.props ELSE '{}'::jsonb END) e
  CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e.value) = 'array' THEN e.value ELSE '[]'::jsonb END) v(val)
  JOIN app_homebase.users u ON u.id = (CASE WHEN v.val ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN v.val::uuid END)
  WHERE p.kind = 'row'`;

/** Vergelijk de index met de rijen; met fix: true wordt hij meteen hersteld (in één transactie). */
export async function checkWorkIndex(opts: { fix?: boolean } = {}): Promise<WorkIndexCheck> {
  const started = Date.now();
  return db.transaction(async (tx) => {
    // Eén tegelijk, ook als er meer servers draaien.
    const lock = await tx.execute<{ ok: boolean }>(sql`SELECT pg_try_advisory_xact_lock(hashtext('homebase:werkindex')) AS ok`);
    if (!lock[0]?.ok) return { missing: 0, extra: 0, examples: [], fixed: false, ms: Date.now() - started };

    const missing = await tx.execute<{ row_id: string; user_id: string }>(
      sql`SELECT row_id, user_id FROM (${expected}) x EXCEPT SELECT row_id, user_id FROM app_homebase.row_assignees`,
    );
    const extra = await tx.execute<{ row_id: string; user_id: string }>(
      sql`SELECT row_id, user_id FROM app_homebase.row_assignees EXCEPT SELECT row_id, user_id FROM (${expected}) x`,
    );
    const fix = Boolean(opts.fix) && (missing.length > 0 || extra.length > 0);
    if (fix) {
      if (extra.length) {
        await tx.execute(sql`
          DELETE FROM app_homebase.row_assignees a
          WHERE NOT EXISTS (SELECT 1 FROM (${expected}) x WHERE x.row_id = a.row_id AND x.user_id = a.user_id)`);
      }
      if (missing.length) {
        await tx.execute(sql`INSERT INTO app_homebase.row_assignees (row_id, user_id) ${expected} ON CONFLICT DO NOTHING`);
      }
    }
    const examples = [
      ...missing.slice(0, 5).map((r) => ({ rowId: r.row_id, userId: r.user_id, kind: "missing" as const })),
      ...extra.slice(0, 5).map((r) => ({ rowId: r.row_id, userId: r.user_id, kind: "extra" as const })),
    ];
    return { missing: missing.length, extra: extra.length, examples, fixed: fix, ms: Date.now() - started };
  });
}

/** Is het nu het moment voor de nachtelijke controle? Om 03:00-03:59 Nederlandse tijd. */
export function isNightlyHour(now = new Date()): boolean {
  return localParts(now).time.startsWith("03:");
}

/** De nachtelijke ronde: controleren, herstellen en het verschil loggen. */
export async function runNightlyWorkIndexCheck(now = new Date()): Promise<WorkIndexCheck | null> {
  if (!isNightlyHour(now)) return null;
  const r = await checkWorkIndex({ fix: true });
  // Zoeken in veldwaarden (R44): een hernoemde keuze of persoon staat zo de volgende ochtend goed in de index.
  const refreshed = await refreshExtraText();
  if (refreshed) console.log(`Zoekindex: veldwaarden van ${refreshed} item(en) bijgewerkt.`);
  if (r.missing || r.extra) {
    console.warn(
      `Werkindex hersteld: ${r.missing} ontbrak, ${r.extra} te veel (${r.ms} ms). Voorbeelden: ${JSON.stringify(r.examples)}`,
    );
  } else {
    console.log(`Werkindex klopt (${r.ms} ms).`);
  }
  return r;
}

/** Veldwaarden en updates als zoektekst opnieuw bepalen (R44), alleen waar ze afwijken. Geeft het aantal rijen. */
export async function refreshExtraText(): Promise<number> {
  const r = await db.execute<{ id: string }>(sql`
    UPDATE app_homebase.pages p
       SET extra_text = x.t
      FROM (SELECT id, coalesce(app_homebase.page_extra_text(id, props, parent_id), '') AS t FROM app_homebase.pages WHERE kind = 'row') x
     WHERE p.id = x.id AND p.extra_text IS DISTINCT FROM x.t
    RETURNING p.id`);
  return r.length;
}
