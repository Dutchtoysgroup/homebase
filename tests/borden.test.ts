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
let stef: CurrentUser, fay: CurrentUser, nikita: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  stef = cu(await upsertUserFromLogin({ entraOid: `b-stef-${stamp}`, email: `b-stef-${stamp}@test.local`, name: "Stef" }));
  fay = cu(await upsertUserFromLogin({ entraOid: `b-fay-${stamp}`, email: `b-fay-${stamp}@test.local`, name: "Fay" }));
  nikita = cu(await upsertUserFromLogin({ entraOid: `b-nikita-${stamp}`, email: `b-nikita-${stamp}@test.local`, name: "Nikita" }));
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
    const space = (await getSidebar(stef)).privateSpace!;
    boardId = (await createDatabase(stef, { spaceId: space.space.id }, { title: "Campagnes", template: "bord" })).id;
    schema = (await getDatabase(stef, boardId)).schema;
    const [groep, eigenaar, status] = schema.properties;
    ids = { groep: groep.id, eigenaar: eigenaar.id, status: status.id, dezeWeek: groep.options![0].id, later: groep.options![1].id };
    openItem = (await createRow(stef, boardId, { title: "Kerstcampagne", props: { [ids.eigenaar]: [fay.id] } })).id;
    secretItem = (await createRow(stef, boardId, { title: "Geheim budgetplan", props: { [ids.groep]: ids.later, [ids.eigenaar]: [fay.id] } })).id;
    await sharePage(stef, boardId, fay.id, "edit");
    await sharePage(stef, boardId, nikita.id, "edit");
    await setBoardRule(stef, boardId, { targetType: "group", targetId: ids.later, viewers: [nikita.id], editors: null });
    await setBoardRule(stef, boardId, { targetType: "column", targetId: ids.status, viewers: [nikita.id], editors: null });
    await setBoardRule(stef, boardId, { targetType: "column", targetId: ids.eigenaar, viewers: null, editors: [nikita.id] });
  });

  it("een nieuw item zonder groep komt in de eerste groep", async () => {
    const data = await getDatabase(stef, boardId);
    expect(data.rows.find((r) => r.id === openItem)!.props[ids.groep]).toBe(ids.dezeWeek);
    expect(data.board?.manage).toBe(true);
    expect(data.board?.rules).toHaveLength(3);
  });

  it("Fay ziet de afgeschermde groep en kolom niet, ook niet in de rijwaarden", async () => {
    const data = await getDatabase(fay, boardId);
    expect(data.rows.map((r) => r.title)).toEqual(["Kerstcampagne"]);
    expect(data.schema.properties.map((p) => p.id)).not.toContain(ids.status);
    expect(Object.keys(data.rows[0].props)).not.toContain(ids.status);
    expect(data.board).toEqual({ manage: false, readOnlyColumns: [ids.eigenaar], readOnlyGroups: [], lockedColumns: [ids.eigenaar], lockedGroups: [], buttons: [], automationCount: 0 });
    expect(data.board?.rules).toBeUndefined();
    const [source] = await getBlockDatabases(fay, [boardId]);
    expect(source?.schema).toEqual(data.schema);
    const info = await getDatabaseInfo(fay, boardId);
    expect(info).toEqual({ id: boardId, title: data.title, schema: data.schema, canEditSchema: data.canEditSchema });
    expect(source?.rows).toEqual(data.rows);
    const { getDatabaseForExport } = await import("@/lib/databases");
    const { cursor, commentCounts, ...expected } = data;
    expect(cursor).toBeTruthy();
    expect(commentCounts).toEqual({});
    expect(await getDatabaseForExport(fay, boardId)).toEqual(expected);
  });

  it("een bord onder een afgeschermd item biedt alleen eigenaren met bewerkrechten voor die groep", async () => {
    const { ownerCandidates } = await import("@/lib/board-owner");
    const nested = (await createDatabase(stef, { parentId: secretItem }, { title: "Test", template: "bord" })).id;
    const sub = await createRow(stef, nested, { title: "Op genest bord" });
    expect((await getPageAccess(nikita, sub.id)).itemBoard).toBeUndefined();
    expect((await getRowContext(nikita, sub.id))!.canCreateOptions).toBe(true);
    const idsOf = async () => (await ownerCandidates(stef, nested)).map((p) => p.id);
    expect(await idsOf()).toContain(nikita.id);
    expect(await idsOf()).not.toContain(fay.id);
    await setBoardRule(stef, boardId, { targetType: "group", targetId: ids.later, viewers: null, editors: [nikita.id] });
    try {
      expect(await idsOf()).not.toContain(fay.id);
      expect((await getRowContext(fay, sub.id))!.canCreateOptions).toBe(false);
    } finally {
      await setBoardRule(stef, boardId, { targetType: "group", targetId: ids.later, viewers: [nikita.id], editors: null });
    }
  });

  it("ook bij één bewerking gelden groeps- en kolomrechten en de grens van het bord", async () => {
    const open = await getPageAccess(fay, openItem);
    const secret = await getPageAccess(stef, secretItem);
    const selected = await getDatabaseSelection(fay, boardId, [open.page, secret.page, { ...open.page, parentId: secretItem }]);
    expect(selected.rows).toEqual((await getDatabase(fay, boardId)).rows);
    expect(selected.rows[0]!.props).not.toHaveProperty(ids.status);
  });

  it("Nikita ziet alles waarvoor ze gekozen is", async () => {
    const data = await getDatabase(nikita, boardId);
    expect(data.rows.map((r) => r.title).sort()).toEqual(["Geheim budgetplan", "Kerstcampagne"]);
    expect(data.schema.properties.map((p) => p.id)).toContain(ids.status);
  });

  it("een item in een afgeschermde groep kun je niet openen, zoeken of als taak zien", async () => {
    await expect(getPageAccess(fay, secretItem)).rejects.toBeInstanceOf(AccessError);
    const levels = await batchPageAccess(fay, [boardId, secretItem, openItem]);
    expect(levels.get(boardId)).toBe("edit");
    expect(levels.get(openItem)).toBe("edit");
    expect(levels.has(secretItem)).toBe(false);
    expect((await searchPages(fay, "budgetplan")).map((h) => h.id)).not.toContain(secretItem);
    expect((await searchPages(nikita, "budgetplan")).map((h) => h.id)).toContain(secretItem);
    const tasks = (await myTasks(fay)).map((t) => t.id);
    expect(tasks).toContain(openItem);
    expect(tasks).not.toContain(secretItem);
  });

  it("voorvertoningen tonen alleen gevulde notities in zichtbare groepen", async () => {
    await writeContent(stef, secretItem, { markdown: "Vertrouwelijk", mode: "replace" });
    expect(await notePreviews(fay, boardId)).toEqual({});
    expect(await notePreviews(nikita, boardId)).toEqual({ [secretItem]: "Vertrouwelijk" });
  });

  it("controleert twee relaties naar hetzelfde bord met behoud van kolom, volgorde en groepsrechten", async () => {
    const spaceId = (await getSidebar(fay)).privateSpace!.space.id;
    const { id } = await createDatabase(fay, { spaceId }, { title: "Uitvoering", template: "bord" });
    const { schema: source } = await getDatabaseInfo(fay, id);
    await saveSchema(fay, id, { ...source, properties: [...source.properties,
      { id: "a", name: "Vorig", type: "relation", relation: { databaseId: boardId } },
      { id: "b", name: "Volgend", type: "relation", relation: { databaseId: boardId } },
    ] });
    const other = await createRow(stef, boardId, { title: "Extra campagne" });
    const row = await createRow(fay, id, { props: {
      a: [other.id, secretItem, openItem], b: [openItem, other.id, secretItem],
    } });
    expect(row.props.a).toEqual([other.id, openItem]);
    expect(row.props.b).toEqual([openItem, other.id]);
  });

  it("de itempagina toont geen verborgen kolommen en markeert alleen-lezen kolommen", async () => {
    const ctx = (await getRowContext(fay, openItem))!;
    expect(ctx.schema.properties.map((p) => p.id)).not.toContain(ids.status);
    expect(ctx.readOnly).toContain(ids.eigenaar);
  });

  it("een los gedeeld item geeft geen rechten op het bord of zijn afgeschermde kolommen", async () => {
    const space = (await getSidebar(stef)).privateSpace!.space;
    const board = await createDatabase(stef, { spaceId: space.id }, { title: "Eigen bord", template: "bord" });
    const status = (await getDatabase(stef, board.id)).schema.properties.find(p => p.type === "status")!;
    const row = await createRow(stef, board.id, { title: "Los gedeeld" });
    await sharePage(stef, row.id, fay.id, "edit");
    await setBoardRule(stef, board.id, { targetType: "column", targetId: status.id, viewers: [stef.id], editors: null });
    const access = await getPageAccess(fay, row.id);
    expect(access.level).toBe("edit");
    expect(access.itemBoard?.level).toBe("none");
    const ctx = (await getRowContext(fay, row.id))!;
    expect(ctx.canCreateOptions).toBe(false);
    expect(ctx.props).not.toHaveProperty(status.id);
    await expect(updateRow(fay, row.id, { title: "Anders" })).rejects.toThrow(AccessError);
    await sharePage(stef, board.id, fay.id, "edit");
    await updateRow(fay, row.id, { title: "Wel bewerkbaar" });
    await expect(updateRow(fay, row.id, { props: { [status.id]: null } })).rejects.toThrow(AccessError);
  });

  it("Fay mag de titel aanpassen, maar geen alleen-lezen of verborgen kolom, en geen item naar de afgeschermde groep", async () => {
    await updateRow(fay, openItem, { title: "Kerstcampagne 2026" });
    await expect(updateRow(fay, openItem, { props: { [ids.eigenaar]: [] } })).rejects.toThrow(/Eigenaar/);
    await expect(updateRow(fay, openItem, { props: { [ids.status]: null } })).rejects.toThrow(/niet aanpassen/);
    await expect(createRow(fay, boardId, { title: "x", props: { [ids.status]: null } })).rejects.toBeInstanceOf(AccessError);
    // Naar een groep die je niet ziet, kun je niets verplaatsen.
    await expect(updateRow(fay, openItem, { props: { [ids.groep]: ids.later } })).rejects.toThrow(/die groep/);
    const data = await getDatabase(stef, boardId);
    expect(data.rows.find((r) => r.id === openItem)!.props[ids.groep]).toBe(ids.dezeWeek);
  });

  it("alleen-lezen groep: items zijn te lezen maar niet aan te passen of te verwijderen", async () => {
    // Maak de groep Deze week alleen-lezen voor Fay.
    await setBoardRule(stef, boardId, { targetType: "group", targetId: ids.dezeWeek, viewers: null, editors: [nikita.id] });
    const a = await getPageAccess(fay, openItem);
    expect(a.level).toBe("comment");
    await expect(updateRow(fay, openItem, { title: "nee" })).rejects.toBeInstanceOf(AccessError);
    await expect(deleteRow(fay, openItem)).rejects.toBeInstanceOf(AccessError);
    expect((await getDatabase(fay, boardId)).board?.readOnlyGroups).toEqual([ids.dezeWeek]);
    await setBoardRule(stef, boardId, { targetType: "group", targetId: ids.dezeWeek, viewers: null, editors: null });
    expect((await getBoardRules(stef, boardId)).rules.map((r) => r.targetId)).not.toContain(ids.dezeWeek);
  });

  it("bij opslaan van kolommen door Fay blijven verborgen kolommen en groepen bestaan", async () => {
    const mine = await getDatabase(fay, boardId);
    const edited = { ...mine.schema, properties: [...mine.schema.properties, { id: "ptekst", name: "Notitie", type: "text" as const }] };
    await saveSchema(fay, boardId, edited, mine.schema);
    const full = (await getDatabase(stef, boardId)).schema;
    expect(full.properties.map((p) => p.id)).toEqual(expect.arrayContaining([ids.status, ids.eigenaar, "ptekst"]));
    expect(full.properties.find((p) => p.id === ids.groep)!.options!.map((o) => o.id)).toContain(ids.later);
    expect(full.board).toEqual(schema.board);
  });

  it("alleen wie volledige toegang heeft, beheert de regels", async () => {
    await expect(setBoardRule(fay, boardId, { targetType: "column", targetId: ids.status, viewers: null, editors: null })).rejects.toBeInstanceOf(AccessError);
    await expect(getBoardRules(fay, boardId)).rejects.toBeInstanceOf(AccessError);
    await expect(setBoardRule(stef, boardId, { targetType: "column", targetId: ids.groep, viewers: [], editors: null })).rejects.toThrow(/Groep/);
    const { people } = await getBoardRules(stef, boardId);
    expect(people.map((p) => p.name).sort()).toEqual(["Fay", "Nikita", "Stef"]);
  });

  it("een bord met regels dupliceert alleen wie volledige toegang heeft; verwijderde verborgen items blijven verborgen", async () => {
    await expect(duplicatePage(fay, boardId)).rejects.toThrow(/afgeschermde/);
    await deleteRow(stef, secretItem);
    expect((await deletedRows(fay, boardId)).map((r) => r.id)).not.toContain(secretItem);
    expect((await deletedRows(stef, boardId)).map((r) => r.id)).toContain(secretItem);
  });
});

