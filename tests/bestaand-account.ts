import { eq } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, users } from "@/db/schema";

/**
 * Van een vers testaccount een account van vóór batch 6 maken: zonder `nieuw:`-regel en met de instellingen die toen
 * de standaard waren. Zo houden de tests vast wat bestaande collega's zien.
 */
export async function alsBestaandAccount(userId: string) {
  await db.delete(appSettings).where(eq(appSettings.key, `nieuw:${userId}`));
  await db.update(users).set({ showAssigned: true, tourDoneAt: null }).where(eq(users.id, userId));
}
