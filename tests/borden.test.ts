import { beforeAll, describe, expect, it } from "vitest";
import { AccessError, batchPageAccess, getPageAccess, getSidebar, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, deletedRows, deleteRow, getBlockDatabases, getDatabase, getDatabaseForView, getDatabaseInfo, getDatabaseSelection, getRowContext, myTasks, notePreviews, saveSchema, updateRow } from "@/lib/databases";
import { getBoardRules, setBoardRule } from "@/lib/boards";
import { writeContent } from "@/lib/api/content";
import { duplicatePage } from "@/lib/duplicate";
import { searchPages } from "@/lib/search";
import { checkItemChange, mergeBoardSchema, redactSchema, resolveBoardPerms, type BoardRule } from "@/lib/board-model";
import { makeDbSchema } from "@/lib/db-templates";
import type { DbSchema } from "@/lib/db-model";

const stamp = Date.now();
let sven: CurrentUser, liv: CurrentUser, nikki: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  sven = cu(await upsertUserFromLogin({ entraOid: `b-sven-${stamp}`, email: `b-sven-${stamp}@test.local`, name: "Sven" }));
  liv = cu(await upsertUserFromLogin({ entraOid: `b-liv-${stamp}`, email: `b-liv-${stamp}@test.local`, name: "Liv" }));
  nikki = cu(await upsertUserFromLogin({ entraOid: `b-nikki-${stamp}`, email: `b-nikki-${stamp}@test.local`, name: "Nikki" }));
});

describe("rechtenmodel (pure functies)", () => {
  const schema = makeDbSchema("bord");
  const [groep, eigenaar, status] = schema.properties;
  const [dezeWeek, later] = groep.options!;
  const rules: BoardRule[] = [
    { targetType: "column", targetId: status.id, viewers: ["a"], editors: null },
    { targetType: "column", targetId: eigenaar.id, viewers: null, editors: ["a"] },
    { targetType: "group", targetId: later.id, viewers: ["a"], editors: ["a"] },
  ];

  it("wie volledige toegang heeft, mag alles", () => {
    const p = resolveBoardPerms(rules, "b", true);
    expect(p.manage).toBe(true);
    expect(p.hiddenColumns.size + p.readOnlyColumns.size + p.hiddenGroups.size).toBe(0);
  });

  it("verbergt kolommen en groepen voor wie niet op de lijst staat", () => {
    const p = resolveBoardPerms(rules, "b", false);
    expect([...p.hiddenColumns]).toEqual([status.id]);
    expect(p.readOnlyColumns).toEqual(new Set([status.id, eigenaar.id]));
    expect([...p.hiddenGroups]).toEqual([later.id]);
    const r = redactSchema(schema, p);
    expect(r.properties.map((x) => x.id)).not.toContain(status.id);
    expect(r.properties.find((x) => x.id === groep.id)!.options!.map((o) => o.id)).toEqual([dezeWeek.id]);
    expect(r.views[0].visible).not.toContain(status.id);
  });

  it("weigert wijzigingen aan alleen-lezen kolommen en het verplaatsen naar een afgeschermde groep", () => {
    const p = resolveBoardPerms(rules, "b", false);
    expect(() => checkItemChange(schema, p, { [eigenaar.id]: [] }, dezeWeek.id)).toThrow(/Eigenaar/);
    expect(() => checkItemChange(schema, p, { [groep.id]: later.id }, dezeWeek.id)).toThrow();
    expect(() => checkItemChange(schema, p, { [groep.id]: dezeWeek.id }, dezeWeek.id)).not.toThrow();
  });

  it("houdt bij opslaan verborgen kolommen en groepen vast", () => {
    const p = resolveBoardPerms(rules, "b", false);
    const seen = redactSchema(schema, p);
    const edited: DbSchema = { ...seen, properties: seen.properties.filter((x) => x.id !== eigenaar.id).map((x) => (x.id === groep.id ? { ...x, options: [...x.options!, { id: "nieuw", name: "Nieuw", color: "red" }] } : x)) };
    const merged = mergeBoardSchema(schema, edited, p, new Set([status.id, eigenaar.id]), new Set([later.id]));
    expect(merged.properties.map((x) => x.id)).toEqual(schema.properties.map((x) => x.id));
    expect(merged.properties.find((x) => x.id === groep.id)!.options!.map((o) => o.id)).toEqual([dezeWeek.id, later.id, "nieuw"]);
    expect(merged.board).toEqual(schema.board);
  });
});

