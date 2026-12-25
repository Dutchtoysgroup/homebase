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

let fay: CurrentUser, nikita: CurrentUser, beheerder: CurrentUser;
const asCurrent = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({
  id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email,
});
const stamp = Date.now();

beforeAll(async () => {
  fay = asCurrent(await upsertUserFromLogin({ entraOid: `fay-${stamp}`, email: `fay-${stamp}@test.local`, name: "Fay" }));
  nikita = asCurrent(await upsertUserFromLogin({ entraOid: `nikita-${stamp}`, email: `nikita-${stamp}@test.local`, name: "Nikita" }));
  beheerder = asCurrent(
    await upsertUserFromLogin({ entraOid: `admin-${stamp}`, email: `admin-${stamp}@test.local`, name: "Beheerder", isAdmin: true }),
  );
});

async function privateSpaceId(user: CurrentUser) {
  return (await getSidebar(user)).privateSpace!.space.id;
}

describe("privé-ruimte en delen", () => {
  it("maakt bij de eerste login een privé-ruimte zonder losse welkomstpagina (besluit 40)", async () => {
    const sidebar = await getSidebar(fay);
    expect(sidebar.privateSpace?.pages.map((p) => p.title)).toEqual(["Notities"]);
  });

  it("laat een collega niet in andermans privé-pagina, tot die gedeeld wordt (ook subpagina's)", async () => {
    const plan = await createPage(fay, { spaceId: await privateSpaceId(fay), title: "Contentplanning" });
    const sub = await createPage(fay, { parentId: plan.id, title: "Draaidagen" });
    await expect(getPageAccess(nikita, sub.id)).rejects.toBeInstanceOf(AccessError);

    await sharePage(fay, plan.id, nikita.id, "comment");
    const access = await getPageAccess(nikita, sub.id);
    expect(access.level).toBe("comment");
    expect((await getSidebar(nikita)).sharedWithMe.map((p) => p.id)).toContain(plan.id);
  });

  it("verbiedt delen zonder volledige rechten", async () => {
    const plan = await createPage(fay, { spaceId: await privateSpaceId(fay), title: "Alleen lezen" });
    await sharePage(fay, plan.id, nikita.id, "edit");
    await expect(sharePage(nikita, plan.id, beheerder.id, "read")).rejects.toBeInstanceOf(AccessError);
  });

  it("gebruikt de ruimtes en afzonderlijk gedeelde pagina's van dezelfde zijbalk voor recent", async () => {
    const gedeeld = await createPage(nikita, { spaceId: await privateSpaceId(nikita), title: "Fotografie" });
    const eigen = await createPage(fay, { spaceId: await privateSpaceId(fay), title: "Script" });
    const ander = await createPage(nikita, { spaceId: await privateSpaceId(nikita), title: "Persoonlijk" });
    await sharePage(nikita, gedeeld.id, fay.id, "read");
    const recent = await recentPages(await getSidebar(fay), 20);
    expect(recent.find(p => p.id === gedeeld.id)?.spaceName).toBe("Gedeeld met mij");
    expect(recent.find(p => p.id === eigen.id)?.spaceName).toBe("Privé");
    expect(recent.some(p => p.id === ander.id)).toBe(false);
  });
});

