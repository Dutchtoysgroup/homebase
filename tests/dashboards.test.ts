import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pages } from "@/db/schema";
import { createPage, getSidebar, trashPage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getBlockDatabases, getDatabase, getRowContext, saveSchema } from "@/lib/databases";
import { setSharedSpaceMember } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";
import { listBoards, listBoardChoices } from "@/lib/board-list";
import { createDashboard, setDashboard } from "@/lib/dashboards";
import * as Y from "yjs";
import { boardsInDoc, FRAGMENT } from "@/lib/yjs-text";
import { boardsOfBlock, dashboardOf, starterBlocks, sumStats, uniqueBoards, withDashboard } from "@/lib/dashboard-model";
import { boardNavFromSidebar, boardTree } from "@/lib/board-nav-model";
import { runTool } from "@/lib/api/tools";

/** 1.59: dashboards, pagina's die borden verbinden en bij Borden staan. */

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("dashboards (puur)", () => {
  it.each([
    ["calendar", "sources", JSON.stringify([{ databaseId: A }])],
    ["work", "boards", JSON.stringify([A])],
    ["chart", "boards", JSON.stringify([A])],
    ["chart", "databaseId", A],
    ["database", "databaseId", A],
  ])("herkent %s met alleen %s ook na een tweede wijziging", (type, key, value) => {
    const doc = new Y.Doc();
    const text = new Y.XmlElement("paragraph");
    doc.getXmlFragment(FRAGMENT).insert(0, [text]);
    text.insert(0, [new Y.XmlText("Gewone tekst")]);
    expect(boardsInDoc(Y.encodeStateAsUpdate(doc))).toEqual([]);
    const block = new Y.XmlElement(type.toUpperCase());
    doc.getXmlFragment(FRAGMENT).insert(1, [block]);
    block.setAttribute(key, "oud");
    block.setAttribute(key, value);
    const bytes = Y.encodeStateAsUpdate(doc);
    const padded = Buffer.concat([Buffer.alloc(10), bytes]);
    expect(boardsInDoc(padded.subarray(10))).toEqual([A]);
    doc.getXmlFragment(FRAGMENT).delete(1);
    text.insert(1, [new Y.XmlText("boards en sources")]);
    expect(boardsInDoc(Y.encodeStateAsUpdate(doc))).toEqual([]);
    doc.destroy();
  });

  it("leest de borden uit elk soort blok", () => {
    expect(boardsOfBlock("calendar", { sources: JSON.stringify([{ databaseId: A }, { databaseId: B }, { databaseId: "geen-id" }]) })).toEqual([A, B]);
    expect(boardsOfBlock("work", { boards: JSON.stringify([B]) })).toEqual([B]);
    expect(boardsOfBlock("chart", { databaseId: A, boards: JSON.stringify([B]) })).toEqual([A, B]);
    expect(boardsOfBlock("database", { databaseId: A })).toEqual([A]);
    expect(boardsOfBlock("paragraph", { databaseId: A })).toEqual([]);
    expect(boardsOfBlock("calendar", { sources: "{kapot" })).toEqual([]);
    expect(uniqueBoards([A, B, A.toUpperCase()])).toEqual([A, B]);
  });

  it("het kenmerk laat andere inhoud staan", () => {
    const content = { template: { id: "x" } };
    const on = withDashboard(content, { boards: [A] });
    expect(on).toEqual({ template: { id: "x" }, dashboard: { boards: [A] } });
    expect(dashboardOf(on)).toEqual({ boards: [A] });
    expect(withDashboard(on, null)).toEqual({ template: { id: "x" } });
    expect(dashboardOf(null)).toBeNull();
    expect(dashboardOf({ dashboard: "rommel" })).toBeNull();
  });

  it("telt op en begint met een kalender van alle borden", () => {
    expect(sumStats([{ items: 3, open: 2, late: 1, mine: 0 }, { items: 1, open: 1, late: 0, mine: 1 }])).toEqual({ items: 4, open: 3, late: 1, mine: 1 });
    const [intro, cal] = starterBlocks([A, B], { intro: "Uitleg", calendar: "Deadlines" }) as { type: string; props?: Record<string, unknown> }[];
    expect(intro!.type).toBe("paragraph");
    expect(cal!.type).toBe("calendar");
    expect(boardsOfBlock("calendar", cal!.props!)).toEqual([A, B]);
  });

  it("de zijbalk zet een dashboard bij de borden, met eigen kenmerk", () => {
    const tree = boardTree([
      { id: "p", title: "Marketing", icon: null, parentId: null, board: false },
      { id: "b", title: "Campagnes", icon: null, parentId: "p", board: true },
      { id: "d", title: "Planning", icon: null, parentId: "p", board: false, dashboard: true },
      { id: "x", title: "Losse pagina", icon: null, parentId: null, board: false },
    ]);
    expect(tree).toEqual([
      {
        kind: "folder", id: "p", title: "Marketing", icon: null,
        children: [
          { kind: "board", id: "b", title: "Campagnes", icon: null },
          { kind: "board", id: "d", title: "Planning", icon: null, dashboard: true },
        ],
      },
    ]);
  });
});

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `dsh-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, team: string, campagnes: string, content: string, geheim: string;

beforeAll(async () => {
  [ann, bob] = await Promise.all([cu("Ann"), cu("Bob")]);
  team = (await createSharedSpace(ann, `Marketing ${stamp}`)).id;
  await setSharedSpaceMember(ann, team, bob.id, "edit");
  campagnes = (await createDatabase(ann, { spaceId: team }, { title: "Campagnes", template: "bord" })).id;
  content = (await createDatabase(ann, { spaceId: team }, { title: "Content", template: "bord" })).id;
  // Een bord in Anns privé-ruimte: Bob kan er niet bij.
  const priv = (await getSidebar(ann)).privateSpace!.space.id;
  geheim = (await createDatabase(ann, { spaceId: priv }, { title: "Geheim", template: "bord" })).id;
  const deadline = (id: string) => getDatabase(ann, id).then((d) => d.schema.properties.find((p) => p.type === "date")!.id);
  const [dc, dk, dg] = await Promise.all([deadline(campagnes), deadline(content), deadline(geheim)]);
  await createRow(ann, campagnes, { title: "Zomer", props: { [dc]: { start: "2020-01-01" } } });
  await createRow(ann, campagnes, { title: "Winter", props: { [dc]: { start: "2999-01-01" } } });
  await createRow(ann, content, { title: "Blog", props: { [dk]: { start: "2020-01-01" } } });
  await createRow(ann, geheim, { title: "Verrassing", props: { [dg]: { start: "2020-01-01" } } });
});

describe("dashboards (server)", () => {
  it("deelt bronnen tussen blokken, met dezelfde rechten op gekoppelde en privéborden", async () => {
    const { id } = await createDatabase(ann, { spaceId: team }, { title: "Statusoverzicht", template: "bord" });
    const { schema } = await getDatabase(ann, id);
    await saveSchema(ann, id, { ...schema, properties: [
      ...schema.properties,
      { id: "bron", name: "Bron", type: "relation", relation: { databaseId: campagnes } },
      { id: "anderebron", name: "Ander bord", type: "relation", relation: { databaseId: geheim } },
    ] });
    const row = await createRow(ann, id, { title: "Status" });
    const result = await getBlockDatabases(bob, [id, campagnes, geheim, id, A]);
    expect(result.map(b => b.id).sort()).toEqual([id, campagnes].sort());
    const source = result.find(b => b.id === id)!;
    expect(Object.keys(source.related)).toEqual([campagnes]);
    expect(source.related[campagnes]!.rows.map(r => r.title)).toEqual(["Zomer", "Winter"]);
    expect(JSON.stringify(result)).not.toContain("Verrassing");
    const direct = await getDatabase(bob, id, { lazyArchive: true, omitSelfRelated: true });
    expect(direct).toMatchObject(source);
    expect((await getRowContext(bob, row.id))!.related).toEqual(source.related);
    expect(Object.keys((await getRowContext(ann, row.id))!.related).sort()).toEqual([campagnes, geheim].sort());
    expect((await getBlockDatabases(ann, [id]))[0]!.related[geheim]!.rows[0]!.title).toBe("Verrassing");
    const linked = async (viewer: CurrentUser) => (await getBlockDatabases(viewer, [id], "computed"))[0]!.related;
    expect(await linked(ann)).toEqual({});
    const current = (await getDatabase(ann, id)).schema;
    await saveSchema(ann, id, { ...current, properties: [
      ...current.properties,
      { id: "n", name: "Aantal", type: "rollup", rollup: { relation: "bron", target: "title", fn: "count" } },
    ] }, current);
    expect(Object.keys(await linked(ann))).toEqual([campagnes]);
    const counted = (await getDatabase(ann, id)).schema;
    await saveSchema(ann, id, { ...counted, properties: [
      ...counted.properties,
      { id: "naam", name: "Resultaat", type: "formula", formula: { expression: 'prop("Ander bord")' } },
    ] }, counted);
    expect(Object.keys(await linked(ann)).sort()).toEqual([campagnes, geheim].sort());
    expect(Object.keys(await linked(bob))).toEqual([campagnes]);
  });

  it("maakt een dashboard met een kalender en zet het bij Borden, met opgetelde getallen", async () => {
    const d = await createDashboard(ann, { spaceId: team, title: "Planning & opvolging", boardIds: [campagnes, content] });
    expect(d.boards).toEqual([campagnes, content]);
    const [row] = await db.select({ content: pages.content, doc: pages.doc, fullWidth: pages.fullWidth }).from(pages).where(eq(pages.id, d.id));
    expect(row!.fullWidth).toBe(true);
    expect(dashboardOf(row!.content)).toEqual({ boards: [campagnes, content] });
    expect(boardsInDoc(new Uint8Array(row!.doc!))).toEqual([campagnes, content]);

    const space = (await listBoards(bob)).find((s) => s.id === team)!;
    const dash = space.boards.find((b) => b.id === d.id)!;
    expect((await listBoardChoices(bob)).find(s => s.id === team)?.boards.map(b => [b.id, b.kind]))
      .toEqual(space.boards.map(b => [b.id, b.kind]));
    expect(dash).toMatchObject({ kind: "dashboard", title: "Planning & opvolging", items: 3, open: 3, late: 2 });
    expect(dash.connected!.map((c) => c.title).sort()).toEqual(["Campagnes", "Content"]);
    expect(space.boards.find((b) => b.id === campagnes)!.kind).toBe("board");

    // In de zijbalk bij de borden, niet in de paginaboom.
    const nav = boardNavFromSidebar(await getSidebar(bob));
    const group = nav.find((g) => g.key === team)!;
    expect(group.nodes).toContainEqual({ kind: "board", id: d.id, title: "Planning & opvolging", icon: null, dashboard: true });
  });

  it("telt alleen borden mee die jij kunt zien", async () => {
    const d = await createDashboard(ann, { spaceId: team, title: "Alles", boardIds: [campagnes, geheim] });
    const forAnn = (await listBoards(ann)).find((s) => s.id === team)!.boards.find((b) => b.id === d.id)!;
    expect(forAnn).toMatchObject({ items: 3, late: 2 });
    const forBob = (await listBoards(bob)).find((s) => s.id === team)!.boards.find((b) => b.id === d.id)!;
    expect(forBob).toMatchObject({ items: 2, late: 1 });
    expect(forBob.connected!.map((c) => c.title)).toEqual(["Campagnes"]);
  });

  it("weigert borden die je niet kunt openen, gewone tabellen en te veel borden", async () => {
    await expect(createDashboard(bob, { spaceId: team, title: "X", boardIds: [geheim] })).rejects.toThrow();
    const weg = await createDatabase(ann, { spaceId: team }, { title: "Verwijderd", template: "bord" });
    await trashPage(ann, weg.id);
    const active = await getBlockDatabases(bob, [weg.id, geheim, content, content]);
    expect(active.map(d => [d.id, d.title])).toEqual([[content, "Content"]]);
    await expect(createDashboard(ann, { spaceId: team, title: "X", boardIds: [campagnes, weg.id] })).rejects.toThrow();
    await expect(createDashboard(bob, { spaceId: team, title: "X", boardIds: [campagnes, geheim] })).rejects.toThrow();
    const tabel = (await createDatabase(ann, { spaceId: team }, { title: "Tabel", template: "leeg" })).id;
    await expect(createDashboard(ann, { spaceId: team, title: "X", boardIds: [tabel] })).rejects.toThrow();
    await expect(createDashboard(ann, { spaceId: team, title: "X", boardIds: [] })).rejects.toThrow();
    await expect(createDashboard(ann, { spaceId: team, title: "X", boardIds: Array.from({ length: 11 }, () => crypto.randomUUID()) })).rejects.toThrow();
  });

  it("houdt de verbonden borden bij als de blokken veranderen, en kan aan en uit", async () => {
    const page = await createPage(ann, { spaceId: team, title: "Overzicht" });
    await runTool(ann, "write_page_content", {
      pageId: page.id,
      mode: "replace",
      blocks: [{ type: "work", props: { kind: "deadlines", boards: JSON.stringify([content]) } }],
    });
    // Nog geen dashboard: staat niet bij Borden.
    expect((await listBoards(ann)).find((s) => s.id === team)!.boards.some((b) => b.id === page.id)).toBe(false);

    expect(await runTool(ann, "set_dashboard", { pageId: page.id, dashboard: true })).toEqual({ dashboard: true, boards: [content] });
    await runTool(ann, "write_page_content", {
      pageId: page.id,
      mode: "append",
      blocks: [{ type: "chart", props: { databaseId: campagnes, kind: "bar" } }],
    });
    const after = (await listBoards(ann)).find((s) => s.id === team)!.boards.find((b) => b.id === page.id)!;
    expect(after.connected!.map((c) => c.id).sort()).toEqual([campagnes, content].sort());

    expect(await runTool(ann, "set_dashboard", { pageId: page.id, dashboard: false })).toEqual({ dashboard: false, boards: [] });
    expect((await listBoards(ann)).find((s) => s.id === team)!.boards.some((b) => b.id === page.id)).toBe(false);
    // Uitzetten laat de inhoud staan.
    const [row] = await db.select({ doc: pages.doc }).from(pages).where(eq(pages.id, page.id));
    expect(boardsInDoc(new Uint8Array(row!.doc!)).sort()).toEqual([campagnes, content].sort());
  });

  it("alleen een gewone pagina met bewerkrecht; via de API net zo", async () => {
    await expect(setDashboard(ann, campagnes, true)).rejects.toThrow();
    const d = (await runTool(bob, "create_dashboard", { spaceId: team, title: "Van Bob", boardIds: [campagnes] })) as { id: string; boards: string[] };
    expect(d.boards).toEqual([campagnes]);
    const lezer = await cu("Lezer");
    await setSharedSpaceMember(ann, team, lezer.id, "read");
    await expect(runTool(lezer, "set_dashboard", { pageId: d.id, dashboard: false })).rejects.toThrow();
    await expect(runTool(lezer, "create_dashboard", { spaceId: team, title: "Mag niet", boardIds: [campagnes] })).rejects.toThrow();
    const viaApi = (await runTool(lezer, "list_boards", { query: "van bob" })) as { boards: { kind: string }[] }[];
    expect(viaApi[0]!.boards[0]!.kind).toBe("dashboard");
  });
});