describe("borden via de API", () => {
  it("toont alleen vergelijkbare hoofditems in zichtbare groepen, met de groepsnaam", async () => {
    const { runTool } = await import("@/lib/api/tools");
    const { id } = await runTool(stef, "create_database", { template: "bord", title: "Dubbelen" }) as { id: string };
    const [group] = (await getDatabaseInfo(stef, id)).schema.properties;
    const [a, b] = group.options!;
    const task = { title: "Pool StarterKit" };
    const keep = await createRow(stef, id, { ...task, props: { [group.id]: a.id } });
    await createRow(stef, id, { ...task, props: { [group.id]: b.id } });
    const trashed = await createRow(stef, id, task);
    await deleteRow(stef, trashed.id);
    const { addSubitem } = await import("@/lib/databases");
    await addSubitem(stef, keep.id, task);
    await sharePage(stef, id, fay.id, "edit");
    await setBoardRule(stef, id, { targetType: "group", targetId: b.id, viewers: [nikita.id], editors: null });
    const result = await runTool(fay, "add_row", { databaseId: id, title: "Pool Starter Kit" }) as { similar: unknown[] };
    expect(result.similar).toEqual([{ id: keep.id, title: task.title, group: a.name }]);
  });

  it("schermt een kolom af op naam en collega's op e-mail", async () => {
    const { runTool } = await import("@/lib/api/tools");
    const { id } = (await runTool(stef, "create_database", { template: "bord", title: "API-bord" })) as { id: string };
    await sharePage(stef, id, fay.id, "edit");
    const rule = (await runTool(stef, "set_board_permission", { boardId: id, targetType: "column", target: "status", viewers: [stef.email] })) as BoardRule;
    expect(rule.viewers).toEqual([stef.id]);
    const set = (viewers: string[] | null, editors: string[]) =>
      runTool(stef, "set_board_permission", { boardId: id, targetType: "column", target: "status", viewers, editors });
    expect(await set(null, [fay.email])).toMatchObject({ viewers: null, editors: [fay.id] });
    expect(await set([], [fay.id])).toMatchObject({ viewers: [], editors: [] });
    expect(await set([stef.email.toUpperCase(), nikita.id, stef.id], [nikita.email, stef.id, fay.id]))
      .toMatchObject({ viewers: [stef.id, nikita.id], editors: [nikita.id, stef.id] });
    await expect(set([stef.id], ["geen-collega@test.local"])).rejects.toThrow(/niet gevonden/);
    const asFay = (await runTool(fay, "get_database", { databaseId: id })) as { properties: { name: string }[]; board: { yourRights: { manage: boolean } } };
    expect(asFay.properties.map((p) => p.name)).toEqual(["Groep", "Eigenaar", "Deadline"]);
    expect(asFay.board.yourRights.manage).toBe(false);
    await expect(runTool(fay, "get_board_permissions", { boardId: id })).rejects.toThrow(/volledige toegang/);
  });
});