describe("privé is ook voor beheerders privé", () => {
  it("weigert een beheerder een privé-pagina van een ander, en logt niets", async () => {
    const geheim = await createPage(fay, { spaceId: await privateSpaceId(fay), title: "Privé notitie" });
    await expect(getPageAccess(beheerder, geheim.id)).rejects.toBeInstanceOf(AccessError);
    const logs = await db.select().from(auditLog).where(eq(auditLog.pageId, geheim.id));
    expect(logs).toHaveLength(0);
  });

  it("geeft een beheerder geen bewerkrechten op andermans privé-pagina", async () => {
    const geheim = await createPage(fay, { spaceId: await privateSpaceId(fay), title: "Niet aankomen" });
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
    await setTeamMember(beheerder, hub.id, fay.id, "edit");
    await setTeamMember(beheerder, hub.id, nikita.id, "edit");

    const idee = await createPage(fay, { spaceId: await privateSpaceId(fay), title: "Idee kerstcampagne" });
    const sub = await createPage(fay, { parentId: idee.id, title: "Shotlist" });
    await movePage(fay, idee.id, { spaceId: hub.id });

    const [moved] = await db.select().from(pages).where(eq(pages.id, sub.id));
    expect(moved.spaceId).toBe(hub.id);
    expect((await getPageAccess(nikita, sub.id)).level).toBe("edit");
  });

  it("weigert een pagina onder zijn eigen subpagina te zetten", async () => {
    const a = await createPage(fay, { spaceId: await privateSpaceId(fay), title: "A" });
    const b = await createPage(fay, { parentId: a.id, title: "B" });
    await expect(movePage(fay, a.id, { parentId: a.id })).rejects.toThrow(/eigen subpagina/);
    await expect(movePage(fay, a.id, { parentId: b.id })).rejects.toThrow(/eigen subpagina/);
  });

  it("controleert ook een bestemming voorbij de grens van het kruimelpad", async () => {
    const spaceId = await privateSpaceId(fay);
    const root = await createPage(fay, { spaceId });
    const ids = Array.from({ length: 102 }, () => crypto.randomUUID());
    await db.insert(pages).values(ids.map((id, i) => ({
      id, spaceId, parentId: ids[i - 1] ?? root.id, createdBy: fay.id, position: 102 - i,
    })));
    const choices = new Set((await moveTargets(fay, root.id)).map(c => c.value));
    expect([root.id, ...ids].some(id => choices.has(`page:${id}`))).toBe(false);
    await expect(movePage(fay, root.id, { parentId: ids.at(-1) })).rejects.toThrow(/eigen subpagina/);
    expect((await getPageAccess(fay, root.id)).page.parentId).toBeNull();
  });

  it("biedt alleen bewerkbare ruimtes en pagina's als bestemming aan", async () => {
    const team = await createTeamSpace(beheerder, `Verplaatsen ${stamp}`);
    const parent = await createPage(beheerder, { spaceId: team.id });
    const child = await createPage(beheerder, { parentId: parent.id, title: "Keuze" });
    const page = await createPage(fay, { spaceId: await privateSpaceId(fay) });
    await setTeamMember(beheerder, team.id, fay.id, "read");
    expect((await moveTargets(fay, page.id)).some(c => c.value === `space:${team.id}`)).toBe(false);
    await expect(moveTargets(fay, child.id)).rejects.toBeInstanceOf(AccessError);
    await setTeamMember(beheerder, team.id, fay.id, "edit");
    const options = await moveTargets(fay, page.id);
    expect(options).toContainEqual({ value: `page:${child.id}`, label: `${team.name} /   Keuze` });
    expect(options.some(c => c.value === `space:${team.id}`)).toBe(true);
    await trashPage(beheerder, parent.id);
    expect((await moveTargets(fay, page.id)).some(c => c.value === `page:${child.id}`)).toBe(false);
  });

  it("telt leden in het beheerdersoverzicht goed, zonder gegevens per persoon", async () => {
    const team = await createTeamSpace(beheerder, `Telling ${stamp}`);
    await setTeamMember(beheerder, team.id, fay.id, "read");
    const overview = await adminOverview(beheerder);
    // De beheerder die de ruimte maakt, is er zelf lid van (volledige toegang); Fay kan lezen.
    expect(overview.teams.find((t) => t.id === team.id)?.members.map((m) => m.id).sort()).toEqual([beheerder.id, fay.id].sort());
    // Een ruimte waar de beheerder niet in zit, staat niet in het overzicht en is niet te beheren.
    const { createSharedSpace } = await import("./team-maken");
    const dicht = await createSharedSpace(fay, `Dicht ${stamp}`);
    expect((await adminOverview(beheerder)).teams.map((t) => t.id)).not.toContain(dicht.id);
    await expect(setTeamMember(beheerder, dicht.id, beheerder.id, "full")).rejects.toBeInstanceOf(AccessError);
    // Geen gegevens per persoon over gebruik: geen laatste login, geen aantal pagina's.
    const fayRow = overview.people.find((p) => p.id === fay.id)!;
    expect(Object.keys(fayRow).sort()).toEqual(["active", "email", "id", "isAdmin", "isTest", "name"]);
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
    await runTool(beheerder, "transfer_work_on_leaving", { from: vertrekker.id, to: fay.email, privatePagesTo: team.id, deactivate: true });
    const [still] = await db.select().from(pages).where(eq(pages.id, p1.id));
    expect(still.spaceId).toBe(sp);
    const [space] = await db.select().from(spaces).where(eq(spaces.id, sp));
    expect(space.kind).toBe("private");
  });
});

