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
let liv: CurrentUser, nikki: CurrentUser, bram: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  liv = cu(await upsertUserFromLogin({ entraOid: `sp-liv-${stamp}`, email: `sp-liv-${stamp}@test.local`, name: "Liv" }));
  nikki = cu(await upsertUserFromLogin({ entraOid: `sp-nikki-${stamp}`, email: `sp-nikki-${stamp}@test.local`, name: "Nikki" }));
  bram = cu(await upsertUserFromLogin({ entraOid: `sp-bram-${stamp}`, email: `sp-bram-${stamp}@test.local`, name: "Bram" }));
});

describe("gedeelde ruimtes die iedereen kan maken", () => {
  it("geeft de maker volledige toegang en zet de ruimte in de zijbalk", async () => {
    const space = await createSharedSpace(liv, "Social Media Hub");
    const data = await getSharedSpace(liv, space.id);
    expect(data.canManage).toBe(true);
    expect(data.members.map((m) => [m.id, m.level])).toEqual([[liv.id, "full"]]);
    expect((await getSidebar(liv)).teamSpaces.map((t) => t.space.id)).toContain(space.id);
  });

  it("laat de maker collega's toevoegen, die dan de pagina's zien", async () => {
    const space = await createSharedSpace(liv, "Project X");
    const page = await createPage(liv, { spaceId: space.id, title: "Planning" });
    await expect(getPageAccess(nikki, page.id)).rejects.toBeInstanceOf(AccessError);
    await setSharedSpaceMember(liv, space.id, nikki.id, "edit");
    expect((await getPageAccess(nikki, page.id)).level).toBe("edit");
    expect((await getSidebar(nikki)).teamSpaces.map((t) => t.space.id)).toContain(space.id);
  });

  it("laat alleen leden met volledige toegang de ruimte beheren", async () => {
    const space = await createSharedSpace(liv, "Alleen Liv beheert");
    await setSharedSpaceMember(liv, space.id, nikki.id, "edit");
    await expect(setSharedSpaceMember(nikki, space.id, bram.id, "edit")).rejects.toBeInstanceOf(AccessError);
    await expect(renameSharedSpace(nikki, space.id, "Van Nikki")).rejects.toBeInstanceOf(AccessError);
    await expect(getSharedSpace(bram, space.id)).rejects.toBeInstanceOf(AccessError);
    expect((await getSharedSpace(nikki, space.id)).canManage).toBe(false);
  });

  it("houdt altijd minstens één lid met volledige toegang", async () => {
    const space = await createSharedSpace(liv, "Nooit onbeheerd");
    await expect(setSharedSpaceMember(liv, space.id, liv.id, null)).rejects.toBeInstanceOf(AccessError);
    await expect(setSharedSpaceMember(liv, space.id, liv.id, "edit")).rejects.toBeInstanceOf(AccessError);
    await setSharedSpaceMember(liv, space.id, nikki.id, "full");
    await setSharedSpaceMember(liv, space.id, liv.id, null); // nu mag Liv wel weg
    expect((await getSharedSpace(nikki, space.id)).members.map((m) => m.id)).toEqual([nikki.id]);
  });
});

