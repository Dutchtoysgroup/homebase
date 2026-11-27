import { beforeAll, describe, expect, it } from "vitest";
import { AccessError, createPage, getPageAccess, getSidebar, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createSharedSpace, getSharedSpace, renameSharedSpace, setSharedSpaceMember } from "@/lib/spaces";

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
});
