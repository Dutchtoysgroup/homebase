import "server-only";
import { cache } from "react";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { pages, spaces, users } from "@/db/schema";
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
  const ids = [me.notesPageId, me.todoPageId, me.calendarPageId].filter((x): x is string => Boolean(x));
  const alive = new Set(
    ids.length
      ? (await db.select({ id: pages.id }).from(pages).where(and(inArray(pages.id, ids), eq(pages.kind, "database"), isNull(pages.deletedAt)))).map((r) => r.id)
      : [],
  );
  const keep = (id: string | null) => (id && alive.has(id) ? id : null);
  let notes = keep(me.notesPageId);
  let calendar = keep(me.calendarPageId);
  // Nog niet onthouden (accounts van vóór 1.24 of 1.28): zoeken in je privé-ruimte, op naam, en onthouden.
  if (!notes || (!calendar && !me.calendarPageId)) {
    const found = await db
      .select({ id: pages.id, title: pages.title })
      .from(pages)
      .innerJoin(spaces, eq(spaces.id, pages.spaceId))
      .where(and(eq(spaces.kind, "private"), eq(spaces.ownerId, user.id), eq(pages.kind, "database"), isNull(pages.deletedAt)))
      .orderBy(asc(pages.createdAt));
    const patch: { notesPageId?: string; calendarPageId?: string } = {};
    if (!notes) {
      const n = found.find((c) => c.title.trim().toLowerCase() === "notities") ?? found.find((c) => isNotesDatabase(c.title));
      if (n) notes = patch.notesPageId = n.id;
    }
    if (!calendar && !me.calendarPageId) {
      const c = found.find((x) => x.title.trim().toLowerCase() === "kalender en taken");
      if (c) calendar = patch.calendarPageId = c.id;
    }
    if (Object.keys(patch).length) await db.update(users).set(patch).where(eq(users.id, user.id));
  }
  return { notes, todo: keep(me.todoPageId), calendar, showAssigned: me.showAssigned };
});