describe("borden met rechten (database)", () => {
  let boardId: string, schema: DbSchema;
  let ids: { groep: string; eigenaar: string; status: string; dezeWeek: string; later: string };
  let openItem: string, secretItem: string;

  beforeAll(async () => {
    const space = (await getSidebar(sven)).privateSpace!;
    boardId = (await createDatabase(sven, { spaceId: space.space.id }, { title: "Campagnes", template: "bord" })).id;
    schema = (await getDatabase(sven, boardId)).schema;
    const [groep, eigenaar, status] = schema.properties;
    ids = { groep: groep.id, eigenaar: eigenaar.id, status: status.id, dezeWeek: groep.options![0].id, later: groep.options![1].id };
    openItem = (await createRow(sven, boardId, { title: "Kerstcampagne", props: { [ids.eigenaar]: [liv.id] } })).id;
    secretItem = (await createRow(sven, boardId, { title: "Geheim budgetplan", props: { [ids.groep]: ids.later, [ids.eigenaar]: [liv.id] } })).id;
    await sharePage(sven, boardId, liv.id, "edit");
    await sharePage(sven, boardId, nikki.id, "edit");
    await setBoardRule(sven, boardId, { targetType: "group", targetId: ids.later, viewers: [nikki.id], editors: null });
    await setBoardRule(sven, boardId, { targetType: "column", targetId: ids.status, viewers: [nikki.id], editors: null });
    await setBoardRule(sven, boardId, { targetType: "column", targetId: ids.eigenaar, viewers: null, editors: [nikki.id] });
  });

  it("een nieuw item zonder groep komt in de eerste groep", async () => {
    const data = await getDatabase(sven, boardId);
    expect(data.rows.find((r) => r.id === openItem)!.props[ids.groep]).toBe(ids.dezeWeek);
    expect(data.board?.manage).toBe(true);
    expect(data.board?.rules).toHaveLength(3);
  });

  it("Liv ziet de afgeschermde groep en kolom niet, ook niet in de rijwaarden", async () => {
    const data = await getDatabase(liv, boardId);
    expect(data.rows.map((r) => r.title)).toEqual(["Kerstcampagne"]);
    expect(data.schema.properties.map((p) => p.id)).not.toContain(ids.status);
    expect(Object.keys(data.rows[0].props)).not.toContain(ids.status);
    expect(data.board).toEqual({ manage: false, readOnlyColumns: [ids.eigenaar], readOnlyGroups: [], lockedColumns: [ids.eigenaar], lockedGroups: [], buttons: [], automationCount: 0 });
    expect(data.board?.rules).toBeUndefined();
    const [source] = await getBlockDatabases(liv, [boardId]);
    expect(source?.schema).toEqual(data.schema);
    const info = await getDatabaseInfo(liv, boardId);
    expect(info).toEqual({ id: boardId, title: data.title, schema: data.schema, canEditSchema: data.canEditSchema });
    expect(source?.rows).toEqual(data.rows);
    const { getDatabaseForExport } = await import("@/lib/databases");
    const { cursor, commentCounts, ...expected } = data;
    expect(cursor).toBeTruthy();
    expect(commentCounts).toEqual({});
    expect(await getDatabaseForExport(liv, boardId)).toEqual(expected);
  });

  it("een bord onder een afgeschermd item biedt alleen eigenaren met bewerkrechten voor die groep", async () => {
    const { ownerCandidates } = await import("@/lib/board-owner");
    const nested = (await createDatabase(sven, { parentId: secretItem }, { title: "Test", template: "bord" })).id;
    const sub = await createRow(sven, nested, { title: "Op genest bord" });
    expect((await getPageAccess(nikki, sub.id)).itemBoard).toBeUndefined();
    expect((await getRowContext(nikki, sub.id))!.canCreateOptions).toBe(true);
    const idsOf = async () => (await ownerCandidates(sven, nested)).map((p) => p.id);
    expect(await idsOf()).toContain(nikki.id);
    expect(await idsOf()).not.toContain(liv.id);
    await setBoardRule(sven, boardId, { targetType: "group", targetId: ids.later, viewers: null, editors: [nikki.id] });
    try {
      expect(await idsOf()).not.toContain(liv.id);
      expect((await getRowContext(liv, sub.id))!.canCreateOptions).toBe(false);
    } finally {
      await setBoardRule(sven, boardId, { targetType: "group", targetId: ids.later, viewers: [nikki.id], editors: null });
    }
  });

  it("ook bij één bewerking gelden groeps- en kolomrechten en de grens van het bord", async () => {
    const open = await getPageAccess(liv, openItem);
    const secret = await getPageAccess(sven, secretItem);
    const selected = await getDatabaseSelection(liv, boardId, [open.page, secret.page, { ...open.page, parentId: secretItem }]);
    expect(selected.rows).toEqual((await getDatabase(liv, boardId)).rows);
    expect(selected.rows[0]!.props).not.toHaveProperty(ids.status);
  });

  it("Nikki ziet alles waarvoor ze gekozen is", async () => {
    const data = await getDatabase(nikki, boardId);
    expect(data.rows.map((r) => r.title).sort()).toEqual(["Geheim budgetplan", "Kerstcampagne"]);
    expect(data.schema.properties.map((p) => p.id)).toContain(ids.status);
  });

  it("een item in een afgeschermde groep kun je niet openen, zoeken of als taak zien", async () => {
    await expect(getPageAccess(liv, secretItem)).rejects.toBeInstanceOf(AccessError);
    const levels = await batchPageAccess(liv, [boardId, secretItem, openItem]);
    expect(levels.get(boardId)).toBe("edit");
    expect(levels.get(openItem)).toBe("edit");
    expect(levels.has(secretItem)).toBe(false);
    expect((await searchPages(liv, "budgetplan")).map((h) => h.id)).not.toContain(secretItem);
    expect((await searchPages(nikki, "budgetplan")).map((h) => h.id)).toContain(secretItem);
    const tasks = (await myTasks(liv)).map((t) => t.id);
    expect(tasks).toContain(openItem);
    expect(tasks).not.toContain(secretItem);
  });

  it("voorvertoningen tonen alleen gevulde notities in zichtbare groepen", async () => {
    await writeContent(sven, secretItem, { markdown: "Vertrouwelijk", mode: "replace" });
    expect(await notePreviews(liv, boardId)).toEqual({});
    expect(await notePreviews(nikki, boardId)).toEqual({ [secretItem]: "Vertrouwelijk" });
  });

  it("controleert twee relaties naar hetzelfde bord met behoud van kolom, volgorde en groepsrechten", async () => {
    const spaceId = (await getSidebar(liv)).privateSpace!.space.id;
    const { id } = await createDatabase(liv, { spaceId }, { title: "Uitvoering", template: "bord" });
    const { schema: source } = await getDatabaseInfo(liv, id);
    await saveSchema(liv, id, { ...source, properties: [...source.properties,
      { id: "a", name: "Vorig", type: "relation", relation: { databaseId: boardId } },
      { id: "b", name: "Volgend", type: "relation", relation: { databaseId: boardId } },
    ] });
    const other = await createRow(sven, boardId, { title: "Extra campagne" });
    const row = await createRow(liv, id, { props: {
      a: [other.id, secretItem, openItem], b: [openItem, other.id, secretItem],
    } });
    expect(row.props.a).toEqual([other.id, openItem]);
    expect(row.props.b).toEqual([openItem, other.id]);
  });

  it("de itempagina toont geen verborgen kolommen en markeert alleen-lezen kolommen", async () => {
    const ctx = (await getRowContext(liv, openItem))!;
    expect(ctx.schema.properties.map((p) => p.id)).not.toContain(ids.status);
    expect(ctx.readOnly).toContain(ids.eigenaar);
  });

  it("een los gedeeld item geeft geen rechten op het bord of zijn afgeschermde kolommen", async () => {
    const space = (await getSidebar(sven)).privateSpace!.space;
    const board = await createDatabase(sven, { spaceId: space.id }, { title: "Eigen bord", template: "bord" });
    const status = (await getDatabase(sven, board.id)).schema.properties.find(p => p.type === "status")!;
    const row = await createRow(sven, board.id, { title: "Los gedeeld" });
    await sharePage(sven, row.id, liv.id, "edit");
    await setBoardRule(sven, board.id, { targetType: "column", targetId: status.id, viewers: [sven.id], editors: null });
    const access = await getPageAccess(liv, row.id);
    expect(access.level).toBe("edit");
    expect(access.itemBoard?.level).toBe("none");
    const ctx = (await getRowContext(liv, row.id))!;
    expect(ctx.canCreateOptions).toBe(false);
    expect(ctx.props).not.toHaveProperty(status.id);
    await expect(updateRow(liv, row.id, { title: "Anders" })).rejects.toThrow(AccessError);
    await sharePage(sven, board.id, liv.id, "edit");
    await updateRow(liv, row.id, { title: "Wel bewerkbaar" });
    await expect(updateRow(liv, row.id, { props: { [status.id]: null } })).rejects.toThrow(AccessError);
  });

  it("Liv mag de titel aanpassen, maar geen alleen-lezen of verborgen kolom, en geen item naar de afgeschermde groep", async () => {
    await updateRow(liv, openItem, { title: "Kerstcampagne 2026" });
    await expect(updateRow(liv, openItem, { props: { [ids.eigenaar]: [] } })).rejects.toThrow(/Eigenaar/);
    await expect(updateRow(liv, openItem, { props: { [ids.status]: null } })).rejects.toThrow(/niet aanpassen/);
    await expect(createRow(liv, boardId, { title: "x", props: { [ids.status]: null } })).rejects.toBeInstanceOf(AccessError);
    // Naar een groep die je niet ziet, kun je niets verplaatsen.
    await expect(updateRow(liv, openItem, { props: { [ids.groep]: ids.later } })).rejects.toThrow(/die groep/);
    const data = await getDatabase(sven, boardId);
    expect(data.rows.find((r) => r.id === openItem)!.props[ids.groep]).toBe(ids.dezeWeek);
  });

  it("alleen-lezen groep: items zijn te lezen maar niet aan te passen of te verwijderen", async () => {
    // Maak de groep Deze week alleen-lezen voor Liv.
    await setBoardRule(sven, boardId, { targetType: "group", targetId: ids.dezeWeek, viewers: null, editors: [nikki.id] });
    const a = await getPageAccess(liv, openItem);
    expect(a.level).toBe("comment");
    await expect(updateRow(liv, openItem, { title: "nee" })).rejects.toBeInstanceOf(AccessError);
    await expect(deleteRow(liv, openItem)).rejects.toBeInstanceOf(AccessError);
    expect((await getDatabase(liv, boardId)).board?.readOnlyGroups).toEqual([ids.dezeWeek]);
    await setBoardRule(sven, boardId, { targetType: "group", targetId: ids.dezeWeek, viewers: null, editors: null });
    expect((await getBoardRules(sven, boardId)).rules.map((r) => r.targetId)).not.toContain(ids.dezeWeek);
  });

  it("bij opslaan van kolommen door Liv blijven verborgen kolommen en groepen bestaan", async () => {
    const mine = await getDatabase(liv, boardId);
    const edited = { ...mine.schema, properties: [...mine.schema.properties, { id: "ptekst", name: "Notitie", type: "text" as const }] };
    await saveSchema(liv, boardId, edited, mine.schema);
    const full = (await getDatabase(sven, boardId)).schema;
    expect(full.properties.map((p) => p.id)).toEqual(expect.arrayContaining([ids.status, ids.eigenaar, "ptekst"]));
    expect(full.properties.find((p) => p.id === ids.groep)!.options!.map((o) => o.id)).toContain(ids.later);
    expect(full.board).toEqual(schema.board);
  });

  it("alleen wie volledige toegang heeft, beheert de regels", async () => {
    await expect(setBoardRule(liv, boardId, { targetType: "column", targetId: ids.status, viewers: null, editors: null })).rejects.toBeInstanceOf(AccessError);
    await expect(getBoardRules(liv, boardId)).rejects.toBeInstanceOf(AccessError);
    await expect(setBoardRule(sven, boardId, { targetType: "column", targetId: ids.groep, viewers: [], editors: null })).rejects.toThrow(/Groep/);
    const { people } = await getBoardRules(sven, boardId);
    expect(people.map((p) => p.name).sort()).toEqual(["Liv", "Nikki", "Sven"]);
  });

  it("een bord met regels dupliceert alleen wie volledige toegang heeft; verwijderde verborgen items blijven verborgen", async () => {
    await expect(duplicatePage(liv, boardId)).rejects.toThrow(/afgeschermde/);
    await deleteRow(sven, secretItem);
    expect((await deletedRows(liv, boardId)).map((r) => r.id)).not.toContain(secretItem);
    expect((await deletedRows(sven, boardId)).map((r) => r.id)).toContain(secretItem);
  });
});

