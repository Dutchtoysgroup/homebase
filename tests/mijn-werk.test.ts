import { beforeAll, describe, expect, it } from "vitest";
import { AccessError, ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, deleteRow, getDatabase, itemPanel, myTasks, myWorkOverview, updateRow, type Task } from "@/lib/databases";
import { changedList, listSnapshot } from "@/lib/list-snapshot";
import { packList, unpackList } from "@/lib/list-transfer";
import { dayBucket, isNew, lateTasks, sectionOf, sectionTasks, workRangeLabel, myWorkCounts, myWorkSections, nestTodos, withoutCoveredParents } from "@/lib/my-work-model";
import { addTodoForItem, completeNote, itemsForTodo, setTodoItem, todoItemLinks } from "@/lib/notes";
import { runTool } from "@/lib/api/tools";
import { addComment, markUpdatesSeen, toggleLike } from "@/lib/comments";
import { db } from "@/db";
import { pages, updateReads } from "@/db/schema";
import { eq, inArray } from "drizzle-orm";

const TODAY = "2026-12-03";
const task = (over: Partial<Task>): Task => ({
  id: Math.random().toString(36).slice(2),
  title: "x",
  databaseId: "db",
  databaseTitle: "Bord",
  day: null,
  time: null,
  statusName: null,
  statusColor: null,
  listName: null,
  listColor: null,
  own: false,
  source: "assigned",
  canEdit: true,
  kind: "item",
  statusGroup: null,
  groupName: null,
  parentId: null,
  parentTitle: null,
  forItemId: null,
  forItemTitle: null,
  ...over,
});

