import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, pages, spaces } from "@/db/schema";
import {
  AccessError,
  createPage,
  getPageAccess,
  getSidebar,
  listTrash,
  movePage,
  moveTargets,
  recentPages,
  restorePage,
  sharePage,
  unsharePage,
  sharePageWithTeam,
  trashPage,
  upsertUserFromLogin,
  type CurrentUser,
} from "@/lib/access";
import { createDatabase, relationTargets } from "@/lib/databases";
import { adminOverview, createTeamSpace, setTeamMember, setUserActive } from "@/lib/admin";

let liv: CurrentUser, nikki: CurrentUser, beheerder: CurrentUser;
const asCurrent = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({
  id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email,
});
const stamp = Date.now();

beforeAll(async () => {
  liv = asCurrent(await upsertUserFromLogin({ entraOid: `liv-${stamp}`, email: `liv-${stamp}@test.local`, name: "Liv" }));
  nikki = asCurrent(await upsertUserFromLogin({ entraOid: `nikki-${stamp}`, email: `nikki-${stamp}@test.local`, name: "Nikki" }));
  beheerder = asCurrent(
    await upsertUserFromLogin({ entraOid: `admin-${stamp}`, email: `admin-${stamp}@test.local`, name: "Beheerder", isAdmin: true }),
  );
});

async function privateSpaceId(user: CurrentUser) {
  return (await getSidebar(user)).privateSpace!.space.id;
}

describe("privé-ruimte en delen", () => {
  it("maakt bij de eerste login een privé-ruimte zonder losse welkomstpagina (besluit 40)", async () => {
    const sidebar = await getSidebar(liv);
    expect(sidebar.privateSpace?.pages.map((p) => p.title)).toEqual(["Notities"]);
  });

  it("laat een collega niet in andermans privé-pagina, tot die gedeeld wordt (ook subpagina's)", async () => {
    const plan = await createPage(liv, { spaceId: await privateSpaceId(liv), title: "Contentplanning" });
    const sub = await createPage(liv, { parentId: plan.id, title: "Draaidagen" });
    await expect(getPageAccess(nikki, sub.id)).rejects.toBeInstanceOf(AccessError);

    await sharePage(liv, plan.id, nikki.id, "comment");
    const access = await getPageAccess(nikki, sub.id);
    expect(access.level).toBe("comment");
    expect((await getSidebar(nikki)).sharedWithMe.map((p) => p.id)).toContain(plan.id);
  });

  it("verbiedt delen zonder volledige rechten", async () => {
    const plan = await createPage(liv, { spaceId: await privateSpaceId(liv), title: "Alleen lezen" });
    await sharePage(liv, plan.id, nikki.id, "edit");
    await expect(sharePage(nikki, plan.id, beheerder.id, "read")).rejects.toBeInstanceOf(AccessError);
  });

  it("gebruikt de ruimtes en afzonderlijk gedeelde pagina's van dezelfde zijbalk voor recent", async () => {
    const gedeeld = await createPage(nikki, { spaceId: await privateSpaceId(nikki), title: "Fotografie" });
    const eigen = await createPage(liv, { spaceId: await privateSpaceId(liv), title: "Script" });
    const ander = await createPage(nikki, { spaceId: await privateSpaceId(nikki), title: "Persoonlijk" });
    await sharePage(nikki, gedeeld.id, liv.id, "read");
    const recent = await recentPages(await getSidebar(liv), 20);
    expect(recent.find(p => p.id === gedeeld.id)?.spaceName).toBe("Gedeeld met mij");
    expect(recent.find(p => p.id === eigen.id)?.spaceName).toBe("Privé");
    expect(recent.some(p => p.id === ander.id)).toBe(false);
  });
});

