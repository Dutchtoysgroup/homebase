import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
export { upsertUserFromLogin, type CurrentUser } from "@/lib/access";

export async function setUserActiveForTest(id: string, active: boolean) {
  await db.update(users).set({ active }).where(eq(users.id, id));
}