describe("Mijn werk: regels (R38)", () => {
  it("verstuurt grote lijsten compact zonder lege of optionele velden te verliezen", () => {
    const list = Array.from({ length: 100 }, (_, i) => task({
      title: `Item ${i} "</script>\n"`,
      ...(i % 3 === 0 ? { finishedAt: "2026-12-01T10:00:00.000Z", finishedDay: "2026-12-01" } : {}),
      ...(i % 7 === 0 ? { waitingItems: [{ rowId: "x", title: "Test", owners: ["Kim"], otherBlockers: false }] } : {}),
    }));
    const small = list.slice(0, 3);
    expect(packList(small)).toBe(small);
    const packed = packList(list);
    expect(typeof packed).toBe("string");
    expect(packed.length).toBeLessThan(JSON.stringify(list).length);
    expect(unpackList(JSON.parse(JSON.stringify(packed)))).toStrictEqual(list);
    list[0].waitingItems = undefined;
    expect(packList(list)).toBe(list);
  });

  it("behoudt bij gelijke veldtellingen de namen, volgorde en eigen JSON-velden", () => {
    const basis = task({ title: "" });
    const rij = [
      { ...basis, finishedAt: "2026-12-01T10:00:00.000Z" },
      { ...basis, finishedDay: "2026-12-01" },
      { finishedDay: "2026-12-01", ...basis },
      { ...basis, ["__proto__"]: { extra: true } },
    ];
    const lijst = Array.from({ length: 60 }, (_, i) => rij[i % rij.length]);
    const compact = packList(lijst);
    expect(typeof compact).toBe("string");
    const terug = unpackList(compact);
    expect(JSON.stringify(terug)).toBe(JSON.stringify(lijst));
    expect(Object.getPrototypeOf(terug[3])).toBe(Object.prototype);
    expect(Object.hasOwn(terug[3], "__proto__")).toBe(true);
    expect("extra" in terug[3]).toBe(false);
  });

  it.each([2, 100])("stuurt %i taken alleen opnieuw bij gewijzigde inhoud, rechten of volgorde", (size) => {
    const list = Array.from({ length: size }, (_, i) => task({ title: `Item ${i}` }));
    const first = listSnapshot(list);
    expect(changedList(structuredClone(list), first.version)).toBeUndefined();
    expect(changedList(list)).toEqual(first); // Geen geldige versie na een lokale wijziging.
    expect(changedList(list.toReversed(), first.version)).toBeDefined();
    for (const change of [{ title: "Gewijzigd" }, { canEdit: false }]) {
      const updated = [{ ...list[0], ...change }, ...list.slice(1)];
      expect(unpackList(changedList(updated, first.version)!.items)).toEqual(updated);
    }
    expect(changedList([], first.version)?.items).toEqual([]);
  });

  it("gebruikt vaste datumbereiken bij het laden, ook over de maand- en jaargrens", () => {
    expect(workRangeLabel({ start: "2026-03-02", end: "2026-03-07" })).toBe("2–7 mrt");
    expect(workRangeLabel({ start: "2026-09-27", end: "2026-10-02" })).toBe("27 sep – 2 okt");
    expect(workRangeLabel({ start: "2026-12-26", end: "2027-01-01" })).toBe("26 dec 2026 – 1 jan 2027");
  });

  it("verdeelt over de periodes", () => {
    const bucket = dayBucket(TODAY);
    expect(bucket("2026-12-01")).toBe("overdue");
    expect(bucket(TODAY)).toBe("today");
    expect(bucket("2026-12-04")).toBe("tomorrow");
    expect(bucket("2026-12-10")).toBe("week");
    expect(bucket("2026-12-17")).toBe("soon");
    expect(bucket("2026-12-18")).toBe("later");
    expect(bucket(null)).toBe("none");
  });

  it("de datums in de tussenkoppen volgen de vakken, ook over de jaargrens", () => {
    const sections = myWorkSections([task({ day: "2026-12-30" }), task({ day: "2027-01-05" })], "2026-12-28");
    expect(sections.map((s) => [s.key, s.range])).toEqual([
      ["week", { start: "2026-12-30", end: "2027-01-04" }],
      ["soon", { start: "2027-01-05", end: "2027-01-11" }],
    ]);
  });

  it("subitems gaan voor: het hoofditem valt weg als je bij een subitem staat", () => {
    const parent = task({ id: "p", title: "Kerstcampagne" });
    const sub = task({ id: "s", parentId: "p", parentTitle: "Kerstcampagne" });
    const other = task({ id: "o" });
    expect(withoutCoveredParents([parent, sub, other]).map((t) => t.id)).toEqual(["s", "o"]);
  });

  it("Later en Zonder datum zijn ingeklapt, lege vakken vallen weg", () => {
    const s = myWorkSections([task({ day: "2026-12-01" }), task({ day: "2027-02-01" }), task({ day: null })], TODAY);
    expect(s.map((x) => [x.key, x.collapsed])).toEqual([["overdue", false], ["later", true], ["none", true]]);
  });

  it("telt te laat, vandaag, items en to-do's", () => {
    const c = myWorkCounts([task({ day: "2026-12-01" }), task({ day: TODAY, kind: "todo" }), task({ day: TODAY })], TODAY);
    expect(c).toEqual({ overdue: 1, today: 2, nextDays: 0, items: 2, todos: 1 });
  });

  it("de strook telt zoals het vak (MW-15): to-do's onder een item tellen mee, Mijn dag niet", () => {
    const late = task({ id: "late", day: "2026-12-01" });
    const under = task({ id: "u", kind: "todo", source: "notes", forItemId: "late", forItemTitle: "x" });
    const other = task({ id: "o", day: "2026-12-02" });
    const friday = task({ id: "f", day: "2026-12-04" });
    const underFriday = task({ id: "uf", kind: "todo", source: "notes", forItemId: "f", forItemTitle: "x" });
    const tasks = [late, under, other, friday, underFriday];
    const box = (key: string, plan?: string[]) => myWorkSections(tasks, TODAY, plan).find((s) => s.key === key)?.count ?? 0;
    expect(myWorkCounts(tasks, TODAY)).toMatchObject({ overdue: box("overdue"), nextDays: 2 });
    expect(box("overdue")).toBe(3);
    // Op Mijn dag gezet: uit het vak Te laat, en dus ook uit de strook.
    expect(myWorkCounts(tasks, TODAY, ["o"]).overdue).toBe(box("overdue", ["o"]));
    expect(box("overdue", ["o"])).toBe(2);
  });

  it("de strook en de vakken bedoelen dezelfde week (MW-16): komende 7 dagen is Morgen plus het vak erna", () => {
    // Donderdag 3 december: maandag en donderdag erna vallen na zondag, maar wel binnen zeven dagen.
    const tasks = [task({ day: "2026-12-04" }), task({ day: "2026-12-07" }), task({ day: "2026-12-10" }), task({ day: "2026-12-11" })];
    const sections = myWorkSections(tasks, TODAY);
    const n = (key: string) => sections.find((s) => s.key === key)?.count ?? 0;
    expect(myWorkCounts(tasks, TODAY).nextDays).toBe(3);
    expect(n("tomorrow") + n("week")).toBe(3);
  });

  it("nieuw sinds gisteren: gemaakt of toegewezen op de dag van gisteren of vandaag", () => {
    expect(isNew({ addedAt: "2026-12-02T08:00:00.000Z" }, TODAY)).toBe(true);
    // Net voor middernacht UTC is in Nederland al de volgende dag.
    expect(isNew({ addedAt: "2026-12-01T23:30:00.000Z" }, TODAY)).toBe(true);
    expect(isNew({ addedAt: "2026-12-01T20:00:00.000Z" }, TODAY)).toBe(false);
    expect(isNew({}, TODAY)).toBe(false);
  });
});