describe("privé is ook voor beheerders privé", () => {
  it("weigert een beheerder een privé-pagina van een ander, en logt niets", async () => {
    const geheim = await createPage(liv, { spaceId: await privateSpaceId(liv), title: "Privé notitie" });
    await expect(getPageAccess(beheerder, geheim.id)).rejects.toBeInstanceOf(AccessError);
    const logs = await db.select().from(auditLog).where(eq(auditLog.pageId, geheim.id));
    expect(logs).toHaveLength(0);
  });

  it("geeft een beheerder geen bewerkrechten op andermans privé-pagina", async () => {
    const geheim = await createPage(liv, { spaceId: await privateSpaceId(liv), title: "Niet aankomen" });
    await expect(createPage(beheerder, { parentId: geheim.id })).rejects.toBeInstanceOf(AccessError);
  });

  it("weigert een uitgezet account overal", async () => {
    const tijdelijk = asCurrent(
      await upsertUserFromLogin({ entraOid: `tmp-${stamp}`, email: `tmp-${stamp}@test.local`, name: "Tijdelijk" }),
    );
    const page = await createPage(tijdelijk, { spaceId: await privateSpaceId(tijdelijk) });
    await setUserActive(beheerder, tijdelijk.id, false);
    await expect(getPageAccess({ ...tijdelijk, active: false }, page.id)).rejects.toBeInstanceOf(AccessError);
  });
});

describe("teamruimtes, verplaatsen (R52) en overdragen (R81)", () => {
  it("verplaatst een pagina met subpagina's naar een teamruimte", async () => {
    const hub = await createTeamSpace(beheerder, `Social Media Hub ${stamp}`);
    await setTeamMember(beheerder, hub.id, liv.id, "edit");
    await setTeamMember(beheerder, hub.id, nikki.id, "edit");

    const idee = await createPage(liv, { spaceId: await privateSpaceId(liv), title: "Idee kerstcampagne" });
    const sub = await createPage(liv, { parentId: idee.id, title: "Shotlist" });
    await movePage(liv, idee.id, { spaceId: hub.id });

    const [moved] = await db.select().from(pages).where(eq(pages.id, sub.id));
    expect(moved.spaceId).toBe(hub.id);
    expect((await getPageAccess(nikki, sub.id)).level).toBe("edit");
  });

  it("weigert een pagina onder zijn eigen subpagina te zetten", async () => {
    const a = await createPage(liv, { spaceId: await privateSpaceId(liv), title: "A" });
    const b = await createPage(liv, { parentId: a.id, title: "B" });
    await expect(movePage(liv, a.id, { parentId: a.id })).rejects.toThrow(/eigen subpagina/);
    await expect(movePage(liv, a.id, { parentId: b.id })).rejects.toThrow(/eigen subpagina/);
  });

  it("controleert ook een bestemming voorbij de grens van het kruimelpad", async () => {
    const spaceId = await privateSpaceId(liv);
    const root = await createPage(liv, { spaceId });
    const ids = Array.from({ length: 102 }, () => crypto.randomUUID());
    await db.insert(pages).values(ids.map((id, i) => ({
      id, spaceId, parentId: ids[i - 1] ?? root.id, createdBy: liv.id, position: 102 - i,
    })));
    const choices = new Set((await moveTargets(liv, root.id)).map(c => c.value));
    expect([root.id, ...ids].some(id => choices.has(`page:${id}`))).toBe(false);
    await expect(movePage(liv, root.id, { parentId: ids.at(-1) })).rejects.toThrow(/eigen subpagina/);
    expect((await getPageAccess(liv, root.id)).page.parentId).toBeNull();
  });

  it("biedt alleen bewerkbare ruimtes en pagina's als bestemming aan", async () => {
    const team = await createTeamSpace(beheerder, `Verplaatsen ${stamp}`);
    const parent = await createPage(beheerder, { spaceId: team.id });
    const child = await createPage(beheerder, { parentId: parent.id, title: "Keuze" });
    const page = await createPage(liv, { spaceId: await privateSpaceId(liv) });
    await setTeamMember(beheerder, team.id, liv.id, "read");
    expect((await moveTargets(liv, page.id)).some(c => c.value === `space:${team.id}`)).toBe(false);
    await expect(moveTargets(liv, child.id)).rejects.toBeInstanceOf(AccessError);
    await setTeamMember(beheerder, team.id, liv.id, "edit");
    const options = await moveTargets(liv, page.id);
    expect(options).toContainEqual({ value: `page:${child.id}`, label: `${team.name} /   Keuze` });
    expect(options.some(c => c.value === `space:${team.id}`)).toBe(true);
    await trashPage(beheerder, parent.id);
    expect((await moveTargets(liv, page.id)).some(c => c.value === `page:${child.id}`)).toBe(false);
  });

  it("telt leden in het beheerdersoverzicht goed, zonder gegevens per persoon", async () => {
    const team = await createTeamSpace(beheerder, `Telling ${stamp}`);
    await setTeamMember(beheerder, team.id, liv.id, "read");
    const overview = await adminOverview(beheerder);
    // De beheerder die de ruimte maakt, is er zelf lid van (volledige toegang); Liv kan lezen.
    expect(overview.teams.find((t) => t.id === team.id)?.members.map((m) => m.id).sort()).toEqual([beheerder.id, liv.id].sort());
    // Een ruimte waar de beheerder niet in zit, staat niet in het overzicht en is niet te beheren.
    const { createSharedSpace } = await import("./team-maken");
    const dicht = await createSharedSpace(liv, `Dicht ${stamp}`);
    expect((await adminOverview(beheerder)).teams.map((t) => t.id)).not.toContain(dicht.id);
    await expect(setTeamMember(beheerder, dicht.id, beheerder.id, "full")).rejects.toBeInstanceOf(AccessError);
    // Geen gegevens per persoon over gebruik: geen laatste login, geen aantal pagina's.
    const livRow = overview.people.find((p) => p.id === liv.id)!;
    expect(Object.keys(livRow).sort()).toEqual(["active", "email", "id", "isAdmin", "isTest", "name"]);
  });

  it("kan nooit de privé-ruimte van een collega overdragen, ook niet als beheerder", async () => {
    const vertrekker = asCurrent(
      await upsertUserFromLogin({ entraOid: `weg-${stamp}`, email: `weg-${stamp}@test.local`, name: "Vertrekker" }),
    );
    const sp = await privateSpaceId(vertrekker);
    const p1 = await createPage(vertrekker, { spaceId: sp, title: "Logboek" });
    const team = await createTeamSpace(beheerder, `Archief ${stamp}`);
    const { toolsFor, runTool } = await import("@/lib/api/tools");
    expect(toolsFor(beheerder).map((t) => t.name)).not.toContain("admin_transfer_work");
    // Een oud veld wordt genegeerd: de pagina blijft in de privé-ruimte.
    await runTool(beheerder, "transfer_work_on_leaving", { from: vertrekker.id, to: liv.email, privatePagesTo: team.id, deactivate: true });
    const [still] = await db.select().from(pages).where(eq(pages.id, p1.id));
    expect(still.spaceId).toBe(sp);
    const [space] = await db.select().from(spaces).where(eq(spaces.id, sp));
    expect(space.kind).toBe("private");
  });
});

