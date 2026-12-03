import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, getDatabase, itemPanel, myTasks, updateRow, type Task } from "@/lib/databases";
import { bucketOf, myWorkCounts, myWorkSections, withoutCoveredParents } from "@/lib/my-work-model";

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
  ...over,
});

describe("Mijn werk: regels (R38)", () => {
  it("verdeelt over de periodes", () => {
    expect(bucketOf("2026-12-01", TODAY)).toBe("overdue");
    expect(bucketOf(TODAY, TODAY)).toBe("today");
    expect(bucketOf("2026-12-04", TODAY)).toBe("tomorrow");
    expect(bucketOf("2026-12-10", TODAY)).toBe("week");
    expect(bucketOf("2026-12-17", TODAY)).toBe("soon");
    expect(bucketOf("2026-12-18", TODAY)).toBe("later");
    expect(bucketOf(null, TODAY)).toBe("none");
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
    expect(c).toEqual({ overdue: 1, today: 2, items: 2, todos: 1 });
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

  it("itemPanel weigert iets dat geen item is", async () => {
    await expect(itemPanel(sam, boardId)).rejects.toThrow(/geen item/);
  });
});