describe("borden via de API", () => {
  it("toont alleen vergelijkbare hoofditems in zichtbare groepen, met de groepsnaam", async () => {
    const { runTool } = await import("@/lib/api/tools");
    const { id } = await runTool(sven, "create_database", { template: "bord", title: "Dubbelen" }) as { id: string };
    const [group] = (await getDatabaseInfo(sven, id)).schema.properties;
    const [a, b] = group.options!;
    const task = { title: "Pool StarterKit" };
    const keep = await createRow(sven, id, { ...task, props: { [group.id]: a.id } });
    await createRow(sven, id, { ...task, props: { [group.id]: b.id } });
    const trashed = await createRow(sven, id, task);
    await deleteRow(sven, trashed.id);
    const { addSubitem } = await import("@/lib/databases");
    await addSubitem(sven, keep.id, task);
    await sharePage(sven, id, liv.id, "edit");
    await setBoardRule(sven, id, { targetType: "group", targetId: b.id, viewers: [nikki.id], editors: null });
    const result = await runTool(liv, "add_row", { databaseId: id, title: "Pool Starter Kit" }) as { similar: unknown[] };
    expect(result.similar).toEqual([{ id: keep.id, title: task.title, group: a.name }]);
  });

  it("schermt een kolom af op naam en collega's op e-mail", async () => {
    const { runTool } = await import("@/lib/api/tools");
    const { id } = (await runTool(sven, "create_database", { template: "bord", title: "API-bord" })) as { id: string };
    await sharePage(sven, id, liv.id, "edit");
    const rule = (await runTool(sven, "set_board_permission", { boardId: id, targetType: "column", target: "status", viewers: [sven.email] })) as BoardRule;
    expect(rule.viewers).toEqual([sven.id]);
    const set = (viewers: string[] | null, editors: string[]) =>
      runTool(sven, "set_board_permission", { boardId: id, targetType: "column", target: "status", viewers, editors });
    expect(await set(null, [liv.email])).toMatchObject({ viewers: null, editors: [liv.id] });
    expect(await set([], [liv.id])).toMatchObject({ viewers: [], editors: [] });
    expect(await set([sven.email.toUpperCase(), nikki.id, sven.id], [nikki.email, sven.id, liv.id]))
      .toMatchObject({ viewers: [sven.id, nikki.id], editors: [nikki.id, sven.id] });
    await expect(set([sven.id], ["geen-collega@test.local"])).rejects.toThrow(/niet gevonden/);
    const asLiv = (await runTool(liv, "get_database", { databaseId: id })) as { properties: { name: string }[]; board: { yourRights: { manage: boolean } } };
    expect(asLiv.properties.map((p) => p.name)).toEqual(["Groep", "Eigenaar", "Deadline"]);
    expect(asLiv.board.yourRights.manage).toBe(false);
    await expect(runTool(liv, "get_board_permissions", { boardId: id })).rejects.toThrow(/volledige toegang/);
  });
});