describe("Mijn werk en het itempaneel op een echt bord", () => {
  let sam: CurrentUser;
  let boardId: string;
  let itemId: string;
  let subId: string;

  beforeAll(async () => {
    const u = await upsertUserFromLogin({ entraOid: `mw-${Date.now()}`, email: `mw-${Date.now()}@test.local`, name: "Sam" });
    sam = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    const space = await ensurePrivateSpace(sam);
    boardId = (await createDatabase(sam, { spaceId: space.id }, { title: "Campagnes", template: "bord" })).id;
    const owner = (await getDatabase(sam, boardId)).schema.properties.find((p) => p.type === "person")!;
    itemId = (await createRow(sam, boardId, { title: "Kerstcampagne", props: { [owner.id]: [sam.id] } })).id;
    subId = (await addSubitem(sam, itemId, { title: "Banner" })).id;
    const subOwner = (await getDatabase(sam, boardId)).schema.properties.find((p) => p.type === "person" && p.level === "subitem")!;
    await updateRow(sam, subId, { props: { [subOwner.id]: [sam.id] } });
  });

  it("addedAt: pas gemaakt telt, en een oud item telt vanaf het moment dat je erbij gezet werd", async () => {
    const owner = (await getDatabase(sam, boardId)).schema.properties.find((p) => p.type === "person" && p.level !== "subitem")!;
    const oud = new Date(Date.now() - 30 * 86_400_000);
    const van = async (id: string) => (await myTasks(sam)).find((t) => t.id === id)?.addedAt;
    const mij = (await createRow(sam, boardId, { title: "Oud en van mij", props: { [owner.id]: [sam.id] } })).id;
    const later = (await createRow(sam, boardId, { title: "Oud, pas toegewezen" })).id;
    expect(await van(mij)).toBeTruthy();
    await db.update(pages).set({ createdAt: oud, updatedAt: oud }).where(inArray(pages.id, [mij, later]));
    expect(await van(mij)).toBeUndefined();
    await updateRow(sam, later, { props: { [owner.id]: [sam.id] } });
    expect(Date.now() - Date.parse((await van(later))!)).toBeLessThan(60_000);
    // Een andere wijziging, of een collega erbij, maakt het niet opnieuw nieuw.
    await updateRow(sam, mij, { title: "Oud, met een andere naam" });
    expect(await van(mij)).toBeUndefined();
    await deleteRow(sam, mij);
    await deleteRow(sam, later);
  });

  it("myTasks geeft soort, groep en hoofditem mee", async () => {
    const tasks = await myTasks(sam);
    const item = tasks.find((t) => t.id === itemId)!;
    const sub = tasks.find((t) => t.id === subId)!;
    expect(item).toMatchObject({ kind: "item", groupName: "Deze week", parentId: null, statusGroup: "todo" });
    expect(sub).toMatchObject({ kind: "item", parentId: itemId, parentTitle: "Kerstcampagne" });
    // Regel R38: in Mijn werk staat alleen het subitem.
    const ids = myWorkSections(tasks, TODAY).flatMap((s) => s.items.map((t) => t.id));
    expect(ids).toContain(subId);
    expect(ids).not.toContain(itemId);
  });

  it("itemPanel: bord, groep, subitems en hoofditem", async () => {
    const p = await itemPanel(sam, itemId);
    expect(p.database).toMatchObject({ id: boardId, title: "Campagnes", isBoard: true });
    expect(p.group?.name).toBe("Deze week");
    expect(p.subitems.map((s) => s.title)).toEqual(["Banner"]);
    expect(p.subitems[0].statusName).toBe("Nog niet gestart");
    expect(p.editable).toBe(true);
    const s = await itemPanel(sam, subId);
    expect(s.parent).toEqual({ id: itemId, title: "Kerstcampagne" });
    expect(s.subitems).toEqual([]);
  });

  it("geeft gesprekken alleen op verzoek mee en boekt pas na het tonen een leesbevestiging", async () => {
    const { id } = await addComment(sam, itemId, { body: "Een voorstel" }, { notify: false });
    await addComment(sam, itemId, { body: "Een reactie", parentId: id }, { notify: false });
    await toggleLike(sam, id);
    const reads = () => db.select().from(updateReads).where(eq(updateReads.pageId, itemId));
    expect((await itemPanel(sam, itemId)).updates).toBeNull();
    const item = await itemPanel(sam, itemId, "updates");
    expect(item.document).toBeNull();
    expect(item.updates?.threads).toMatchObject([{
      body: "Een voorstel", likedBy: ["Sam"], likedByMe: true,
      replies: [{ body: "Een reactie", likedBy: [], likedByMe: false }],
    }]);
    expect(await reads()).toHaveLength(0);
    await markUpdatesSeen(sam, itemId);
    expect(await reads()).toMatchObject([{ pageId: itemId, userId: sam.id }]);
  });

  it("levert de tekst voor het tabblad Document zonder de gesprekken", async () => {
    const item = await itemPanel(sam, itemId, "document");
    expect(item.document).toMatchObject({ editable: true, userName: sam.name, userId: sam.id });
    expect(item.updates).toBeNull();
    expect((await itemPanel(sam, itemId)).document).toBeNull();
  });

  it("geeft ook met updates of document geen informatie uit een privébord aan een ander", async () => {
    const other = await upsertUserFromLogin({ entraOid: `ander-${Date.now()}`, email: `ander-${Date.now()}@test.local`, name: "Alex" });
    await expect(itemPanel(other, itemId, "updates")).rejects.toBeInstanceOf(AccessError);
    await expect(itemPanel(other, itemId, "document")).rejects.toBeInstanceOf(AccessError);
    await expect(markUpdatesSeen(other, itemId)).rejects.toBeInstanceOf(AccessError);
  });

  it("itemPanel weigert iets dat geen item is", async () => {
    await expect(itemPanel(sam, boardId)).rejects.toThrow(/geen item/);
  });
});

