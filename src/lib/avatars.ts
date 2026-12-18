import "server-only";
import { eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { randomUUID } from "node:crypto";
import { avatarImages, users } from "@/db/schema";
import { AccessError, type CurrentUser } from "./access";
import { MAX_AVATAR_BYTES, avatarVersion, imageTypeOf, type AvatarVersions } from "./avatar-model";
import { storage } from "./storage";
import { t } from "./teksten";

/**
 * Profielfoto’s (#47). Nieuwe foto’s staan in de database. Bestaande uploads blijven leesbaar. Elke ingelogde collega mag hem zien, net als je naam.
 */

/** Iedereen met een foto, ook wie uit dienst is: hun updates blijven staan. */
export async function avatarVersions(): Promise<AvatarVersions> {
  const rows = await db.select({ id: users.id, key: users.avatarKey }).from(users).where(isNotNull(users.avatarKey));
  return Object.fromEntries(rows.map((r) => [r.id, avatarVersion(r.key!)]));
}

async function replacePhoto(userId: string, key: string | null, data?: Buffer) {
  const old = await db.transaction(async (tx) => {
    const [row] = await tx.select({ key: users.avatarKey }).from(users).where(eq(users.id, userId)).for("update");
    if (!row) throw new AccessError("Dit account bestaat niet.");
    await tx.update(users).set({ avatarKey: key }).where(eq(users.id, userId));
    if (data) {
      await tx.insert(avatarImages).values({ userId, data }).onConflictDoUpdate({ target: avatarImages.userId, set: { data } });
    } else {
      await tx.delete(avatarImages).where(eq(avatarImages.userId, userId));
    }
    return row.key;
  });
  if (old && !old.endsWith(".db")) await storage.remove(old).catch((e) => console.error("Oude profielfoto opruimen mislukt:", e instanceof Error ? e.message : e));
}

/** Je eigen foto zetten of vervangen. */
export async function setAvatar(user: CurrentUser, file: File): Promise<{ version: string }> {
  if (!user.active) throw new AccessError();
  if (file.size > MAX_AVATAR_BYTES) throw new AccessError(t("profielfoto.teGroot"));
  const data = Buffer.from(await file.arrayBuffer());
  const type = imageTypeOf(data);
  if (!type) throw new AccessError(t("profielfoto.onleesbaar"));
  const key = randomUUID() + ".db";
  await replacePhoto(user.id, key, data);
  return { version: avatarVersion(key) };
}

/** Terug naar initialen. */
export async function removeAvatar(user: CurrentUser) {
  if (!user.active) throw new AccessError();
  await replacePhoto(user.id, null);
}

/** De foto van een collega, of null als die er geen heeft. */
export async function readAvatar(userId: string) {
  const [row] = await db.select({ key: users.avatarKey, data: avatarImages.data }).from(users)
    .leftJoin(avatarImages, eq(avatarImages.userId, users.id)).where(eq(users.id, userId));
  if (!row?.key) return null;
  const data = row.data ?? (row.key.endsWith(".db") ? null : await storage.get(row.key));
  if (!data) return null;
  const contentType = imageTypeOf(data);
  return contentType ? { data, contentType, version: avatarVersion(row.key) } : null;
}
