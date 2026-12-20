import "server-only";
import { inArray, or } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getSidebar, type CurrentUser } from "./access";
import { t } from "./teksten";

/**
 * Eén betekenis van "gedeeld met mij" (F7; NT-4, NT-5, NAV-8).
 *
 * Gedeeld met mij = een pagina, bord of item dat een collega met jou deelde (met jou zelf of met een team waar je in
 * zit), en dat niet in je eigen privé-ruimte of een van je teamruimtes staat. De bron is `getSidebar(user).sharedWithMe`
 * (src/lib/access.ts): de zijbalk, de slimme lijst Gedeeld in Notities (`sharedNotes`), `list_notes` en Ctrl+K lezen
 * het daar. Een gedeelde notitie of to-do is zo'n item uit de Notities, To Do of Kalender en taken van een collega: die
 * heet overal "Van <voornaam>" en opent overal in Notities & taken.
 *
 * Wat jij zelf deelde ("door mij gedeeld") hoort hier niet bij; dat is `sharedWith` op je eigen notities.
 */
export async function gedeeldMetMij(user: CurrentUser) {
  return (await getSidebar(user)).sharedWithMe;
}

export type PersoonlijkeLijst = "notes" | "todo" | "calendar";

/** Van wie zijn deze databases de eigen Notities, To Do of Kalender en taken? Per database-id de eigenaar. */
export async function eigenarenVanLijsten(dbIds: string[]): Promise<Map<string, { id: string; name: string; lijst: PersoonlijkeLijst }>> {
  const out = new Map<string, { id: string; name: string; lijst: PersoonlijkeLijst }>();
  const ids = [...new Set(dbIds)];
  if (!ids.length) return out;
  const owners = await db
    .select({ id: users.id, name: users.name, notes: users.notesPageId, todo: users.todoPageId, calendar: users.calendarPageId })
    .from(users)
    .where(or(inArray(users.notesPageId, ids), inArray(users.todoPageId, ids), inArray(users.calendarPageId, ids)));
  for (const o of owners) {
    for (const lijst of ["notes", "todo", "calendar"] as const) {
      const db = o[lijst];
      if (db && ids.includes(db)) out.set(db, { id: o.id, name: o.name, lijst });
    }
  }
  return out;
}

/** Voornaam, voor "Van Nikki". */
export const voornaam = (name: string) => name.trim().split(/\s+/)[0] || name;

/** Hoe een gedeelde notitie of to-do overal heet: "Van Nikki". */
export const vanCollega = (name: string) => t("teller.gedeeldVan", { naam: voornaam(name) });

/** Waar een gedeelde notitie of to-do opent: in Notities & taken, net als via de zijbalk. */
export const gedeeldeNotitieHref = (id: string) => `/notities?notitie=${id}`;