it("bewaart de groepsvolgorde voor het team en weigert een verplaatsing zonder rechten", async () => {
  const { runTool } = await import("@/lib/api/tools");
  const spaceId = (await getSidebar(stef)).privateSpace!.space.id;
  const { id } = await createDatabase(stef, { spaceId }, { title: "Volgorde", template: "bord" });
  const groups = async () => (await getDatabase(fay, id)).schema.properties[0]!.options!.map(g => g.id);
  await sharePage(stef, id, fay.id, "read");
  const [a, b] = await groups();
  const move = { databaseId: id, groupId: b, targetId: a };
  await expect(runTool(fay, "move_board_group", move)).rejects.toThrow();
  await runTool(stef, "move_board_group", move);
  expect(await groups()).toEqual([b, a]);
  await sharePage(stef, id, fay.id, "edit");
  await setBoardRule(stef, id, { targetType: "group", targetId: a!, viewers: null, editors: [nikita.id] });
  await expect(runTool(fay, "move_board_group", { ...move, groupId: a, targetId: b })).rejects.toThrow();
  expect(await groups()).toEqual([b, a]);
  expect((await getDatabase(stef, id)).board?.lockedGroups).toContain(a);
  await runTool(stef, "move_board_group", { ...move, groupId: a, targetId: b });
  expect(await groups()).toEqual([a, b]);
  expect((await getDatabase(stef, id)).board?.rules).toHaveLength(1);
});

