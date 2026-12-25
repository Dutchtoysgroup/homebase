import { beforeAll, describe, expect, it, vi } from "vitest";
import { AccessError, createPage, getPageAccess, getSidebar, listTrash, trashPage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createSharedSpace } from "./team-maken";
import {
  getSharedSpace,
  listTrashedSpaces,
  renameSharedSpace,
  restoreSharedSpace,
  setSharedSpaceIcon,
  setSharedSpaceMember,
  trashSharedSpace,
} from "@/lib/spaces";

const stamp = Date.now();
let fay: CurrentUser, nikita: CurrentUser, bram: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  fay = cu(await upsertUserFromLogin({ entraOid: `sp-fay-${stamp}`, email: `sp-fay-${stamp}@test.local`, name: "Fay" }));
  nikita = cu(await upsertUserFromLogin({ entraOid: `sp-nikita-${stamp}`, email: `sp-nikita-${stamp}@test.local`, name: "Nikita" }));
  bram = cu(await upsertUserFromLogin({ entraOid: `sp-bram-${stamp}`, email: `sp-bram-${stamp}@test.local`, name: "Bram" }));
});

describe("gedeelde ruimtes die iedereen kan maken", () => {
  it("geeft de maker volledige toegang en zet de ruimte in de zijbalk", async () => {
    const space = await createSharedSpace(fay, "Social Media Hub");
    const data = await getSharedSpace(fay, space.id);
    expect(data.canManage).toBe(true);
    expect(data.members.map((m) => [m.id, m.level])).toEqual([[fay.id, "full"]]);
    expect((await getSidebar(fay)).teamSpaces.map((t) => t.space.id)).toContain(space.id);
  });

  it("laat de maker collega's toevoegen, die dan de pagina's zien", async () => {
    const space = await createSharedSpace(fay, "Project X");
    const page = await createPage(fay, { spaceId: space.id, title: "Planning" });
    await expect(getPageAccess(nikita, page.id)).rejects.toBeInstanceOf(AccessError);
    await setSharedSpaceMember(fay, space.id, nikita.id, "edit");
    expect((await getPageAccess(nikita, page.id)).level).toBe("edit");
    expect((await getSidebar(nikita)).teamSpaces.map((t) => t.space.id)).toContain(space.id);
  });

  it("laat alleen leden met volledige toegang de ruimte beheren", async () => {
    const space = await createSharedSpace(fay, "Alleen Fay beheert");
    await setSharedSpaceMember(fay, space.id, nikita.id, "edit");
    await expect(setSharedSpaceMember(nikita, space.id, bram.id, "edit")).rejects.toBeInstanceOf(AccessError);
    await expect(renameSharedSpace(nikita, space.id, "Van Nikita")).rejects.toBeInstanceOf(AccessError);
    await expect(getSharedSpace(bram, space.id)).rejects.toBeInstanceOf(AccessError);
    expect((await getSharedSpace(nikita, space.id)).canManage).toBe(false);
  });

  it("houdt altijd minstens één lid met volledige toegang", async () => {
    const space = await createSharedSpace(fay, "Nooit onbeheerd");
    await expect(setSharedSpaceMember(fay, space.id, fay.id, null)).rejects.toBeInstanceOf(AccessError);
    await expect(setSharedSpaceMember(fay, space.id, fay.id, "edit")).rejects.toBeInstanceOf(AccessError);
    await setSharedSpaceMember(fay, space.id, nikita.id, "full");
    await setSharedSpaceMember(fay, space.id, fay.id, null); // nu mag Fay wel weg
    expect((await getSharedSpace(nikita, space.id)).members.map((m) => m.id)).toEqual([nikita.id]);
  });
});