it("bewaart de groepsvolgorde voor het team en weigert een verplaatsing zonder rechten", async () => {
  const { runTool } = await import("@/lib/api/tools");
  const spaceId = (await getSidebar(sven)).privateSpace!.space.id;
  const { id } = await createDatabase(sven, { spaceId }, { title: "Volgorde", template: "bord" });
  const groups = async () => (await getDatabase(liv, id)).schema.properties[0]!.options!.map(g => g.id);
  await sharePage(sven, id, liv.id, "read");
  const [a, b] = await groups();
  const move = { databaseId: id, groupId: b, targetId: a };
  await expect(runTool(liv, "move_board_group", move)).rejects.toThrow();
  await runTool(sven, "move_board_group", move);
  expect(await groups()).toEqual([b, a]);
  await sharePage(sven, id, liv.id, "edit");
  await setBoardRule(sven, id, { targetType: "group", targetId: a!, viewers: null, editors: [nikki.id] });
  await expect(runTool(liv, "move_board_group", { ...move, groupId: a, targetId: b })).rejects.toThrow();
  expect(await groups()).toEqual([b, a]);
  expect((await getDatabase(sven, id)).board?.lockedGroups).toContain(a);
  await runTool(sven, "move_board_group", { ...move, groupId: a, targetId: b });
  expect(await groups()).toEqual([a, b]);
  expect((await getDatabase(sven, id)).board?.rules).toHaveLength(1);
});

