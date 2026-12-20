import "server-only";
import { cache } from "react";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users, type User } from "@/db/schema";
import { getUserCached, type CurrentUser } from "./access";
import { isNotesDatabase } from "./db-model";

/**
 * Je persoonlijke databases: waar je eigen notities en taken staan. Eén plek om ze te vinden, voor het scherm
 * Notities & taken, Overzicht, herinneringen, mails en de MCP.
 *
 * - notes: je Notities (notitie- en takenlijsten). Iedereen heeft er een (zie notesDatabaseFor).
 * - todo, calendar: de To Do en Kalender en taken uit de werkplek van vóór 1.28. Nieuwe werkplekken hebben ze niet
 *   meer; wie ze heeft, ziet ze als lijsten op het scherm Notities & taken.
 * - showAssigned: op het scherm Notities & taken ook taken van borden en gedeelde databases waar je bij een persoonsveld
 *   staat. Mijn werk, herinneringen en mails kijken hier niet naar (#43).
 */
export interface PersonalDatabases {
  notes: string | null;
  todo: string | null;
  calendar: string | null;
  showAssigned: boolean;
}

export const personalDatabases = cache(async (user: Pick<CurrentUser, "id">): Promise<PersonalDatabases> => {
  const me = await getUserCached(user.id);
  if (!me) return { notes: null, todo: null, calendar: null, showAssigned: false };
  return resolvePersonalDatabases(me);
});

/** Gebruik dezelfde controle wanneer de verwijzingen van de gebruiker in dit verzoek al zijn gelezen. */
export async function resolvePersonalDatabases(me: Pick<User, "id" | "notesPageId" | "todoPageId" | "calendarPageId" | "showAssigned">): Promise<PersonalDatabases> {
  // Controleer opgeslagen verwijzingen op de primaire sleutel. Zoek in
  // dezelfde ronde alleen nog ontbrekende lijsten op naam in de privéruimte.
  const lijsten = await db.execute<{ id: string; title: string | null }>(sql`
    WITH bekend AS (
      SELECT id FROM pages WHERE kind = 'database' AND deleted_at IS NULL
        AND id IN (${me.notesPageId}, ${me.todoPageId}, ${me.calendarPageId})
    )
    SELECT id, NULL AS title, NULL AS created_at FROM bekend
    UNION ALL
    SELECT p.id, p.title, p.created_at FROM pages p JOIN spaces s ON s.id = p.space_id
      WHERE s.kind = 'private' AND s.owner_id = ${me.id}
        AND p.kind = 'database' AND p.deleted_at IS NULL
        AND ((NOT EXISTS (SELECT 1 FROM bekend WHERE id = ${me.notesPageId}) AND p.title ILIKE '%not%')
          OR (${!me.calendarPageId} AND p.title ILIKE '%kalender en taken%'))
    ORDER BY created_at`);
  const alive = new Set(lijsten.filter((r) => r.title === null).map((r) => r.id));
  const keep = (id: string | null) => (id && alive.has(id) ? id : null);
  let notes = keep(me.notesPageId);
  let calendar = keep(me.calendarPageId);
  // Nog niet onthouden (accounts van vóór 1.24 of 1.28): zoeken in je privé-ruimte, op naam, en onthouden.
  if (!notes || !me.calendarPageId) {
    const found = lijsten.filter((r): r is { id: string; title: string } => r.title !== null);
    const patch: { notesPageId?: string; calendarPageId?: string } = {};
    if (!notes) {
      const n = found.find((c) => c.title.trim().toLowerCase() === "notities") ?? found.find((c) => isNotesDatabase(c.title));
      if (n) notes = patch.notesPageId = n.id;
    }
    if (!me.calendarPageId) {
      const c = found.find((x) => x.title.trim().toLowerCase() === "kalender en taken");
      if (c) calendar = patch.calendarPageId = c.id;
    }
    if (Object.keys(patch).length) await db.update(users).set(patch).where(eq(users.id, me.id));
  }
  return { notes, todo: keep(me.todoPageId), calendar, showAssigned: me.showAssigned };
}