describe("prullenbak (R63)", () => {
  it("herstelt geen eerder verwijderde subpagina, ook binnen dezelfde milliseconde", async () => {
    const root = await createPage(fay, { spaceId: await privateSpaceId(fay) });
    const child = await createPage(fay, { parentId: root.id });
    const earlier = await createPage(fay, { parentId: child.id });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await trashPage(fay, earlier.id);
      await trashPage(fay, root.id);
    } finally {
      vi.useRealTimers();
    }
    await restorePage(fay, root.id);
    expect((await getPageAccess(fay, child.id)).page.deletedAt).toBeNull();
    expect((await getPageAccess(fay, earlier.id)).page.deletedAt).not.toBeNull();
  });

  it("zet een pagina met subpagina's in de prullenbak en weer terug", async () => {
    const p = await createPage(fay, { spaceId: await privateSpaceId(fay), title: "Weg ermee" });
    const sub = await createPage(fay, { parentId: p.id, title: "Ook weg" });
    await trashPage(fay, p.id);
    const sidebar = await getSidebar(fay);
    expect(sidebar.privateSpace!.pages.map((x) => x.id)).not.toContain(sub.id);
    expect((await listTrash(fay)).map((x) => x.id)).toEqual(expect.arrayContaining([p.id]));
    expect((await listTrash(fay)).map((x) => x.id)).not.toContain(sub.id);

    await restorePage(fay, p.id);
    const after = await getSidebar(fay);
    expect(after.privateSpace!.pages.map((x) => x.id)).toEqual(expect.arrayContaining([p.id, sub.id]));
  });

  it("laat alleen wie volledige rechten heeft iets weggooien", async () => {
    const p = await createPage(fay, { spaceId: await privateSpaceId(fay), title: "Gedeeld bewerken" });
    await sharePage(fay, p.id, nikita.id, "edit");
    await expect(trashPage(nikita, p.id)).rejects.toBeInstanceOf(AccessError);
  });

  it("toont alleen herstelbare pagina's, ook bij overgeërfde rechten", async () => {
    const spaceId = await privateSpaceId(fay);
    const parent = await createPage(fay, { spaceId, title: "Gedeeld" });
    const child = await createPage(fay, { parentId: parent.id, title: "Oude versie" });
    const own = await createPage(fay, { spaceId, title: "Privé" });
    await sharePage(fay, parent.id, nikita.id, "full");
    await trashPage(fay, child.id);
    await trashPage(fay, own.id);
    const visible = (await listTrash(nikita)).map(p => p.id);
    expect(visible).toContain(child.id);
    expect(visible).not.toContain(own.id);
    expect(await listTrash({ ...nikita, active: false })).toEqual([]);
    await sharePage(fay, parent.id, nikita.id, "edit");
    expect((await listTrash(nikita)).map(p => p.id)).not.toContain(child.id);
  });
});

it("toont als relatiedoel alleen zichtbare databases in de volgorde van de zijbalk", async () => {
  const team = await createTeamSpace(beheerder, `Project ${stamp}`);
  await setTeamMember(beheerder, team.id, fay.id, "read");
  await setTeamMember(beheerder, team.id, nikita.id, "edit");
  const board = await createDatabase(beheerder, { spaceId: team.id }, { title: "Team" });
  await sharePage(beheerder, board.id, fay.id, "edit");
  const privateSpace = { spaceId: await privateSpaceId(nikita) };
  const secret = await createDatabase(nikita, privateSpace, { title: "Niet gedeeld" });
  const a = await createDatabase(nikita, privateSpace, { title: "Zeta" });
  const b = await createDatabase(nikita, privateSpace, { title: "Alfa" });
  await sharePageWithTeam(nikita, a.id, team.id, "read");
  await sharePage(nikita, b.id, fay.id, "comment");
  const sidebar = await getSidebar(fay);
  const expected = [...[sidebar.privateSpace!, ...sidebar.teamSpaces].flatMap(s => s.pages
    .filter(p => p.kind === "database")
    .map(p => ({ id: p.id, title: p.title || "Naamloos bord", spaceName: s.space.kind === "private" ? "Privé" : s.space.name }))),
    ...sidebar.sharedWithMe.filter(p => p.kind === "database")
      .map(p => ({ id: p.id, title: p.title || "Naamloos bord", spaceName: "Gedeeld met mij" }))];
  expect(await relationTargets(fay)).toEqual(expected);
  expect(expected.some(p => p.id === a.id)).toBe(true);
  expect(expected.some(p => p.id === b.id)).toBe(true);
  expect((await relationTargets(beheerder)).some(p => p.id === secret.id)).toBe(false);
  await unsharePage(nikita, b.id, fay.id);
  await setTeamMember(beheerder, team.id, fay.id, null);
  const after = await relationTargets(fay);
  expect(after.some(p => p.id === a.id || p.id === b.id || p.id === secret.id)).toBe(false);
  expect(after.find(p => p.id === board.id)?.spaceName).toBe("Gedeeld met mij");
  await trashPage(beheerder, board.id);
  expect((await relationTargets(fay)).some(p => p.id === board.id)).toBe(false);
});