it("toont directe opvolgers met eigenaren en andere blokkades, met actuele rechten", async () => {
  const { runTool } = await import("@/lib/api/tools");
  const { setDayPlan } = await import("@/lib/day-plan");
  const spaceId = (await getSidebar(stef)).privateSpace!.space.id;
  const { id } = await createDatabase(stef, { spaceId }, { title: "Fotografie", template: "bord" });
  const { schema } = await getDatabase(stef, id);
  const [g, person, status] = schema.properties;
  await saveSchema(stef, id, { ...schema, properties: [...schema.properties,
    { id: "dep", name: "Wacht op", type: "relation", relation: { databaseId: id }, dependsOn: true }] });
  await sharePage(stef, id, fay.id, "read");
  const make = async (title: string, deps: string[], hidden = false) => (await createRow(stef, id, { title, props:
    { [person.id]: [title === "Foto" ? fay.id : nikita.id], [g.id]: g.options![hidden ? 1 : 0]!.id, dep: deps } })).id;
  const photo = await make("Foto", []);
  const copy = await make("Tekst", []);
  const ad = await make("Advertentie", [photo, copy]);
  const post = await make("Post", [photo]);
  const hidden = await make("Geheim", [photo], true);
  await make("Afhankelijk van verborgen werk", [photo, hidden]);
  await make("Niet afhankelijk van mijn werk", [copy]);
  await setBoardRule(stef, id, { targetType: "group", targetId: g.options![1]!.id, viewers: [nikita.id], editors: null });
  const waiting = async () => (await myTasks(fay, { withImpact: true })).find(t => t.id === photo)?.waitingItems;
  expect(await waiting()).toEqual(expect.arrayContaining([
    { rowId: ad, title: "Advertentie", owners: ["Nikita"], otherBlockers: true },
    { rowId: post, title: "Post", owners: ["Nikita"], otherBlockers: false },
  ]));
  expect(await waiting()).toHaveLength(2);
  const done = status.options!.find(o => o.group === "done")!.id;
  for (const rowId of [copy, post]) await updateRow(stef, rowId, { props: { [status.id]: done } });
  await setDayPlan(fay, [photo]);
  expect(await runTool(fay, "get_day_plan", {})).toMatchObject({ items: [{ id: photo, waitingItems: [{ rowId: ad, otherBlockers: false }] }] });
  await setBoardRule(stef, id, { targetType: "column", targetId: "dep", viewers: [nikita.id], editors: null });
  expect(await waiting()).toBeUndefined();
});