describe("pagina-icoon", () => {
  it("bewaart een emoji en weigert tekst", async () => {
    const { setPageIcon } = await import("@/lib/access");
    const space = await createSharedSpace(fay, "Iconen");
    const page = await createPage(fay, { spaceId: space.id, title: "Met icoon" });
    await setPageIcon(fay, page.id, "🚀");
    expect((await getPageAccess(fay, page.id)).page.icon).toBe("🚀");
    await expect(setPageIcon(fay, page.id, "<script>")).rejects.toBeInstanceOf(AccessError);
    await setPageIcon(fay, page.id, null);
    expect((await getPageAccess(fay, page.id)).page.icon).toBeNull();
  });

  it("geeft een ruimte een emoji-icoon, maar geen tekst", async () => {
    const space = await createSharedSpace(fay, "Icoon");
    await setSharedSpaceMember(fay, space.id, nikita.id, "edit");
    await setSharedSpaceIcon(fay, space.id, "🚀");
    expect((await getSharedSpace(fay, space.id)).space.icon).toBe("🚀");
    await expect(setSharedSpaceIcon(fay, space.id, "<b>")).rejects.toBeInstanceOf(AccessError);
    await expect(setSharedSpaceIcon(nikita, space.id, "⭐")).rejects.toBeInstanceOf(AccessError);
    await setSharedSpaceIcon(fay, space.id, null);
    expect((await getSharedSpace(fay, space.id)).space.icon).toBeNull();
  });

  it("zet een ruimte met zijn pagina's in de prullenbak en precies die weer terug", async () => {
    const space = await createSharedSpace(fay, "Weg ermee");
    await setSharedSpaceMember(fay, space.id, nikita.id, "edit");
    const page = await createPage(fay, { spaceId: space.id, title: "Blijft" });
    const earlier = await createPage(fay, { spaceId: space.id, title: "Was al weg" });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await trashPage(fay, earlier.id);
      await expect(trashSharedSpace(nikita, space.id)).rejects.toBeInstanceOf(AccessError);
      await trashSharedSpace(fay, space.id);
    } finally {
      vi.useRealTimers();
    }
    expect((await getSidebar(nikita)).teamSpaces.map((t) => t.space.id)).not.toContain(space.id);
    await expect(getPageAccess(nikita, page.id)).rejects.toBeInstanceOf(AccessError);
    await expect(createPage(fay, { spaceId: space.id, title: "Nieuw" })).rejects.toBeInstanceOf(AccessError);
    // In de prullenbak staat de ruimte als geheel, niet de losse pagina's.
    expect((await listTrashedSpaces(fay)).find((s) => s.id === space.id)?.pageCount).toBe(1);
    expect((await listTrashedSpaces(nikita)).map((s) => s.id)).not.toContain(space.id);
    expect((await listTrash(fay)).map((p) => p.id)).not.toContain(page.id);

    await expect(restoreSharedSpace(nikita, space.id)).rejects.toBeInstanceOf(AccessError);
    await restoreSharedSpace(fay, space.id);
    expect((await getSidebar(nikita)).teamSpaces.map((t) => t.space.id)).toContain(space.id);
    expect((await getPageAccess(nikita, page.id)).page.deletedAt).toBeNull();
    // Wat al eerder los was verwijderd, blijft in de prullenbak.
    expect((await getPageAccess(fay, earlier.id)).page.deletedAt).not.toBeNull();
  });

  it("houdt een ruimte ook voor beheerders dicht als ze er geen lid van zijn", async () => {
    const boss = { ...bram, isAdmin: true };
    const space = await createSharedSpace(fay, "Niet voor de baas");
    const page = await createPage(fay, { spaceId: space.id, title: "Geheim plan" });
    await expect(getSharedSpace(boss, space.id)).rejects.toBeInstanceOf(AccessError);
    await expect(getPageAccess(boss, page.id)).rejects.toBeInstanceOf(AccessError);
    await expect(renameSharedSpace(boss, space.id, "Toch wel")).rejects.toBeInstanceOf(AccessError);
    await expect(setSharedSpaceIcon(boss, space.id, "🚀")).rejects.toBeInstanceOf(AccessError);
    await expect(setSharedSpaceMember(boss, space.id, boss.id, "full")).rejects.toBeInstanceOf(AccessError);
    await expect(trashSharedSpace(boss, space.id)).rejects.toBeInstanceOf(AccessError);
    await trashSharedSpace(fay, space.id);
    expect((await listTrashedSpaces(boss)).map((s) => s.id)).not.toContain(space.id);
    await expect(restoreSharedSpace(boss, space.id)).rejects.toBeInstanceOf(AccessError);
  });
});
