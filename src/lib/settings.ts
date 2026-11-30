import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";

/** Persoonlijke instellingen. Gelden overal waar je inlogt (web en desktop-app). */
export interface Settings {
  /** Pagina's in leesbreedte in plaats van over de hele breedte. */
  narrowPages: boolean;
}

export async function getSettings(user: CurrentUser): Promise<Settings> {
  const row = await db.query.users.findFirst({ where: eq(users.id, user.id), columns: { narrowPages: true } });
  if (!row) throw new AccessError("Dit account bestaat niet.");
  return { narrowPages: row.narrowPages };
}

export async function setSettings(user: CurrentUser, patch: Partial<Settings>): Promise<Settings> {
  if (!user.active) throw new AccessError();
  if (patch.narrowPages !== undefined) {
    await db.update(users).set({ narrowPages: patch.narrowPages }).where(eq(users.id, user.id));
  }
  return getSettings(user);
}