it("toont directe opvolgers met eigenaren en andere blokkades, met actuele rechten", async () => {
  const { runTool } = await import("@/lib/api/tools");
  const { setDayPlan } = await import("@/lib/day-plan");
  const spaceId = (await getSidebar(sven)).privateSpace!.space.id;
  const { id } = await createDatabase(sven, { spaceId }, { title: "Fotografie", template: "bord" });
  const { schema } = await getDatabase(sven, id);
  const [g, person, status] = schema.properties;
  await saveSchema(sven, id, { ...schema, properties: [...schema.properties,
    { id: "dep", name: "Wacht op", type: "relation", relation: { databaseId: id }, dependsOn: true }] });
  await sharePage(sven, id, liv.id, "read");
  const make = async (title: string, deps: string[], hidden = false) => (await createRow(sven, id, { title, props:
    { [person.id]: [title === "Foto" ? liv.id : nikki.id], [g.id]: g.options![hidden ? 1 : 0]!.id, dep: deps } })).id;
  const photo = await make("Foto", []);
  const copy = await make("Tekst", []);
  const ad = await make("Advertentie", [photo, copy]);
  const post = await make("Post", [photo]);
  const hidden = await make("Geheim", [photo], true);
  await make("Afhankelijk van verborgen werk", [photo, hidden]);
  await make("Niet afhankelijk van mijn werk", [copy]);
  await setBoardRule(sven, id, { targetType: "group", targetId: g.options![1]!.id, viewers: [nikki.id], editors: null });
  const waiting = async () => (await myTasks(liv, { withImpact: true })).find(t => t.id === photo)?.waitingItems;
  expect(await waiting()).toEqual(expect.arrayContaining([
    { rowId: ad, title: "Advertentie", owners: ["Nikki"], otherBlockers: true },
    { rowId: post, title: "Post", owners: ["Nikki"], otherBlockers: false },
  ]));
  expect(await waiting()).toHaveLength(2);
  const done = status.options!.find(o => o.group === "done")!.id;
  for (const rowId of [copy, post]) await updateRow(sven, rowId, { props: { [status.id]: done } });
  await setDayPlan(liv, [photo]);
  expect(await runTool(liv, "get_day_plan", {})).toMatchObject({ items: [{ id: photo, waitingItems: [{ rowId: ad, otherBlockers: false }] }] });
  await setBoardRule(sven, id, { targetType: "column", targetId: "dep", viewers: [nikki.id], editors: null });
  expect(await waiting()).toBeUndefined();
});