describe("To-do's bij een item: regels (1.50)", () => {
  const item = task({ id: "q2", title: "Campagne Q2", kind: "item", day: "2026-12-10" });
  const loose = task({ id: "a", kind: "todo", source: "notes", forItemId: "q2", forItemTitle: "Campagne Q2" });
  const dated = task({ id: "b", kind: "todo", source: "notes", forItemId: "q2", forItemTitle: "Campagne Q2", day: TODAY });
  const other = task({ id: "c", kind: "todo", source: "notes", forItemId: "x", forItemTitle: "Lancering" });

  it("een to-do met een eigen datum blijft onder zijn item staan (MW-12), en telt daar mee", () => {
    const vrijdag = { ...dated, id: "v", day: "2026-12-11" };
    const s = myWorkSections([item, loose, vrijdag], TODAY);
    expect(s.map((x) => [x.key, x.items.map((t) => t.id), x.count])).toEqual([["week", ["q2"], 3]]);
    expect(sectionTasks(s[0]).map((t) => t.id)).toEqual(["q2", "a", "v"]);
    expect(sectionOf("v", [item, loose, vrijdag], TODAY)).toBe("week");
    // Staat het item op Mijn dag, dan staat de to-do daar ook onder.
    expect(myWorkSections([item, vrijdag], TODAY, ["q2"]).find((x) => x.key === "plan")!.under.q2.map((t) => t.id)).toEqual(["v"]);
  });

  it("maar hij raakt nooit verstopt: te laat of vandaag, of een item in een vak dat dicht begint", () => {
    const laat = { ...dated, id: "l", day: "2026-12-01" };
    const key = (t: Task, i: Task) => sectionOf(t.id, [i, t], TODAY);
    expect(key(laat, item)).toBe("overdue");
    expect(key(dated, item)).toBe("today");
    expect(key({ ...dated, day: "2026-12-04" }, item)).toBe("week");
    expect(key({ ...dated, day: "2026-12-04" }, { ...item, day: null })).toBe("tomorrow");
    expect(key({ ...dated, day: "2026-12-08" }, { ...item, day: "2027-02-01" })).toBe("week");
    // Zelf op Mijn dag gezet: een eigen regel daar.
    expect(sectionOf("b", [item, dated], TODAY, ["b"])).toBe("plan");
    // Is het item zelf te laat, dan staan ze samen; te laat is alleen wat een datum heeft die voorbij is.
    const over = { ...item, day: "2026-12-02" };
    const s = myWorkSections([over, loose, laat, dated], TODAY).find((x) => x.key === "overdue")!;
    expect(s.count).toBe(4);
    expect(lateTasks(s, TODAY).map((t) => t.id)).toEqual(["q2", "l"]);
  });

  it("een to-do zonder datum staat onder zijn item; van vandaag is hij een eigen regel", () => {
    const s = myWorkSections([item, loose, dated], TODAY);
    expect(s.map((x) => x.key)).toEqual(["today", "week"]);
    expect(s[0].items.map((t) => t.id)).toEqual(["b"]);
    expect(s[1].items.map((t) => t.id)).toEqual(["q2"]);
    expect(s[1].under.q2.map((t) => t.id)).toEqual(["a"]);
    expect(s[1].count).toBe(2);
  });

  it("staat het item zelf niet in de lijst, dan een kopje onder Zonder datum", () => {
    const s = myWorkSections([loose, other], TODAY);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ key: "none", items: [], count: 2 });
    expect(s[0].heads).toEqual([{ id: "q2", title: "Campagne Q2" }, { id: "x", title: "Lancering" }]);
    expect(s[0].under.x.map((t) => t.id)).toEqual(["c"]);
  });

  it("nestTodos laat losse taken en items gewoon staan", () => {
    const plain = task({ id: "p", kind: "todo", source: "notes" });
    const r = nestTodos([item, plain, loose], TODAY);
    expect(r.top.map((t) => t.id)).toEqual(["q2", "p"]);
    expect([...r.under.keys()]).toEqual(["q2"]);
    expect(r.heads).toEqual([]);
  });
});

