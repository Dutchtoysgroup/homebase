import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { avatarImages, users } from "@/db/schema";
import { AccessError, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { avatarVersions, readAvatar, removeAvatar, setAvatar } from "@/lib/avatars";
import { MAX_AVATAR_BYTES, imageTypeOf } from "@/lib/avatar-model";
import { storage } from "@/lib/storage";

const jpeg = (extra: number) => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, extra])], "foto.jpg", { type: "image/jpeg" });

describe("profielfoto (#45)", () => {
  let me: CurrentUser;
  beforeAll(async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `foto-${Date.now()}@test.local`, name: "Foto Test" });
    me = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  });
  const keyOf = async () => (await db.select({ key: users.avatarKey }).from(users).where(eq(users.id, me.id)))[0].key;

  it("zonder foto staat iemand niet in de lijst", async () => {
    expect((await avatarVersions())[me.id]).toBeUndefined();
    expect(await readAvatar(me.id)).toBeNull();
  });

  it("zetten, vervangen (nieuwe versie, oude foto weg) en verwijderen", async () => {
    const first = await setAvatar(me, jpeg(1));
    const firstKey = (await keyOf())!;
    expect((await avatarVersions())[me.id]).toBe(first.version);
    expect(await readAvatar(me.id)).toMatchObject({ contentType: "image/jpeg", version: first.version });

    const second = await setAvatar(me, jpeg(2));
    expect(second.version).not.toBe(first.version);
    expect((await readAvatar(me.id))!.data[4]).toBe(2);
    expect(firstKey).not.toBe(await keyOf());

    const photos = () => db.select().from(avatarImages).where(eq(avatarImages.userId, me.id));
    expect(await photos()).toHaveLength(1);
    await removeAvatar(me);
    expect(await readAvatar(me.id)).toBeNull();
    expect(await photos()).toHaveLength(0);
  });

  it("leest oude uploads en vervangt ze door een foto in de database", async () => {
    const key = await storage.put(Buffer.from(await jpeg(4).arrayBuffer()), "image/jpeg");
    await db.update(users).set({ avatarKey: key }).where(eq(users.id, me.id));
    expect((await readAvatar(me.id))?.data[4]).toBe(4);
    await setAvatar(me, jpeg(5));
    expect((await readAvatar(me.id))?.data[4]).toBe(5);
    await expect(storage.get(key)).rejects.toThrow();
    await removeAvatar(me);
  });

  it("kijkt naar de inhoud, niet naar de naam; te groot en uitgezette accounts mogen niet", async () => {
    const svg = new File(["<svg onload='alert(1)'/>"], "foto.png", { type: "image/png" });
    await expect(setAvatar(me, svg)).rejects.toBeInstanceOf(AccessError);
    await expect(setAvatar(me, new File([new Uint8Array(MAX_AVATAR_BYTES + 1)], "groot.jpg"))).rejects.toBeInstanceOf(AccessError);
    await expect(setAvatar({ ...me, active: false }, jpeg(3))).rejects.toBeInstanceOf(AccessError);
    expect(await keyOf()).toBeNull();
  });

  it("herkent JPG, PNG en WebP", () => {
    const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
    expect(imageTypeOf(bytes("\x89PNG\r\n"))).toBe("image/png");
    expect(imageTypeOf(bytes("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(imageTypeOf(bytes("GIF89a"))).toBeNull();
    expect(imageTypeOf(new Uint8Array())).toBeNull();
  });
});