it("scheidt privékolommen van gedeelde gegevens, andere gebruikers en verborgen groepen", async () => {
  const { runTool } = await import("@/lib/api/tools");
  const spaceId = (await getSidebar(sven)).privateSpace!.space.id;
  const { id: boardId } = await createDatabase(sven, { spaceId }, { title: "Eigen stappen", template: "bord" });
  await sharePage(sven, boardId, liv.id, "read");
  const { schema } = await getDatabase(sven, boardId);
  const group = schema.properties[0]!;
  const targetId = group.options![1]!.id;
  const { id: rowId } = await createRow(sven, boardId, { title: "Opname", props: { [group.id]: targetId } });
  const col = await runTool(liv, "save_private_column", { boardId, name: "Mijn stappen" }) as { id: string };
  const cell = { boardId, rowId, columnId: col.id, value: "Eerst proeflezen" };
  await runTool(liv, "set_private_cell", cell);
  const screen = await getDatabaseForView(liv, boardId);
  expect(screen.table?.columns).toEqual([{ ...col, values: { [rowId]: cell.value } }]);
  expect(JSON.stringify(screen.data)).not.toContain(cell.value);
  expect((await getDatabaseForView(sven, boardId)).table).toEqual({ columns: [], placements: [] });
  await expect(getDatabaseForView(nikki, boardId)).rejects.toThrow();
  expect(await runTool(liv, "list_private_columns", { boardId })).toMatchObject([{ ...col, values: { [rowId]: cell.value } }]);
  expect(await runTool(sven, "list_private_columns", { boardId })).toEqual([]);
  await expect(runTool(sven, "set_private_cell", cell)).rejects.toThrow();
  await expect(runTool(sven, "delete_private_column", cell)).rejects.toThrow();
  for (const user of [liv, sven]) {
    expect(JSON.stringify(await getDatabase(user, boardId))).not.toMatch(/Eerst proeflezen|Mijn stappen/);
  }
  await setBoardRule(sven, boardId, { targetType: "group", targetId, viewers: [nikki.id], editors: null });
  expect(await runTool(liv, "list_private_columns", { boardId })).toEqual([{ ...col, values: {} }]);
  expect((await getDatabaseForView(liv, boardId)).table?.columns).toEqual([{ ...col, values: {} }]);
  await expect(runTool(liv, "set_private_cell", cell)).rejects.toThrow();
  await runTool(liv, "delete_private_column", { boardId, columnId: col.id });
  expect(await runTool(liv, "list_private_columns", { boardId })).toEqual([]);
});

it("privékolommen: ongedaan maken laat staan wat je intussen elders wijzigde, en een verwijderde kolom komt terug", async () => {
  const { savePrivateColumn, setPrivateCell, deletePrivateColumn, restorePrivateColumn, listPrivateColumns } = await import("@/lib/personal-columns");
  const spaceId = (await getSidebar(sven)).privateSpace!.space.id;
  const { id: boardId } = await createDatabase(sven, { spaceId }, { title: "Eigen kolommen", template: "bord" });
  const { id: rowId } = await createRow(sven, boardId, { title: "Opname" });
  const eerste = await savePrivateColumn(sven, { boardId, name: "Stap" });
  await savePrivateColumn(sven, { boardId, name: "Later" });
  const cel = { boardId, rowId, columnId: eerste.id };
  await setPrivateCell(sven, { ...cel, value: "bellen" });
  expect(await setPrivateCell(sven, { ...cel, value: "", expected: "iets anders" })).toMatchObject({ changed: false, value: "bellen" });
  expect(await setPrivateCell(sven, { ...cel, value: "mailen", expected: "bellen" })).toMatchObject({ changed: true });

  const weg = await deletePrivateColumn(sven, boardId, eerste.id);
  expect((await listPrivateColumns(sven, boardId)).map((c) => c.name)).toEqual(["Later"]);
  await expect(restorePrivateColumn(nikki, boardId, weg)).rejects.toThrow();
  await restorePrivateColumn(sven, boardId, weg);
  const terug = await listPrivateColumns(sven, boardId);
  expect(terug.map((c) => c.name)).toEqual(["Stap", "Later"]);
  expect(terug[0]).toEqual({ id: eerste.id, name: "Stap", values: { [rowId]: "mailen" } });
  // Een rij van een ander bord komt er zo niet in.
  const { id: ander } = await createDatabase(sven, { spaceId }, { title: "Ander", template: "bord" });
  const vreemd = await createRow(sven, ander, { title: "Vreemd" });
  const nogEens = await deletePrivateColumn(sven, boardId, eerste.id);
  await restorePrivateColumn(sven, boardId, { ...nogEens, values: { [vreemd.id]: "x" } });
  expect((await listPrivateColumns(sven, boardId))[0]!.values).toEqual({});
});