it("scheidt privékolommen van gedeelde gegevens, andere gebruikers en verborgen groepen", async () => {
  const { runTool } = await import("@/lib/api/tools");
  const spaceId = (await getSidebar(stef)).privateSpace!.space.id;
  const { id: boardId } = await createDatabase(stef, { spaceId }, { title: "Eigen stappen", template: "bord" });
  await sharePage(stef, boardId, fay.id, "read");
  const { schema } = await getDatabase(stef, boardId);
  const group = schema.properties[0]!;
  const targetId = group.options![1]!.id;
  const { id: rowId } = await createRow(stef, boardId, { title: "Opname", props: { [group.id]: targetId } });
  const col = await runTool(fay, "save_private_column", { boardId, name: "Mijn stappen" }) as { id: string };
  const cell = { boardId, rowId, columnId: col.id, value: "Eerst proeflezen" };
  await runTool(fay, "set_private_cell", cell);
  const screen = await getDatabaseForView(fay, boardId);
  expect(screen.table?.columns).toEqual([{ ...col, values: { [rowId]: cell.value } }]);
  expect(JSON.stringify(screen.data)).not.toContain(cell.value);
  expect((await getDatabaseForView(stef, boardId)).table).toEqual({ columns: [], placements: [] });
  await expect(getDatabaseForView(nikita, boardId)).rejects.toThrow();
  expect(await runTool(fay, "list_private_columns", { boardId })).toMatchObject([{ ...col, values: { [rowId]: cell.value } }]);
  expect(await runTool(stef, "list_private_columns", { boardId })).toEqual([]);
  await expect(runTool(stef, "set_private_cell", cell)).rejects.toThrow();
  await expect(runTool(stef, "delete_private_column", cell)).rejects.toThrow();
  for (const user of [fay, stef]) {
    expect(JSON.stringify(await getDatabase(user, boardId))).not.toMatch(/Eerst proeflezen|Mijn stappen/);
  }
  await setBoardRule(stef, boardId, { targetType: "group", targetId, viewers: [nikita.id], editors: null });
  expect(await runTool(fay, "list_private_columns", { boardId })).toEqual([{ ...col, values: {} }]);
  expect((await getDatabaseForView(fay, boardId)).table?.columns).toEqual([{ ...col, values: {} }]);
  await expect(runTool(fay, "set_private_cell", cell)).rejects.toThrow();
  await runTool(fay, "delete_private_column", { boardId, columnId: col.id });
  expect(await runTool(fay, "list_private_columns", { boardId })).toEqual([]);
});