describe("Subtaken van een to-do (melding 41)", () => {
  const todo = (over: Partial<Task>) => task({ kind: "todo", source: "notes", ...over });
  const main = todo({ id: "m", title: "Beurs voorbereiden", day: TODAY });
  const sub = todo({ id: "s1", parentId: "m", parentTitle: "Beurs voorbereiden" });
  const dated = todo({ id: "s2", parentId: "m", parentTitle: "Beurs voorbereiden", day: "2026-12-04" });

  it("de hoofdtaak blijft staan en subtaken zonder datum staan niet los in de lijst", () => {
    const s = myWorkSections([main, sub], TODAY);
    expect(s.map((x) => [x.key, x.items.map((t) => t.id), x.count])).toEqual([["today", ["m"], 1]]);
    expect(s[0].subtasks).toEqual({ m: 1 });
    expect(myWorkCounts([main, sub], TODAY)).toMatchObject({ today: 1, todos: 1 });
  });

  it("een subtaak met een eigen datum staat wel bij die dag, naast de hoofdtaak", () => {
    const s = myWorkSections([main, sub, dated], TODAY);
    expect(s.map((x) => [x.key, x.items.map((t) => t.id)])).toEqual([["today", ["m"]], ["tomorrow", ["s2"]]]);
    expect(s[0].subtasks).toEqual({ m: 2 });
  });

  it("een subtaak die zelf bij een item is gezet, blijft onder dat item", () => {
    const s = myWorkSections([main, { ...sub, forItemId: "q2", forItemTitle: "Campagne Q2" }], TODAY);
    expect(s.find((x) => x.key === "none")?.under.q2.map((t) => t.id)).toEqual(["s1"]);
  });

  it("met echte notities: ook na het afvinken van de hoofdtaak, maar niet als die is weggegooid", async () => {
    const stamp = Date.now();
    const u = await upsertUserFromLogin({ entraOid: `st-${stamp}`, email: `st-${stamp}@test.local`, name: "Kim" });
    const kim: CurrentUser = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    const ids = async () => myWorkSections(await myTasks(kim), TODAY).flatMap((s) => s.items.map((t) => t.id));
    const make = async (title: string) => {
      const parent = (await runTool(kim, "add_task", { title, day: TODAY })) as { id: string };
      const child = (await runTool(kim, "add_note", { title: `${title}: stap 1`, parentId: parent.id })) as { id: string };
      return { parent: parent.id, child: child.id };
    };
    const a = await make("Beurs");
    const b = await make("Folder");
    expect((await ids()).sort()).toEqual([a.parent, b.parent].sort());
    await completeNote(kim, a.parent);
    expect(await ids()).toEqual([b.parent]);
    await deleteRow(kim, b.parent);
    expect(await ids()).toEqual([b.child]);
  });
});

