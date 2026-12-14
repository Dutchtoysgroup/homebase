import "server-only";
import { eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { MAX_AVATAR_BYTES, avatarVersion, imageTypeOf, type AvatarVersions } from "./avatar-model";
import { storage } from "./storage";
import { t } from "./teksten";

/**
 * Profielfoto's (#45). De foto staat in dezelfde opslag als de uploads, maar hoort bij een gebruiker in plaats van bij
 * een pagina. Elke ingelogde collega mag hem zien, net als je naam.
 */

/** Iedereen met een foto, ook wie uit dienst is: hun updates blijven staan. */
export async function avatarVersions(): Promise<AvatarVersions> {
  const rows = await db.select({ id: users.id, key: users.avatarKey }).from(users).where(isNotNull(users.avatarKey));
  return Object.fromEntries(rows.map((r) => [r.id, avatarVersion(r.key!)]));
}

async function replaceKey(userId: string, key: string | null) {
  const old = await db.transaction(async (tx) => {
    const [row] = await tx.select({ key: users.avatarKey }).from(users).where(eq(users.id, userId)).for("update");
    if (!row) throw new AccessError("Dit account bestaat niet.");
    await tx.update(users).set({ avatarKey: key }).where(eq(users.id, userId));
    return row.key;
  });
  if (old) await storage.remove(old).catch((e) => console.error("Oude profielfoto opruimen mislukt:", e instanceof Error ? e.message : e));
}

/** Je eigen foto zetten of vervangen. */
export async function setAvatar(user: CurrentUser, file: File): Promise<{ version: string }> {
  if (!user.active) throw new AccessError();
  if (file.size > MAX_AVATAR_BYTES) throw new AccessError(t("profielfoto.teGroot"));
  const data = Buffer.from(await file.arrayBuffer());
  const type = imageTypeOf(data);
  if (!type) throw new AccessError(t("profielfoto.onleesbaar"));
  const key = await storage.put(data, type);
  try {
    await replaceKey(user.id, key);
  } catch (e) {
    await storage.remove(key).catch(() => {});
    throw e;
  }
  return { version: avatarVersion(key) };
}

/** Terug naar initialen. */
export async function removeAvatar(user: CurrentUser) {
  if (!user.active) throw new AccessError();
  await replaceKey(user.id, null);
}

/** De foto van een collega, of null als die er geen heeft. */
export async function readAvatar(userId: string) {
  const [row] = await db.select({ key: users.avatarKey }).from(users).where(eq(users.id, userId));
  if (!row?.key) return null;
  const data = await storage.get(row.key);
  const contentType = imageTypeOf(data);
  return contentType ? { data, contentType, version: avatarVersion(row.key) } : null;
}