it("privékolommen: ongedaan maken laat staan wat je intussen elders wijzigde, en een verwijderde kolom komt terug", async () => {
  const { savePrivateColumn, setPrivateCell, deletePrivateColumn, restorePrivateColumn, listPrivateColumns } = await import("@/lib/personal-columns");
  const spaceId = (await getSidebar(stef)).privateSpace!.space.id;
  const { id: boardId } = await createDatabase(stef, { spaceId }, { title: "Eigen kolommen", template: "bord" });
  const { id: rowId } = await createRow(stef, boardId, { title: "Opname" });
  const eerste = await savePrivateColumn(stef, { boardId, name: "Stap" });
  await savePrivateColumn(stef, { boardId, name: "Later" });
  const cel = { boardId, rowId, columnId: eerste.id };
  await setPrivateCell(stef, { ...cel, value: "bellen" });
  expect(await setPrivateCell(stef, { ...cel, value: "", expected: "iets anders" })).toMatchObject({ changed: false, value: "bellen" });
  expect(await setPrivateCell(stef, { ...cel, value: "mailen", expected: "bellen" })).toMatchObject({ changed: true });

  const weg = await deletePrivateColumn(stef, boardId, eerste.id);
  expect((await listPrivateColumns(stef, boardId)).map((c) => c.name)).toEqual(["Later"]);
  await expect(restorePrivateColumn(nikita, boardId, weg)).rejects.toThrow();
  await restorePrivateColumn(stef, boardId, weg);
  const terug = await listPrivateColumns(stef, boardId);
  expect(terug.map((c) => c.name)).toEqual(["Stap", "Later"]);
  expect(terug[0]).toEqual({ id: eerste.id, name: "Stap", values: { [rowId]: "mailen" } });
  // Een rij van een ander bord komt er zo niet in.
  const { id: ander } = await createDatabase(stef, { spaceId }, { title: "Ander", template: "bord" });
  const vreemd = await createRow(stef, ander, { title: "Vreemd" });
  const nogEens = await deletePrivateColumn(stef, boardId, eerste.id);
  await restorePrivateColumn(stef, boardId, { ...nogEens, values: { [vreemd.id]: "x" } });
  expect((await listPrivateColumns(stef, boardId))[0]!.values).toEqual({});
});

