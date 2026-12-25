import { beforeAll, describe, expect, it } from "vitest";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { getDatabase } from "@/lib/databases";
import { createApiToken, listApiTokens, revokeApiToken, userFromBearer, userFromMarketingId } from "@/lib/api/tokens";
import { runTool, ToolError, toolsFor } from "@/lib/api/tools";
import { handleMcp } from "@/lib/api/mcp";
import { signForTest, verifyPlatformRequest } from "@/lib/api/platform";
import { openApi } from "@/lib/api/openapi";

let fay: CurrentUser, nikita: CurrentUser, beheerder: CurrentUser;
const asCurrent = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({
  id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email,
});
const stamp = Date.now();
const run = <T = Record<string, unknown>>(u: CurrentUser, name: string, args: unknown = {}) => runTool(u, name, args) as Promise<T>;

beforeAll(async () => {
  fay = asCurrent(await upsertUserFromLogin({ entraOid: null, marketingId: `00000000-0000-4000-8000-${String(stamp).slice(-12)}`, email: `api-fay-${stamp}@test.local`, name: "Fay API" }));
  nikita = asCurrent(await upsertUserFromLogin({ entraOid: null, email: `api-nikita-${stamp}@test.local`, name: "Nikita API" }));
  beheerder = asCurrent(await upsertUserFromLogin({ entraOid: null, email: `api-admin-${stamp}@test.local`, name: "Beheerder API", isAdmin: true }));
});

describe("API-sleutels", () => {
  it("geeft een sleutel die bij de eigenaar hoort, en na intrekken niet meer werkt", async () => {
    const { token, id } = await createApiToken(fay, "Test");
    expect(token).toMatch(/^hb_[A-Za-z0-9_-]{43}$/);
    expect((await userFromBearer(`Bearer ${token}`))?.id).toBe(fay.id);
    expect(await userFromBearer(`Bearer ${token}x`)).toBeNull();
    expect(await userFromBearer(token)).toBeNull();
    expect((await listApiTokens(fay)).map((t) => t.id)).toContain(id);
    await revokeApiToken(nikita, id); // een ander kan hem niet intrekken
    expect(await userFromBearer(`Bearer ${token}`)).not.toBeNull();
    await revokeApiToken(fay, id);
    expect(await userFromBearer(`Bearer ${token}`)).toBeNull();
  });

  it("vindt een gebruiker op zijn Marketing-id", async () => {
    expect((await userFromMarketingId(`00000000-0000-4000-8000-${String(stamp).slice(-12)}`))?.id).toBe(fay.id);
  });
});

