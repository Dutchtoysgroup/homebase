import { beforeAll, describe, expect, it } from "vitest";
import { createSharedSpace } from "./team-maken";
import { createPage, getPageAccess, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { runTool } from "@/lib/api/tools";
import { setBoardApiBlocked, setSpaceApiBlocked } from "@/lib/api-access";
import { runViaApi, stripBlocked } from "@/lib/api-scope";

let fay: CurrentUser;
const stamp = Date.now();
const run = <T = Record<string, unknown>>(name: string, args: unknown = {}) => runTool(fay, name, args) as Promise<T>;

beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `afscherm-${stamp}@test.local`, name: "Fay Afscherm" });
  fay = { id: u.id, isAdmin: false, active: true, name: u.name, email: u.email };
});

describe("R32: niet beschikbaar via API en MCP", () => {
  it("haalt verwijzingen naar afgeschermde id's uit lijsten, diep in het antwoord", () => {
    const out = stripBlocked({ items: [{ id: "a", t: 1 }, { id: "b" }, { pageId: "x", sub: [{ rowId: "b" }] }], n: 2 }, new Set(["b"]));
    expect(out).toEqual({ items: [{ id: "a", t: 1 }, { pageId: "x", sub: [] }], n: 2 });
    const same = { a: [1] };
    expect(stripBlocked(same, new Set())).toBe(same);
  });

  it("een afgeschermd bord is via de API dicht en verdwijnt uit zoeken; in de app blijft alles", async () => {
    const board = await run<{ id: string }>("create_database", { template: "bord", title: `Influencers ${stamp}` });
    const row = await run<{ id: string }>("add_row", { databaseId: board.id, title: `Samenwerking ${stamp}` });
    expect(JSON.stringify(await run("search_pages", { query: `Influencers ${stamp}` }))).toContain(board.id);

    await run("block_api_access", { databaseId: board.id });
    await expect(run("get_database", { databaseId: board.id })).rejects.toThrow(/niet beschikbaar is via de API/);
    await expect(run("get_page", { pageId: row.id })).rejects.toThrow(/niet beschikbaar is via de API/);
    await expect(run("add_row", { databaseId: board.id, title: "Nog een" })).rejects.toThrow(/niet beschikbaar is via de API/);
    expect(JSON.stringify(await run("search_pages", { query: `Influencers ${stamp}` }))).not.toContain(board.id);
    expect(JSON.stringify(await run("get_overview"))).not.toContain(board.id);

    // In de browser (buiten de API) gewoon bereikbaar.
    expect((await getPageAccess(fay, row.id)).level).toBeTruthy();
    // Via de API kan het niet weer open; in de app wel.
    await expect(runViaApi(() => setBoardApiBlocked(fay, board.id, false))).rejects.toThrow(/alleen in Homebase zelf/);
    await setBoardApiBlocked(fay, board.id, false);
    expect((await run<{ title: string }>("get_database", { databaseId: board.id })).title).toBe(`Influencers ${stamp}`);
  });

  it("een afgeschermde ruimte verdwijnt uit het overzicht en alles erin is dicht", async () => {
    await expect(run("create_shared_space", { name: `Inkoop ${stamp}` })).rejects.toThrow(/Alleen een beheerder/);
    const space = await createSharedSpace(fay, `Inkoop ${stamp}`);
    const page = await createPage(fay, { spaceId: space.id, title: `Prijzen ${stamp}` });
    expect(JSON.stringify(await run("get_overview"))).toContain(space.id);

    await run("block_api_access", { spaceId: space.id });
    const overview = JSON.stringify(await run("get_overview"));
    expect(overview).not.toContain(space.id);
    expect(overview).not.toContain(page.id);
    await expect(run("get_page", { pageId: page.id })).rejects.toThrow(/niet beschikbaar is via de API/);
    await expect(run("create_page", { spaceId: space.id, title: "Via API" })).rejects.toThrow(/niet beschikbaar is via de API/);

    await setSpaceApiBlocked(fay, space.id, false);
    expect((await run<{ title: string }>("get_page", { pageId: page.id })).title).toBe(`Prijzen ${stamp}`);
  });

  it("vraagt óf een ruimte óf een bord", async () => {
    await expect(run("block_api_access", {})).rejects.toThrow(/óf spaceId óf databaseId/);
  });
});
