import { beforeAll, describe, expect, it } from "vitest";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { handleMcp } from "@/lib/api/mcp";
import { createRow, updateRow } from "@/lib/databases";
import { TEXT_MAX_LENGTH } from "@/lib/db-model";

/**
 * Pagina-inhoud lezen en schrijven via de MCP-tools (zoals Claude ze aanroept: JSON-RPC via handleMcp), op gewone
 * pagina's én op databaserijen, en lange tekstvelden in databases. Zie ook api.test.ts.
 */

let liv: CurrentUser;
const stamp = Date.now();

type CallResult = { isError: boolean; content: { type: string; text: string }[]; structuredContent?: Record<string, unknown> };
let rpcId = 0;
async function call(name: string, args: Record<string, unknown> = {}): Promise<CallResult> {
  const reply = (await handleMcp(liv, { jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } })) as { result: CallResult };
  return reply.result;
}
/** Roept een tool aan en verwacht succes; geeft de gestructureerde uitkomst terug. */
async function ok<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const r = await call(name, args);
  if (r.isError) throw new Error(`${name} faalde: ${r.content[0]?.text}`);
  return r.structuredContent as T;
}

beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `mcp-inhoud-${stamp}@test.local`, name: "Liv Inhoud" });
  liv = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
});

async function textDatabase() {
  const dbPage = await ok<{ id: string }>("create_database", { title: `Notities ${stamp}` });
  const view = await ok<{ properties: Record<string, unknown>[]; views: unknown[] }>("get_database", { databaseId: dbPage.id });
  await ok("update_database_schema", {
    databaseId: dbPage.id,
    schema: { properties: [...view.properties, { id: "notitie", name: "Notitie", type: "text" }], views: view.views },
  });
  return dbPage.id;
}

describe("MCP: pagina-inhoud lezen en schrijven", () => {
  it("schrijft (vervangen en toevoegen) en leest als Markdown en als blokken", async () => {
    const page = await ok<{ id: string }>("create_page", { title: "Inhoud via MCP" });

    await ok("write_page_content", { pageId: page.id, mode: "replace", markdown: "# Kop\n\nEerste alinea." });
    await ok("write_page_content", { pageId: page.id, mode: "append", markdown: "- Punt een\n- Punt twee" });

    const md = await ok<{ content: { markdown: string } }>("get_page", { pageId: page.id });
    expect(md.content.markdown).toMatch(/# Kop[\s\S]*Eerste alinea\.[\s\S]*Punt een[\s\S]*Punt twee/);

    const blocks = await ok<{ content: { blocks: { type: string }[] } }>("get_page", { pageId: page.id, format: "blocks" });
    expect(blocks.content.blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "bulletListItem", "bulletListItem"]);

    // Blokken terugschrijven verliest niets.
    await ok("write_page_content", { pageId: page.id, mode: "replace", blocks: blocks.content.blocks });
    const again = await ok<{ content: { blocks: { type: string }[] } }>("get_page", { pageId: page.id, format: "blocks" });
    expect(again.content.blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "bulletListItem", "bulletListItem"]);

    const exp = await ok<{ markdown: string }>("export_page", { pageId: page.id });
    expect(exp.markdown).toContain("Eerste alinea.");
  });

  it("werkt ook op een databaserij", async () => {
    const databaseId = await textDatabase();
    const row = await ok<{ id: string }>("add_row", { databaseId, title: "Meeting" });

    await ok("write_page_content", { pageId: row.id, mode: "replace", markdown: "Actiepunten:" });
    await ok("write_page_content", { pageId: row.id, mode: "append", markdown: "1. Offerte sturen" });

    const md = await ok<{ content: { markdown: string } }>("get_page", { pageId: row.id });
    expect(md.content.markdown).toMatch(/Actiepunten:[\s\S]*Offerte sturen/);
    const blocks = await ok<{ content: { blocks: unknown[] } }>("get_page", { pageId: row.id, format: "blocks" });
    expect(blocks.content.blocks.length).toBe(2);
    expect((await ok<{ markdown: string }>("export_page", { pageId: row.id })).markdown).toContain("Offerte sturen");
  });

  it("weigert tekst schrijven in een database zelf met een duidelijke melding", async () => {
    const databaseId = await textDatabase();
    const r = await call("write_page_content", { pageId: databaseId, mode: "replace", markdown: "x" });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/database heeft geen tekst/);
  });
});

describe("lange tekstvelden in databases", () => {
  it("slaat lange tekst volledig op via add_row en update_row", async () => {
    const databaseId = await textDatabase();
    const long = "Notitie. ".repeat(9_000); // 81.000 tekens: ruim boven de oude grens van 5.000
    const row = await ok<{ id: string }>("add_row", { databaseId, title: "Lang", values: { Notitie: long } });

    const rows = (await ok<{ rows: { id: string; values: Record<string, unknown> }[] }>("get_database", { databaseId })).rows;
    expect(rows.find((r) => r.id === row.id)?.values.Notitie).toBe(long);

    const longer = "x".repeat(TEXT_MAX_LENGTH);
    await ok("update_row", { rowId: row.id, values: { Notitie: longer } });
    const after = (await ok<{ rows: { id: string; values: Record<string, unknown> }[] }>("get_database", { databaseId })).rows;
    expect((after.find((r) => r.id === row.id)?.values.Notitie as string).length).toBe(TEXT_MAX_LENGTH);
  });

  it("geeft een foutmelding boven de grens en slaat dan niets op", async () => {
    const databaseId = await textDatabase();
    const tooLong = "x".repeat(TEXT_MAX_LENGTH + 1);

    const add = await call("add_row", { databaseId, title: "Te lang", values: { Notitie: tooLong } });
    expect(add.isError).toBe(true);
    expect(add.content[0].text).toMatch(/Notitie.*te lang.*maximaal 100\.000/);
    const rows = (await ok<{ rows: { title: string }[] }>("get_database", { databaseId })).rows;
    expect(rows.some((r) => r.title === "Te lang")).toBe(false);

    const row = await ok<{ id: string }>("add_row", { databaseId, title: "Kort", values: { Notitie: "kort" } });
    const upd = await call("update_row", { rowId: row.id, values: { Notitie: tooLong } });
    expect(upd.isError).toBe(true);
    const after = (await ok<{ rows: { id: string; values: Record<string, unknown> }[] }>("get_database", { databaseId })).rows;
    expect(after.find((r) => r.id === row.id)?.values.Notitie).toBe("kort");
  });

  it("weigert te lange tekst ook in de app (createRow en updateRow)", async () => {
    const databaseId = await textDatabase();
    const tooLong = "x".repeat(TEXT_MAX_LENGTH + 1);
    await expect(createRow(liv, databaseId, { title: "App", props: { notitie: tooLong } })).rejects.toThrow(/te lang/);
    const row = await createRow(liv, databaseId, { title: "App", props: { notitie: "a".repeat(20_000) } });
    await expect(updateRow(liv, row.id, { props: { notitie: tooLong } })).rejects.toThrow(/te lang/);
  });
});