it("toont één bronitem op twee borden met onafhankelijke volgorde en zonder extra leesrechten", async () => {
  const { runTool } = await import("@/lib/api/tools");
  const spaceId = (await getSidebar(stef)).privateSpace!.space.id;
  const make = async (title: string) => (await createDatabase(stef, { spaceId }, { title, template: "bord" })).id;
  const source = await make("Bron");
  const boardId = await make("Tweede bord");
  const { schema } = await getDatabase(stef, boardId);
  const [a, b] = schema.properties[0]!.options!;
  const { id: rowId } = await createRow(stef, source, { title: "Video" });
  await sharePage(stef, boardId, fay.id, "edit");
  const place = { boardId, rowId, groupId: a.id, position: 0 };
  await expect(runTool(fay, "place_board_item", place)).rejects.toThrow();
  await runTool(stef, "place_board_item", place);
  const list = () => runTool(fay, "list_placed_items", { boardId });
  expect(await list()).toEqual([]);
  await sharePage(stef, source, fay.id, "read");
  expect(await list()).toMatchObject([{ title: "Video", ...place }]);
  // Het bord krijgt wat het nodig heeft om het item als gewone rij te tekenen (besluit 27); de API blijft gelijk.
  const shown = (await getDatabaseForView(fay, boardId)).table?.placements;
  const api = (await list()) as Record<string, unknown>[];
  expect(shown).toMatchObject(api);
  expect(Object.keys(api[0]!).sort()).toEqual(["boardId", "due", "editable", "groupId", "position", "rowId", "sourceId", "sourceTitle", "status", "title"]);
  await runTool(fay, "place_board_item", { ...place, groupId: b.id, position: 3 });
  const sourceSchema = (await getDatabase(stef, source)).schema;
  const date = sourceSchema.properties.find(p => p.type === "date")!;
  const status = sourceSchema.properties.find(p => p.type === "status")!;
  const owner = sourceSchema.properties.find(p => p.type === "person")!;
  const doing = status.options!.find(o => o.group === "doing")!;
  await updateRow(stef, rowId, { title: "Video FR", props: { [date.id]: { start: "2030-01-03" }, [status.id]: doing.id, [owner.id]: [stef.id] } });
  expect(await list()).toMatchObject([{ rowId, groupId: b.id, position: 3, title: "Video FR", due: "2030-01-03", status: doing.name }]);
  expect((await getDatabaseForView(fay, boardId)).table?.placements).toMatchObject([
    { rowId, statusColor: doing.color, statusGroup: "doing", dueValue: { start: "2030-01-03" }, owners: [stef.id] },
  ]);
  await setBoardRule(stef, source, { targetType: "column", targetId: date.id, viewers: [nikita.id], editors: null });
  expect(await list()).toMatchObject([{ due: null }]);
  await setBoardRule(stef, boardId, { targetType: "group", targetId: b.id, viewers: [nikita.id], editors: null });
  expect(await list()).toEqual([]);
  expect((await getDatabaseForView(fay, boardId)).table?.placements).toEqual([]);
  await expect(runTool(fay, "place_board_item", place)).rejects.toThrow();
  await runTool(stef, "remove_placed_item", { rowId, boardId });
  expect((await getDatabase(stef, source)).rows[0]!.title).toBe("Video FR");
});

it("vergelijkt Excel zonder dubbele of ontbrekende regels te overschrijven en weigert een oud voorbeeld", async () => {
  const { runTool } = await import("@/lib/api/tools");
  const { compareExcel, applyExcel } = await import("@/lib/excel-compare");
  const { writeXlsx } = await import("@/lib/xlsx");
  const spaceId = (await getSidebar(stef)).privateSpace!.space.id;
  const { id: boardId } = await createDatabase(stef, { spaceId }, { title: "Leverdata", template: "bord" });
  const { schema } = await getDatabase(stef, boardId);
  const groupId = schema.properties[0].options![0].id;
  const date = schema.properties.find(p => p.type === "date")!.id;
  const { id } = await createRow(stef, boardId, { title: "A" });
  for (const title of ["B", "D", "d"]) await createRow(stef, boardId, { title });
  const rows = [["Code", "Datum"], ["a", "1-12-2030"], ["C", 45658], ["D"], ["X"], [" x "], ["Y", "31-2-2025"]];
  const base64 = writeXlsx([{ name: "Blad", rows }]).toString("base64");
  expect(await runTool(stef, "read_excel_rows", { base64 })).toEqual([{ name: "Blad", rows }]);
  const spec = { boardId, groupId, key: "title", rows, mapping: [{ column: 0, field: "title" }, { column: 1, field: date }] };
  await expect(compareExcel(fay, spec)).rejects.toThrow();
  const diff = await compareExcel(stef, spec);
  expect(diff.map(d => d.kind)).toEqual(["changed", "new", "skip", "skip", "skip", "skip"]);
  const selection = { ...spec, choices: [diff[0].id!] };
  await updateRow(stef, id, { props: { [date]: { start: "2030-12-02" } } });
  await expect(applyExcel(stef, selection)).rejects.toThrow();
  const changes = await compareExcel(stef, spec);
  expect(await runTool(stef, "apply_board_excel", { ...spec, choices: changes.flatMap(d => d.id ? [d.id] : []) }))
    .toMatchObject({ applied: 2, failed: [] });
  const result = await getDatabase(stef, boardId);
  expect(result.rows.map(r => r.title).sort()).toEqual(["A", "B", "C", "D", "d"]);
  expect(result.rows.find(r => r.id === id)!.props[date]).toMatchObject({ start: "2030-12-01" });
  expect(result.rows.find(r => r.title === "C")!.props[date]).toMatchObject({ start: "2025-01-01" });
  expect((await compareExcel(stef, spec)).every(d => d.kind === "skip")).toBe(true);
});