describe("To-do's bij een item op een echt bord (1.50)", () => {
  let ann: CurrentUser;
  let bob: CurrentUser;
  let boardId: string;
  let itemId: string;

  beforeAll(async () => {
    const stamp = Date.now();
    const a = await upsertUserFromLogin({ entraOid: `tbi-a-${stamp}`, email: `tbi-a-${stamp}@test.local`, name: "Ann" });
    const b = await upsertUserFromLogin({ entraOid: `tbi-b-${stamp}`, email: `tbi-b-${stamp}@test.local`, name: "Bob" });
    ann = { id: a.id, isAdmin: a.isAdmin, active: a.active, name: a.name, email: a.email };
    bob = { id: b.id, isAdmin: b.isAdmin, active: b.active, name: b.name, email: b.email };
    const space = await ensurePrivateSpace(ann);
    boardId = (await createDatabase(ann, { spaceId: space.id }, { title: "Marketing", template: "bord" })).id;
    const owner = (await getDatabase(ann, boardId)).schema.properties.find((p) => p.type === "person")!;
    itemId = (await createRow(ann, boardId, { title: `Campagne Q2 ${stamp}`, props: { [owner.id]: [ann.id] } })).id;
  });

  it("een to-do bij een item: in myTasks en onder het item in Mijn werk; het bord blijft gelijk", async () => {
    const before = (await getDatabase(ann, boardId)).rows.length;
    const r = await addTodoForItem(ann, itemId, "Moodboard maken", null);
    expect(r.item.id).toBe(itemId);
    expect((await getDatabase(ann, boardId)).rows.length).toBe(before);
    const tasks = await myTasks(ann);
    const todo = tasks.find((t) => t.id === r.id)!;
    expect(todo).toMatchObject({ kind: "todo", forItemId: itemId, forItemTitle: expect.stringContaining("Campagne Q2") });
    const sections = myWorkSections(tasks, TODAY);
    const withItem = sections.find((s) => s.items.some((t) => t.id === itemId))!;
    expect(withItem.under[itemId].map((t) => t.id)).toContain(r.id);
    expect(sections.flatMap((s) => s.items.map((t) => t.id))).not.toContain(r.id);
    expect(await todoItemLinks(ann)).toMatchObject({ [r.id]: { id: itemId } });
  });

  it("koppelen, loskoppelen en via de MCP", async () => {
    const todo = (await runTool(ann, "add_task", { title: "Briefing schrijven" })) as { id: string };
    await setTodoItem(ann, todo.id, itemId);
    expect((await myTasks(ann)).find((t) => t.id === todo.id)?.forItemId).toBe(itemId);
    await runTool(ann, "set_todo_item", { todoId: todo.id, itemId: null });
    expect((await myTasks(ann)).find((t) => t.id === todo.id)?.forItemId).toBeNull();
    const viaTool = (await runTool(ann, "add_task", { title: "Teksten nalopen", itemId })) as { id: string; item: { id: string } };
    expect(viaTool.item.id).toBe(itemId);
  });

  it("items zoeken: borden met de naam erbij, geen eigen to-do's", async () => {
    const found = await itemsForTodo(ann, "Campagne Q2");
    expect(found.find((f) => f.id === itemId)).toMatchObject({ board: "Marketing" });
    expect((await itemsForTodo(ann, "")).map((f) => f.id)).toContain(itemId);
    expect((await itemsForTodo(ann, "Moodboard")).length).toBe(0);
  });

  it("wie het item niet mag zien, kan er niets aan koppelen; een to-do van een ander ook niet", async () => {
    await expect(addTodoForItem(bob, itemId, "Stiekem", null)).rejects.toThrow(AccessError);
    const own = (await runTool(bob, "add_task", { title: "Eigen to-do" })) as { id: string };
    await expect(setTodoItem(bob, own.id, itemId)).rejects.toThrow(AccessError);
    const anns = (await myTasks(ann)).find((t) => t.forItemId === itemId)!;
    await expect(setTodoItem(bob, anns.id, null)).rejects.toThrow(AccessError);
    // Een to-do is geen item: een eigen to-do kan niet bij een andere eigen to-do horen.
    const second = (await runTool(ann, "add_task", { title: "Nog een to-do" })) as { id: string };
    await expect(setTodoItem(ann, anns.id, second.id)).rejects.toThrow(/item op een bord/);
  });

  it("staat het item in de prullenbak, dan verdwijnt de koppeling uit beeld", async () => {
    const gone = (await createRow(ann, boardId, { title: "Weg" })).id;
    const r = await addTodoForItem(ann, gone, "Opruimen", null);
    await deleteRow(ann, gone);
    const todo = (await myTasks(ann)).find((t) => t.id === r.id)!;
    expect(todo.forItemId).toBeNull();
    expect((await todoItemLinks(ann))[r.id]).toBeUndefined();
  });
});