describe("prullenbak (R63)", () => {
  it("herstelt geen eerder verwijderde subpagina, ook binnen dezelfde milliseconde", async () => {
    const root = await createPage(liv, { spaceId: await privateSpaceId(liv) });
    const child = await createPage(liv, { parentId: root.id });
    const earlier = await createPage(liv, { parentId: child.id });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await trashPage(liv, earlier.id);
      await trashPage(liv, root.id);
    } finally {
      vi.useRealTimers();
    }
    await restorePage(liv, root.id);
    expect((await getPageAccess(liv, child.id)).page.deletedAt).toBeNull();
    expect((await getPageAccess(liv, earlier.id)).page.deletedAt).not.toBeNull();
  });

  it("zet een pagina met subpagina's in de prullenbak en weer terug", async () => {
    const p = await createPage(liv, { spaceId: await privateSpaceId(liv), title: "Weg ermee" });
    const sub = await createPage(liv, { parentId: p.id, title: "Ook weg" });
    await trashPage(liv, p.id);
    const sidebar = await getSidebar(liv);
    expect(sidebar.privateSpace!.pages.map((x) => x.id)).not.toContain(sub.id);
    expect((await listTrash(liv)).map((x) => x.id)).toEqual(expect.arrayContaining([p.id]));
    expect((await listTrash(liv)).map((x) => x.id)).not.toContain(sub.id);

    await restorePage(liv, p.id);
    const after = await getSidebar(liv);
    expect(after.privateSpace!.pages.map((x) => x.id)).toEqual(expect.arrayContaining([p.id, sub.id]));
  });

  it("laat alleen wie volledige rechten heeft iets weggooien", async () => {
    const p = await createPage(liv, { spaceId: await privateSpaceId(liv), title: "Gedeeld bewerken" });
    await sharePage(liv, p.id, nikki.id, "edit");
    await expect(trashPage(nikki, p.id)).rejects.toBeInstanceOf(AccessError);
  });

  it("toont alleen herstelbare pagina's, ook bij overgeërfde rechten", async () => {
    const spaceId = await privateSpaceId(liv);
    const parent = await createPage(liv, { spaceId, title: "Gedeeld" });
    const child = await createPage(liv, { parentId: parent.id, title: "Oude versie" });
    const own = await createPage(liv, { spaceId, title: "Privé" });
    await sharePage(liv, parent.id, nikki.id, "full");
    await trashPage(liv, child.id);
    await trashPage(liv, own.id);
    const visible = (await listTrash(nikki)).map(p => p.id);
    expect(visible).toContain(child.id);
    expect(visible).not.toContain(own.id);
    expect(await listTrash({ ...nikki, active: false })).toEqual([]);
    await sharePage(liv, parent.id, nikki.id, "edit");
    expect((await listTrash(nikki)).map(p => p.id)).not.toContain(child.id);
  });
});