it("toont één bronitem op twee borden met onafhankelijke volgorde en zonder extra leesrechten", async () => {
  const { runTool } = await import("@/lib/api/tools");
  const spaceId = (await getSidebar(sven)).privateSpace!.space.id;
  const make = async (title: string) => (await createDatabase(sven, { spaceId }, { title, template: "bord" })).id;
  const source = await make("Bron");
  const boardId = await make("Tweede bord");
  const { schema } = await getDatabase(sven, boardId);
  const [a, b] = schema.properties[0]!.options!;
  const { id: rowId } = await createRow(sven, source, { title: "Video" });
  await sharePage(sven, boardId, liv.id, "edit");
  const place = { boardId, rowId, groupId: a.id, position: 0 };
  await expect(runTool(liv, "place_board_item", place)).rejects.toThrow();
  await runTool(sven, "place_board_item", place);
  const list = () => runTool(liv, "list_placed_items", { boardId });
  expect(await list()).toEqual([]);
  await sharePage(sven, source, liv.id, "read");
  expect(await list()).toMatchObject([{ title: "Video", ...place }]);
  // Het bord krijgt wat het nodig heeft om het item als gewone rij te tekenen (besluit 27); de API blijft gelijk.
  const shown = (await getDatabaseForView(liv, boardId)).table?.placements;
  const api = (await list()) as Record<string, unknown>[];
  expect(shown).toMatchObject(api);
  expect(Object.keys(api[0]!).sort()).toEqual(["boardId", "due", "editable", "groupId", "position", "rowId", "sourceId", "sourceTitle", "status", "title"]);
  await runTool(liv, "place_board_item", { ...place, groupId: b.id, position: 3 });
  const sourceSchema = (await getDatabase(sven, source)).schema;
  const date = sourceSchema.properties.find(p => p.type === "date")!;
  const status = sourceSchema.properties.find(p => p.type === "status")!;
  const owner = sourceSchema.properties.find(p => p.type === "person")!;
  const doing = status.options!.find(o => o.group === "doing")!;
  await updateRow(sven, rowId, { title: "Video FR", props: { [date.id]: { start: "2030-01-03" }, [status.id]: doing.id, [owner.id]: [sven.id] } });
  expect(await list()).toMatchObject([{ rowId, groupId: b.id, position: 3, title: "Video FR", due: "2030-01-03", status: doing.name }]);
  expect((await getDatabaseForView(liv, boardId)).table?.placements).toMatchObject([
    { rowId, statusColor: doing.color, statusGroup: "doing", dueValue: { start: "2030-01-03" }, owners: [sven.id] },
  ]);
  await setBoardRule(sven, source, { targetType: "column", targetId: date.id, viewers: [nikki.id], editors: null });
  expect(await list()).toMatchObject([{ due: null }]);
  await setBoardRule(sven, boardId, { targetType: "group", targetId: b.id, viewers: [nikki.id], editors: null });
  expect(await list()).toEqual([]);
  expect((await getDatabaseForView(liv, boardId)).table?.placements).toEqual([]);
  await expect(runTool(liv, "place_board_item", place)).rejects.toThrow();
  await runTool(sven, "remove_placed_item", { rowId, boardId });
  expect((await getDatabase(sven, source)).rows[0]!.title).toBe("Video FR");
});

it("vergelijkt Excel zonder dubbele of ontbrekende regels te overschrijven en weigert een oud voorbeeld", async () => {
  const { runTool } = await import("@/lib/api/tools");
  const { compareExcel, applyExcel } = await import("@/lib/excel-compare");
  const { writeXlsx } = await import("@/lib/xlsx");
  const spaceId = (await getSidebar(sven)).privateSpace!.space.id;
  const { id: boardId } = await createDatabase(sven, { spaceId }, { title: "Leverdata", template: "bord" });
  const { schema } = await getDatabase(sven, boardId);
  const groupId = schema.properties[0].options![0].id;
  const date = schema.properties.find(p => p.type === "date")!.id;
  const { id } = await createRow(sven, boardId, { title: "A" });
  for (const title of ["B", "D", "d"]) await createRow(sven, boardId, { title });
  const rows = [["Code", "Datum"], ["a", "1-12-2030"], ["C", 45658], ["D"], ["X"], [" x "], ["Y", "31-2-2025"]];
  const base64 = writeXlsx([{ name: "Blad", rows }]).toString("base64");
  expect(await runTool(sven, "read_excel_rows", { base64 })).toEqual([{ name: "Blad", rows }]);
  const spec = { boardId, groupId, key: "title", rows, mapping: [{ column: 0, field: "title" }, { column: 1, field: date }] };
  await expect(compareExcel(liv, spec)).rejects.toThrow();
  const diff = await compareExcel(sven, spec);
  expect(diff.map(d => d.kind)).toEqual(["changed", "new", "skip", "skip", "skip", "skip"]);
  const selection = { ...spec, choices: [diff[0].id!] };
  await updateRow(sven, id, { props: { [date]: { start: "2030-12-02" } } });
  await expect(applyExcel(sven, selection)).rejects.toThrow();
  const changes = await compareExcel(sven, spec);
  expect(await runTool(sven, "apply_board_excel", { ...spec, choices: changes.flatMap(d => d.id ? [d.id] : []) }))
    .toMatchObject({ applied: 2, failed: [] });
  const result = await getDatabase(sven, boardId);
  expect(result.rows.map(r => r.title).sort()).toEqual(["A", "B", "C", "D", "d"]);
  expect(result.rows.find(r => r.id === id)!.props[date]).toMatchObject({ start: "2030-12-01" });
  expect(result.rows.find(r => r.title === "C")!.props[date]).toMatchObject({ start: "2025-01-01" });
  expect((await compareExcel(sven, spec)).every(d => d.kind === "skip")).toBe(true);
});