describe("pagina-icoon", () => {
  it("bewaart een emoji en weigert tekst", async () => {
    const { setPageIcon } = await import("@/lib/access");
    const space = await createSharedSpace(liv, "Iconen");
    const page = await createPage(liv, { spaceId: space.id, title: "Met icoon" });
    await setPageIcon(liv, page.id, "🚀");
    expect((await getPageAccess(liv, page.id)).page.icon).toBe("🚀");
    await expect(setPageIcon(liv, page.id, "<script>")).rejects.toBeInstanceOf(AccessError);
    await setPageIcon(liv, page.id, null);
    expect((await getPageAccess(liv, page.id)).page.icon).toBeNull();
  });

  it("geeft een ruimte een emoji-icoon, maar geen tekst", async () => {
    const space = await createSharedSpace(liv, "Icoon");
    await setSharedSpaceMember(liv, space.id, nikki.id, "edit");
    await setSharedSpaceIcon(liv, space.id, "🚀");
    expect((await getSharedSpace(liv, space.id)).space.icon).toBe("🚀");
    await expect(setSharedSpaceIcon(liv, space.id, "<b>")).rejects.toBeInstanceOf(AccessError);
    await expect(setSharedSpaceIcon(nikki, space.id, "⭐")).rejects.toBeInstanceOf(AccessError);
    await setSharedSpaceIcon(liv, space.id, null);
    expect((await getSharedSpace(liv, space.id)).space.icon).toBeNull();
  });

  it("zet een ruimte met zijn pagina's in de prullenbak en precies die weer terug", async () => {
    const space = await createSharedSpace(liv, "Weg ermee");
    await setSharedSpaceMember(liv, space.id, nikki.id, "edit");
    const page = await createPage(liv, { spaceId: space.id, title: "Blijft" });
    const earlier = await createPage(liv, { spaceId: space.id, title: "Was al weg" });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await trashPage(liv, earlier.id);
      await expect(trashSharedSpace(nikki, space.id)).rejects.toBeInstanceOf(AccessError);
      await trashSharedSpace(liv, space.id);
    } finally {
      vi.useRealTimers();
    }
    expect((await getSidebar(nikki)).teamSpaces.map((t) => t.space.id)).not.toContain(space.id);
    await expect(getPageAccess(nikki, page.id)).rejects.toBeInstanceOf(AccessError);
    await expect(createPage(liv, { spaceId: space.id, title: "Nieuw" })).rejects.toBeInstanceOf(AccessError);
    // In de prullenbak staat de ruimte als geheel, niet de losse pagina's.
    expect((await listTrashedSpaces(liv)).find((s) => s.id === space.id)?.pageCount).toBe(1);
    expect((await listTrashedSpaces(nikki)).map((s) => s.id)).not.toContain(space.id);
    expect((await listTrash(liv)).map((p) => p.id)).not.toContain(page.id);

    await expect(restoreSharedSpace(nikki, space.id)).rejects.toBeInstanceOf(AccessError);
    await restoreSharedSpace(liv, space.id);
    expect((await getSidebar(nikki)).teamSpaces.map((t) => t.space.id)).toContain(space.id);
    expect((await getPageAccess(nikki, page.id)).page.deletedAt).toBeNull();
    // Wat al eerder los was verwijderd, blijft in de prullenbak.
    expect((await getPageAccess(liv, earlier.id)).page.deletedAt).not.toBeNull();
  });

  it("houdt een ruimte ook voor beheerders dicht als ze er geen lid van zijn", async () => {
    const boss = { ...bram, isAdmin: true };
    const space = await createSharedSpace(liv, "Niet voor de baas");
    const page = await createPage(liv, { spaceId: space.id, title: "Geheim plan" });
    await expect(getSharedSpace(boss, space.id)).rejects.toBeInstanceOf(AccessError);
    await expect(getPageAccess(boss, page.id)).rejects.toBeInstanceOf(AccessError);
    await expect(renameSharedSpace(boss, space.id, "Toch wel")).rejects.toBeInstanceOf(AccessError);
    await expect(setSharedSpaceIcon(boss, space.id, "🚀")).rejects.toBeInstanceOf(AccessError);
    await expect(setSharedSpaceMember(boss, space.id, boss.id, "full")).rejects.toBeInstanceOf(AccessError);
    await expect(trashSharedSpace(boss, space.id)).rejects.toBeInstanceOf(AccessError);
    await trashSharedSpace(liv, space.id);
    expect((await listTrashedSpaces(boss)).map((s) => s.id)).not.toContain(space.id);
    await expect(restoreSharedSpace(boss, space.id)).rejects.toBeInstanceOf(AccessError);
  });
});