it("toont als relatiedoel alleen zichtbare databases in de volgorde van de zijbalk", async () => {
  const team = await createTeamSpace(beheerder, `Project ${stamp}`);
  await setTeamMember(beheerder, team.id, liv.id, "read");
  await setTeamMember(beheerder, team.id, nikki.id, "edit");
  const board = await createDatabase(beheerder, { spaceId: team.id }, { title: "Team" });
  await sharePage(beheerder, board.id, liv.id, "edit");
  const privateSpace = { spaceId: await privateSpaceId(nikki) };
  const secret = await createDatabase(nikki, privateSpace, { title: "Niet gedeeld" });
  const a = await createDatabase(nikki, privateSpace, { title: "Zeta" });
  const b = await createDatabase(nikki, privateSpace, { title: "Alfa" });
  await sharePageWithTeam(nikki, a.id, team.id, "read");
  await sharePage(nikki, b.id, liv.id, "comment");
  const sidebar = await getSidebar(liv);
  const expected = [...[sidebar.privateSpace!, ...sidebar.teamSpaces].flatMap(s => s.pages
    .filter(p => p.kind === "database")
    .map(p => ({ id: p.id, title: p.title || "Naamloos bord", spaceName: s.space.kind === "private" ? "Privé" : s.space.name }))),
    ...sidebar.sharedWithMe.filter(p => p.kind === "database")
      .map(p => ({ id: p.id, title: p.title || "Naamloos bord", spaceName: "Gedeeld met mij" }))];
  expect(await relationTargets(liv)).toEqual(expected);
  expect(expected.some(p => p.id === a.id)).toBe(true);
  expect(expected.some(p => p.id === b.id)).toBe(true);
  expect((await relationTargets(beheerder)).some(p => p.id === secret.id)).toBe(false);
  await unsharePage(nikki, b.id, liv.id);
  await setTeamMember(beheerder, team.id, liv.id, null);
  const after = await relationTargets(liv);
  expect(after.some(p => p.id === a.id || p.id === b.id || p.id === secret.id)).toBe(false);
  expect(after.find(p => p.id === board.id)?.spaceName).toBe("Gedeeld met mij");
  await trashPage(beheerder, board.id);
  expect((await relationTargets(liv)).some(p => p.id === board.id)).toBe(false);
});