describe("tools", () => {
  it("maakt een pagina met Markdown en leest hem terug", async () => {
    const page = await run<{ id: string }>(fay, "create_page", { title: "Notulen API", markdown: "# Agenda\n\n- Punt een\n- Punt twee" });
    const got = await run<{ title: string; content: { markdown: string } }>(fay, "get_page", { pageId: page.id });
    expect(got.title).toBe("Notulen API");
    expect(got.content.markdown).toContain("# Agenda");
    expect(got.content.markdown).toContain("Punt twee");

    await run(fay, "write_page_content", { pageId: page.id, mode: "append", markdown: "Besluit: **doen**." });
    const after = await run<{ content: { markdown: string } }>(fay, "get_page", { pageId: page.id });
    expect(after.content.markdown).toMatch(/# Agenda[\s\S]*Punt twee[\s\S]*Besluit: \*\*doen\*\*/);

    await run(fay, "write_page_content", { pageId: page.id, mode: "replace", markdown: "Alleen dit." });
    const replaced = await run<{ content: { markdown: string } }>(fay, "get_page", { pageId: page.id });
    expect(replaced.content.markdown.trim()).toBe("Alleen dit.");

    const hits = await run<unknown[]>(fay, "search_pages", { query: "Notulen API" });
    expect(JSON.stringify(hits)).toContain(page.id);
  });

  it("laat een collega niet in je privé-pagina, ook niet via de API", async () => {
    const page = await run<{ id: string }>(fay, "create_page", { title: "Geheim" });
    await expect(runTool(nikita, "get_page", { pageId: page.id })).rejects.toBeInstanceOf(ToolError);
    await expect(runTool(beheerder, "get_page", { pageId: page.id })).rejects.toMatchObject({ status: 403 });
    await run(fay, "share_page", { pageId: page.id, person: nikita.email, level: "read" });
    expect((await run<{ level: string }>(nikita, "get_page", { pageId: page.id })).level).toBe("read");
    await expect(runTool(nikita, "write_page_content", { pageId: page.id, mode: "replace", markdown: "x" })).rejects.toBeInstanceOf(ToolError);
  });

  it("vult een database op veld- en optienaam, en zegt het als een optie niet bestaat", async () => {
    const dbPage = await run<{ id: string }>(fay, "create_database", { template: "taken", title: "Taken API" });
    const view = await run<{ properties: { name: string; type: string; options?: { name: string }[] }[] }>(fay, "get_database", { databaseId: dbPage.id });
    const status = view.properties.find((p) => p.type === "status")!;
    const firstOption = status.options![0].name;
    const row = await run<{ id: string }>(fay, "add_row", { databaseId: dbPage.id, title: "Rij via API", values: { [status.name]: firstOption } });
    const rows = (await run<{ rows: { id: string; values: Record<string, unknown> }[] }>(fay, "get_database", { databaseId: dbPage.id })).rows;
    expect(rows.find((r) => r.id === row.id)?.values[status.name]).toBe(firstOption);

    await expect(runTool(fay, "add_row", { databaseId: dbPage.id, values: { [status.name]: "Bestaat niet" } })).rejects.toThrow(/geen optie/);
    await expect(runTool(fay, "add_row", { databaseId: dbPage.id, values: { Onzin: 1 } })).rejects.toThrow(/Onbekende kolom/);

    await run(fay, "add_database_option", { databaseId: dbPage.id, property: status.name, name: "Wacht op klant", color: "orange", group: "doing" });
    await run(fay, "update_row", { rowId: row.id, values: { [status.name]: "wacht op klant" } });
    const updated = (await run<{ rows: { id: string; values: Record<string, unknown> }[] }>(fay, "get_database", { databaseId: dbPage.id })).rows;
    expect(updated.find((r) => r.id === row.id)?.values[status.name]).toBe("Wacht op klant");
  });

  it("voegt veel rijen tegelijk toe, en niets als er één niet klopt", async () => {
    const dbPage = await run<{ id: string }>(fay, "create_database", { template: "taken", title: "Bulk API" });
    const view = await run<{ properties: { name: string; type: string; options?: { name: string }[] }[] }>(fay, "get_database", { databaseId: dbPage.id });
    const status = view.properties.find((p) => p.type === "status")!;
    const ok = await run<{ added: number }>(fay, "add_rows", {
      databaseId: dbPage.id,
      rows: [{ title: "Een", values: { [status.name]: status.options![0].name } }, { title: "Twee" }, { title: "Drie" }],
    });
    expect(ok.added).toBe(3);
    await expect(runTool(fay, "add_rows", { databaseId: dbPage.id, rows: [{ title: "Vier" }, { title: "Vijf", values: { Onzin: 1 } }] })).rejects.toThrow(/Item 2 \(Vijf\)/);
    expect((await run<{ rows: unknown[] }>(fay, "get_database", { databaseId: dbPage.id })).rows).toHaveLength(3);
  });

  it("zoekt personen en gekoppelde items ook voor de laatste rij en controleert toegang tot elk bord", async () => {
    const create = (user: CurrentUser) => run<{ id: string }>(user, "create_database", { template: "leeg", title: "Test" });
    const [{ id }, other, hidden] = await Promise.all([create(fay), create(fay), create(nikita)]);
    const source = await run<{ id: string }>(fay, "add_row", { databaseId: other.id, title: "Bron" });
    await run(nikita, "add_row", { databaseId: hidden.id, title: "Privé" });
    await run(nikita, "share_page", { pageId: hidden.id, person: fay.id, level: "read" });
    const schema = await run<{ views: unknown[] }>(fay, "get_database", { databaseId: id });
    await run(fay, "update_database_schema", { databaseId: id, schema: { views: schema.views, properties: [
      { id: "p", type: "person", name: "Eigenaar" },
      { id: "a", type: "relation", name: "Ander", relation: { databaseId: other.id } },
      { id: "b", type: "relation", name: "Zelf", relation: { databaseId: id } },
      { id: "c", type: "relation", name: "Verborgen", relation: { databaseId: hidden.id } },
    ] } });
    await run(nikita, "unshare_page", { pageId: hidden.id, person: fay.id });
    const self = await run<{ id: string }>(fay, "add_row", { databaseId: id, title: "Basis" });
    await run(fay, "add_rows", { databaseId: id, rows: [
      { title: "Leeg" },
      { title: "Gevuld", values: { " eigenaar ": nikita.email, a: "Bron", Zelf: self.id } },
    ] });
    const data = await getDatabase(fay, id);
    expect(data.rows.find(r => r.title === "Gevuld")!.props).toMatchObject({ p: [nikita.id], a: [source.id], b: [self.id] });
    await expect(run(fay, "add_row", { databaseId: id, values: { Verborgen: "Privé" } })).rejects.toThrow(/niet gevonden/);
  });

  it("schema via de API: sjablonen en slot blijven staan, en get_database toont de sjablonen", async () => {
    const dbPage = await run<{ id: string }>(fay, "create_database", { template: "leeg", title: "Schema API" });
    const row = await run<{ id: string }>(fay, "add_row", { databaseId: dbPage.id, title: "Basis" });
    const saved = await run<{ template: { id: string } }>(fay, "save_row_as_template", { rowId: row.id, name: "Basis", title: "Nieuw item", default: true });
    const before = await run<{ properties: unknown[]; views: unknown[] }>(fay, "get_database", { databaseId: dbPage.id });
    await run(fay, "update_database_schema", { databaseId: dbPage.id, schema: { properties: before.properties, views: before.views, locked: true } });
    await run(fay, "update_database_schema", { databaseId: dbPage.id, schema: { properties: before.properties, views: before.views } });
    const after = await run<{ locked: boolean; templates: { id: string; title: string; default: boolean }[] }>(fay, "get_database", { databaseId: dbPage.id });
    expect(after.locked).toBe(true);
    expect(after.templates).toEqual([expect.objectContaining({ id: saved.template.id, title: "Nieuw item", default: true })]);

    await run(fay, "update_row_template", { databaseId: dbPage.id, templateId: saved.template.id, name: "Start" });
    const fromDefault = await run<{ title: string }>(fay, "add_row_from_template", { databaseId: dbPage.id });
    expect(fromDefault.title).toBe("Nieuw item");
  });

  it("schema via de API: board.itemName komt aan en de kolombreedtes blijven staan", async () => {
    const board = await run<{ id: string }>(fay, "create_database", { template: "bord", title: "Bord API" });
    const before = await run<{ properties: { id: string }[]; views: unknown[]; board: Record<string, unknown> }>(fay, "get_database", { databaseId: board.id });
    await run(fay, "set_board_column_width", { databaseId: board.id, column: "title", width: 320 });
    await run(fay, "update_database_schema", { databaseId: board.id, schema: { properties: before.properties, views: before.views, board: { ...before.board, itemName: "taak" } } });
    const after = (await getDatabase(fay, board.id)).schema;
    expect(after.board?.itemName).toBe("taak");
    expect(after.board?.widths?.title).toBe(320);
  });

  it("zet een taak in je To Do", async () => {
    await run(fay, "add_task", { title: `Bellen ${stamp}`, day: "2026-12-01" });
    const tasks = await run<{ title: string; day: string | null }[]>(fay, "my_tasks");
    expect(tasks.find((t) => t.title === `Bellen ${stamp}`)?.day).toBe("2026-12-01");
  });

  it("geeft ongeldige invoer en onbekende tools een nette fout", async () => {
    await expect(runTool(fay, "get_page", { pageId: "geen-uuid" })).rejects.toMatchObject({ status: 400 });
    await expect(runTool(fay, "bestaat_niet", {})).rejects.toMatchObject({ status: 404 });
  });

  it("toont beheertools alleen aan beheerders", async () => {
    expect(toolsFor(fay).some((t) => t.adminOnly)).toBe(false);
    expect(toolsFor(beheerder).some((t) => t.name === "admin_overview")).toBe(true);
    await expect(runTool(fay, "admin_overview", {})).rejects.toMatchObject({ status: 404 });
  });
});

describe("MCP", () => {
  it("spreekt het protocol: initialize, tools/list, tools/call, notificaties", async () => {
    const init = (await handleMcp(fay, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })) as { result: { protocolVersion: string } };
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect(await handleMcp(fay, { jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();

    const list = (await handleMcp(fay, { jsonrpc: "2.0", id: 2, method: "tools/list" })) as { result: { tools: { name: string; inputSchema: { type: string }; annotations: { readOnlyHint: boolean } }[] } };
    const names = list.result.tools.map((t) => t.name);
    expect(names).toContain("write_page_content");
    expect(list.result.tools.every((t) => t.inputSchema.type === "object")).toBe(true);
    expect(list.result.tools.find((t) => t.name === "get_page")?.annotations.readOnlyHint).toBe(true);

    const who = (await handleMcp(fay, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "whoami", arguments: {} } })) as { result: { isError: boolean; structuredContent: { email: string } } };
    expect(who.result).toMatchObject({ isError: false, structuredContent: { email: fay.email } });

    const bad = (await handleMcp(fay, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "get_page", arguments: { pageId: "x" } } })) as { result: { isError: boolean } };
    expect(bad.result.isError).toBe(true);
  });

  it("controleert de handtekening van de platform-MCP", () => {
    const secret = "s".repeat(40);
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const actor = { id: "6f3c0000-0000-4000-8000-000000000001", name: "Fay", email: "fay@x.nl", role: "editor" };
    const sig = signForTest(secret, "/platform/mcp", body, actor);
    expect(verifyPlatformRequest(secret, sig, "/platform/mcp", body)).toEqual(actor);
    expect(verifyPlatformRequest(secret, sig, "/platform/mcp", body + " ")).toBeNull();
    expect(verifyPlatformRequest("t".repeat(40), sig, "/platform/mcp", body)).toBeNull();
    expect(verifyPlatformRequest(secret, sig, "/platform/manage", body)).toBeNull();
    const old = signForTest(secret, "/platform/mcp", body, actor, Math.floor(Date.now() / 1000) - 60);
    expect(verifyPlatformRequest(secret, old, "/platform/mcp", body)).toBeNull();
  });

  it("beschrijft de REST-API als OpenAPI", () => {
    const spec = openApi("https://homebase.test") as { paths: Record<string, unknown> };
    expect(Object.keys(spec.paths)).toContain("/api/v1/create_page");
  });
});
