import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { UPDATE_REMINDERS, type UpdateReminder } from "./update-reminder";

/** Persoonlijke instellingen. Gelden overal waar je inlogt (web en desktop-app). */
export interface Settings {
  /** Pagina's in leesbreedte in plaats van over de hele breedte. */
  narrowPages: boolean;
  /** Desktop-app: hoe vaak je een melding krijgt om bij te werken. */
  updateReminder: UpdateReminder;
}

/** Onbekende of lege waarden worden de standaard ("elke"). */
export function parseUpdateReminder(v: unknown): UpdateReminder {
  return (UPDATE_REMINDERS as readonly unknown[]).includes(v) ? (v as UpdateReminder) : "elke";
}

export async function getSettings(user: CurrentUser): Promise<Settings> {
  const row = await db.query.users.findFirst({ where: eq(users.id, user.id), columns: { narrowPages: true, updateReminder: true } });
  if (!row) throw new AccessError("Dit account bestaat niet.");
  return { narrowPages: row.narrowPages, updateReminder: parseUpdateReminder(row.updateReminder) };
}

export async function setSettings(user: CurrentUser, patch: Partial<Settings>): Promise<Settings> {
  if (!user.active) throw new AccessError();
  const set: { narrowPages?: boolean; updateReminder?: UpdateReminder } = {};
  if (patch.narrowPages !== undefined) set.narrowPages = patch.narrowPages;
  if (patch.updateReminder !== undefined) set.updateReminder = parseUpdateReminder(patch.updateReminder);
  if (Object.keys(set).length) await db.update(users).set(set).where(eq(users.id, user.id));
  return getSettings(user);
}