it("selecteert voor foto's en Excel alleen actieve hoofditems uit het bedoelde bord", async () => {
  const { getActiveBoardItems, addSubitem } = await import("@/lib/databases");
  const spaceId = (await getSidebar(stef)).privateSpace!.space.id;
  const { id } = await createDatabase(stef, { spaceId }, { title: "Hoofditems", template: "bord" });
  const other = await createDatabase(stef, { spaceId }, { title: "Ander bord", template: "bord" });
  const { schema } = await getDatabaseInfo(stef, id);
  const group = schema.properties[0];
  const later = group.options![1];
  const one = await createRow(stef, id, { title: "Eerste" });
  const two = await createRow(stef, id, { title: "Tweede" });
  const old = await createRow(stef, id, { title: "Archief", props: { [group.id]: later.id } });
  const foreign = await createRow(stef, other.id, { title: "Elders" });
  later.archive = true;
  await saveSchema(stef, id, schema);
  const child = await addSubitem(stef, one.id, { title: "Subitem" });
  const selected = async (ids?: string[]) => (await getActiveBoardItems(stef, id, ids)).rows.map(r => r.id).sort();
  expect(await selected([])).toEqual([]);
  expect(await selected([foreign.id, one.id, one.id, old.id, child.id])).toEqual([one.id]);
  expect(await selected()).toEqual([one.id, two.id].sort());
});

it("bundelt fotoaanvragen zonder gegevens te vermengen en deelt de foto per aanvraag", async () => {
  const { runTool } = await import("@/lib/api/tools");
  const { listShots } = await import("@/lib/photo-shots");
  const { listComments } = await import("@/lib/comments");
  const { uploadMeta } = await import("@/lib/files");
  const spaceId = (await getSidebar(stef)).privateSpace!.space.id;
  const { id: boardId } = await createDatabase(stef, { spaceId }, { title: "Fotolijst", template: "bord" });
  const { schema } = await getDatabase(stef, boardId);
  const group = schema.properties[0];
  const a = group.options![0].id, b = group.options![1].id;
  const rowIds = await Promise.all(["Dealer", "Webshop", "Social"].map(async (title, i) =>
    (await createRow(stef, boardId, { title, props: { [group.id]: i ? a : b } })).id));
  const spec = { boardId, title: "Trampoline 305", rowIds };
  const { id: shotId } = await runTool(stef, "create_photo_shot", spec) as { id: string };
  await sharePage(stef, boardId, fay.id, "edit");
  await setBoardRule(stef, boardId, { targetType: "group", targetId: b, viewers: [nikita.id], editors: null });
  expect(await listShots(fay, boardId)).toEqual([]);
  await expect(runTool(fay, "create_photo_shot", spec)).rejects.toThrow();
  const link = { boardId, shotId, imageBase64: Buffer.from([137,80,78,71,13,10,26,10]).toString("base64") };
  await expect(runTool(fay, "link_photo_shot", link)).rejects.toThrow();
  expect(await runTool(stef, "link_photo_shot", link)).toEqual({ linked: 3, failedUpdates: [] });
  await expect(runTool(stef, "link_photo_shot", link)).rejects.toThrow();
  const files = await Promise.all(rowIds.map(async id => {
    const { threads } = await listComments(stef, id);
    expect(threads).toHaveLength(1);
    const file = (await uploadMeta(stef, threads[0].attachments[0].split("/")[0])).row;
    expect(file.pageId).toBe(id);
    return file;
  }));
  expect(new Set(files.map(f => f.storageKey)).size).toBe(1);
  await expect(uploadMeta(fay, files[0].id)).rejects.toThrow();
  expect((await uploadMeta(fay, files[1].id)).row.name).toBe("bronfoto.png");
  const [shot] = await listShots(stef, boardId);
  expect(shot.linked).toBe(true);
  expect(shot.requests.map(r => r.title).sort()).toEqual(["Dealer", "Social", "Webshop"]);
});