it("selecteert voor foto's en Excel alleen actieve hoofditems uit het bedoelde bord", async () => {
  const { getActiveBoardItems, addSubitem } = await import("@/lib/databases");
  const spaceId = (await getSidebar(sven)).privateSpace!.space.id;
  const { id } = await createDatabase(sven, { spaceId }, { title: "Hoofditems", template: "bord" });
  const other = await createDatabase(sven, { spaceId }, { title: "Ander bord", template: "bord" });
  const { schema } = await getDatabaseInfo(sven, id);
  const group = schema.properties[0];
  const later = group.options![1];
  const one = await createRow(sven, id, { title: "Eerste" });
  const two = await createRow(sven, id, { title: "Tweede" });
  const old = await createRow(sven, id, { title: "Archief", props: { [group.id]: later.id } });
  const foreign = await createRow(sven, other.id, { title: "Elders" });
  later.archive = true;
  await saveSchema(sven, id, schema);
  const child = await addSubitem(sven, one.id, { title: "Subitem" });
  const selected = async (ids?: string[]) => (await getActiveBoardItems(sven, id, ids)).rows.map(r => r.id).sort();
  expect(await selected([])).toEqual([]);
  expect(await selected([foreign.id, one.id, one.id, old.id, child.id])).toEqual([one.id]);
  expect(await selected()).toEqual([one.id, two.id].sort());
});

it("bundelt fotoaanvragen zonder gegevens te vermengen en deelt de foto per aanvraag", async () => {
  const { runTool } = await import("@/lib/api/tools");
  const { listShots } = await import("@/lib/photo-shots");
  const { listComments } = await import("@/lib/comments");
  const { uploadMeta } = await import("@/lib/files");
  const spaceId = (await getSidebar(sven)).privateSpace!.space.id;
  const { id: boardId } = await createDatabase(sven, { spaceId }, { title: "Fotolijst", template: "bord" });
  const { schema } = await getDatabase(sven, boardId);
  const group = schema.properties[0];
  const a = group.options![0].id, b = group.options![1].id;
  const rowIds = await Promise.all(["Dealer", "Webshop", "Social"].map(async (title, i) =>
    (await createRow(sven, boardId, { title, props: { [group.id]: i ? a : b } })).id));
  const spec = { boardId, title: "Trampoline 305", rowIds };
  const { id: shotId } = await runTool(sven, "create_photo_shot", spec) as { id: string };
  await sharePage(sven, boardId, liv.id, "edit");
  await setBoardRule(sven, boardId, { targetType: "group", targetId: b, viewers: [nikki.id], editors: null });
  expect(await listShots(liv, boardId)).toEqual([]);
  await expect(runTool(liv, "create_photo_shot", spec)).rejects.toThrow();
  const link = { boardId, shotId, imageBase64: Buffer.from([137,80,78,71,13,10,26,10]).toString("base64") };
  await expect(runTool(liv, "link_photo_shot", link)).rejects.toThrow();
  expect(await runTool(sven, "link_photo_shot", link)).toEqual({ linked: 3, failedUpdates: [] });
  await expect(runTool(sven, "link_photo_shot", link)).rejects.toThrow();
  const files = await Promise.all(rowIds.map(async id => {
    const { threads } = await listComments(sven, id);
    expect(threads).toHaveLength(1);
    const file = (await uploadMeta(sven, threads[0].attachments[0].split("/")[0])).row;
    expect(file.pageId).toBe(id);
    return file;
  }));
  expect(new Set(files.map(f => f.storageKey)).size).toBe(1);
  await expect(uploadMeta(liv, files[0].id)).rejects.toThrow();
  expect((await uploadMeta(liv, files[1].id)).row.name).toBe("bronfoto.png");
  const [shot] = await listShots(sven, boardId);
  expect(shot.linked).toBe(true);
  expect(shot.requests.map(r => r.title).sort()).toEqual(["Dealer", "Social", "Webshop"]);
});