describe("Afgerond werk in Mijn werk (#55)", () => {
  let kim: CurrentUser, boardId: string, status: { id: string; options: { id: string; name: string; group?: string }[] }, owner: string;
  const opt = (group: string, name?: string) => status.options.find((o) => o.group === group && (!name || o.name === name))!.id;

  beforeAll(async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `mw-klaar-${Date.now()}@test.local`, name: "Kim" });
    kim = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    const space = await ensurePrivateSpace(kim);
    boardId = (await createDatabase(kim, { spaceId: space.id }, { title: "Lanceringen", template: "bord" })).id;
    const schema = (await getDatabase(kim, boardId)).schema;
    status = schema.properties.find((p) => p.type === "status" && p.level !== "subitem") as typeof status;
    owner = schema.properties.find((p) => p.type === "person" && p.level !== "subitem")!.id;
  });

  it("items op een klaar-status en afgevinkte to-do's, met het moment; geannuleerd en open niet", async () => {
    const { myFinishedWork } = await import("@/lib/databases");
    const { quickAddTask } = await import("@/lib/notes");
    const doneOptions = status.options.filter((o) => o.group === "done");
    expect(doneOptions.length).toBeGreaterThan(0);
    const live = await createRow(kim, boardId, { title: "Site live", props: { [owner]: [kim.id], [status.id]: opt("doing") } });
    await updateRow(kim, live.id, { props: { [status.id]: doneOptions[0]!.id } });
    const gestopt = await createRow(kim, boardId, { title: "Gestopt", props: { [owner]: [kim.id], [status.id]: opt("doing") } });
    await updateRow(kim, gestopt.id, { props: { [status.id]: opt("closed") } });
    const open = await createRow(kim, boardId, { title: "Nog bezig", props: { [owner]: [kim.id], [status.id]: opt("doing") } });
    const todo = await quickAddTask(kim, "Mail sturen", null);
    await completeNote(kim, todo.id);

    const finished = await myFinishedWork(kim, 14);
    const overview = await myWorkOverview(kim);
    expect(overview.tasks).toEqual(await myTasks(kim, { withImpact: true }));
    expect(overview.finished).toEqual(finished);
    const ids = finished.map((t) => t.id);
    expect(ids).toContain(live.id);
    expect(ids).toContain(todo.id);
    expect(ids).not.toContain(gestopt.id);
    expect(ids).not.toContain(open.id);
    const item = finished.find((t) => t.id === live.id)!;
    expect(item).toMatchObject({ kind: "item", statusName: doneOptions[0]!.name });
    expect(Date.now() - Date.parse(item.finishedAt!)).toBeLessThan(60_000);
    expect(item.finishedDay).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(finished.find((t) => t.id === todo.id)).toMatchObject({ kind: "todo" });
    // Weer openzetten (FU-2): het item krijgt de status van ervoor, de to-do gaat open, en terugdraaien kan.
    const terug = (await runTool(kim, "reopen_task", { rowId: live.id })) as { was: string };
    expect(terug.was).toBe(doneOptions[0]!.id);
    expect((await getDatabase(kim, boardId)).rows.find((r) => r.id === live.id)!.props[status.id]).toBe(opt("doing"));
    const { reopenTask } = await import("@/lib/notes");
    expect(await reopenTask(kim, todo.id)).toEqual({ was: null });
    expect((await myTasks(kim)).map((t) => t.id)).toEqual(expect.arrayContaining([live.id, todo.id]));
    await completeNote(kim, live.id, { doneOption: terug.was });
    await completeNote(kim, todo.id);
    // Nieuwste eerst.
    expect([...finished].sort((a, b) => b.finishedAt!.localeCompare(a.finishedAt!)).map((t) => t.id)).toEqual(ids);
    // Open werk blijft in myTasks, afgerond werk niet.
    const openIds = (await myTasks(kim)).map((t) => t.id);
    expect(openIds).toContain(open.id);
    expect(openIds).not.toContain(live.id);
    // Ook via de MCP.
    const viaMcp = (await runTool(kim, "my_finished_tasks", { days: 14 })) as { id: string; finishedAt: string }[];
    expect(viaMcp.map((t) => t.id)).toEqual(ids);
  });

  it("wat langer dan de periode geleden klaar was, valt weg; terugzetten haalt het uit de lijst", async () => {
    const { myFinishedWork } = await import("@/lib/databases");
    const { itemActivity, pages } = await import("@/db/schema");
    const old = await createRow(kim, boardId, { title: "Oud werk", props: { [owner]: [kim.id], [status.id]: opt("doing") } });
    await updateRow(kim, old.id, { props: { [status.id]: opt("done") } });
    const longAgo = new Date(Date.now() - 20 * 86_400_000);
    await db.update(itemActivity).set({ at: longAgo }).where(eq(itemActivity.rowId, old.id));
    await db.update(pages).set({ updatedAt: longAgo }).where(eq(pages.id, old.id));
    expect((await myFinishedWork(kim, 14)).map((t) => t.id)).not.toContain(old.id);
    // Een wijziging later (bijv. de naam) maakt het niet opnieuw "afgerond": het moment komt uit het log.
    await updateRow(kim, old.id, { title: "Oud werk (hernoemd)" });
    expect((await myFinishedWork(kim, 14)).map((t) => t.id)).not.toContain(old.id);

    const back = await createRow(kim, boardId, { title: "Toch niet klaar", props: { [owner]: [kim.id], [status.id]: opt("doing") } });
    await updateRow(kim, back.id, { props: { [status.id]: opt("done") } });
    expect((await myFinishedWork(kim, 14)).map((t) => t.id)).toContain(back.id);
    await updateRow(kim, back.id, { props: { [status.id]: opt("doing") } });
    expect((await myFinishedWork(kim, 14)).map((t) => t.id)).not.toContain(back.id);
    const overview = await myWorkOverview(kim);
    expect(overview.tasks.map(t => t.id)).toContain(back.id);
    expect(overview.finished?.map(t => t.id)).not.toContain(old.id);
    expect(overview.finished?.map(t => t.id)).not.toContain(back.id);
  });
});
