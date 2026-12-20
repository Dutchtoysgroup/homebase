import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, getDatabase, myTasks, updateRow } from "@/lib/databases";
import { archiveRow, setGroupArchived, unarchiveRow } from "@/lib/archive";
import { archivedRowIds } from "@/lib/archive-sql";
import { listArchive } from "@/lib/archive-list";
import { setBoardArchived } from "@/lib/board-owner";
import { setBoardRule } from "@/lib/boards";
import type { DbSchema, Props } from "@/lib/db-model";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { notifications, pages } from "@/db/schema";
import { searchPages } from "@/lib/search";
import { runReminders, setReminder } from "@/lib/reminders";
import { taskChips } from "@/lib/action-items";
import { chartSource } from "@/lib/charts";
import { saveSchema } from "@/lib/databases";
import { archivedRowsOf } from "@/lib/archive-model";

/** 1.64: gearchiveerd werk komt nergens meer terug als open werk, ook de subitems niet; en het archief als overzicht. */

const stamp = Date.now();
let ann: CurrentUser, bob: CurrentUser, bord: string, gp: string, q1: string, q2: string, person: string, schema: DbSchema;

const subPerson = (s: DbSchema) => s.properties.find((p) => p.type === "person" && p.level === "subitem")!.id;

beforeAll(async () => {
  const mk = async (name: string): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `overal-${name}-${stamp}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  };
  [ann, bob] = await Promise.all([mk("Ann"), mk("Bob")]);
  bord = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Campagnes", template: "bord" })).id;
  await sharePage(ann, bord, bob.id, "edit");
  schema = (await getDatabase(ann, bord)).schema;
  gp = schema.board!.groupProperty;
  [q1, q2] = schema.properties.find((p) => p.id === gp)!.options!.map((o) => o.id) as [string, string];
  person = schema.properties.find((p) => p.type === "person")!.id;
});

const ids = async (u: CurrentUser) => new Set((await myTasks(u)).map((t) => t.id));

describe("gearchiveerd werk telt nergens mee", () => {
  it("een gearchiveerd item en zijn subitems staan niet meer in Mijn werk; terugzetten brengt ze terug", async () => {
    const item = await createRow(ann, bord, { title: "Halloween", props: { [gp]: q1, [person]: [bob.id] } });
    const sub = await addSubitem(ann, item.id, { title: "Flyer drukken" });
    const s = (await getDatabase(ann, bord)).schema;
    await updateRow(ann, sub.id, { props: { [subPerson(s)]: [bob.id] } });
    expect(await ids(bob)).toEqual(expect.objectContaining({}));
    expect((await ids(bob)).has(item.id)).toBe(true);
    expect((await ids(bob)).has(sub.id)).toBe(true);

    await archiveRow(ann, item.id);
    // Het subitem staat zelf nog in de oude groep, maar hoort bij zijn hoofditem: ook weg.
    const after = await ids(bob);
    expect(after.has(item.id)).toBe(false);
    expect(after.has(sub.id)).toBe(false);
    expect(await archivedRowIds([item.id, sub.id])).toEqual(new Set([item.id, sub.id]));

    await unarchiveRow(ann, item.id);
    const back = await ids(bob);
    expect(back.has(item.id)).toBe(true);
    expect(back.has(sub.id)).toBe(true);
    expect((await archivedRowIds([item.id, sub.id])).size).toBe(0);
  });

  it("een hele groep archiveren haalt zijn items uit Mijn werk", async () => {
    const item = await createRow(ann, bord, { title: "Q2-actie", props: { [gp]: q2, [person]: [bob.id] } });
    await setGroupArchived(ann, bord, q2, true);
    expect((await ids(bob)).has(item.id)).toBe(false);
    await setGroupArchived(ann, bord, q2, false);
    expect((await ids(bob)).has(item.id)).toBe(true);
  });

  it("houdt bij een kapotte of bordvreemde koppeling de eigen groep aan", async () => {
    const space = await ensurePrivateSpace(ann);
    const board = (await createDatabase(ann, { spaceId: space.id }, { template: "bord" })).id;
    const parent = await createRow(ann, board, { title: "Test" });
    const child = await addSubitem(ann, parent.id, { title: "Test deel" });
    const s = (await getDatabase(ann, board)).schema;
    const gp = s.board!.groupProperty;
    const sub = s.properties.find(p => p.type === "relation" && p.subitems)!;
    const [active, archived] = s.properties.find(p => p.id === gp)!.options!;
    await setGroupArchived(ann, board, archived.id, true);
    const foreign = await createRow(ann, bord, { title: "Ander bord" });
    await db.update(pages).set({ props: { [gp]: archived.id } }).where(eq(pages.id, foreign.id));
    for (const ref of [foreign.id, "geen uuid"]) {
      await db.update(pages).set({ props: { [sub.id]: [ref], [gp]: active.id } }).where(eq(pages.id, child.id));
      expect(await archivedRowIds([child.id, parent.id, board, foreign.id, child.id])).toEqual(new Set());
    }
    await db.update(pages).set({ props: { [sub.id]: [parent.id], [gp]: archived.id } }).where(eq(pages.id, child.id));
    await db.update(pages).set({ deletedAt: new Date() }).where(eq(pages.id, parent.id));
    expect(await archivedRowIds([child.id, child.id, board])).toEqual(new Set([child.id]));
  });

  it("op een gearchiveerd bord telt niets mee", async () => {
    const ander = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Oud bord", template: "bord" })).id;
    const s = (await getDatabase(ann, ander)).schema;
    const item = await createRow(ann, ander, { title: "Oud", props: { [s.properties.find((p) => p.type === "person")!.id]: [ann.id] } });
    expect(await archivedRowIds([item.id])).toEqual(new Set());
    await setBoardArchived(ann, ander, true);
    expect(await archivedRowIds([item.id])).toEqual(new Set([item.id]));
    expect((await ids(ann)).has(item.id)).toBe(false);
  });
});

describe("ook buiten Mijn werk", () => {
  it("zoeken, herinneringen, taakchips en grafieken laten gearchiveerde items weg", async () => {
    const item = await createRow(ann, bord, { title: `Pompoenactie ${stamp}`, props: { [gp]: q1 } });
    const sub = await addSubitem(ann, item.id, { title: `Pompoenflyer ${stamp}` });
    expect((await searchPages(ann, `Pompoenactie ${stamp}`)).map((h) => h.id)).toContain(item.id);
    await setReminder(ann, item.id, "2026-12-20T10:00");
    await setReminder(ann, sub.id, "2026-12-20T10:00");
    await archiveRow(ann, item.id);

    expect((await searchPages(ann, `Pompoenactie ${stamp}`)).map((h) => h.id)).not.toContain(item.id);
    expect((await searchPages(ann, `Pompoenflyer ${stamp}`)).map((h) => h.id)).not.toContain(sub.id);
    await runReminders(new Date("2026-12-20T09:00:30Z"), { send: null });
    const sent = await db.select().from(notifications).where(and(eq(notifications.userId, ann.id), eq(notifications.kind, "reminder")));
    expect(sent.some((n) => n.pageId === item.id || n.pageId === sub.id)).toBe(false);
    expect((await taskChips(ann, [item.id]))[0]).toMatchObject({ id: item.id, done: true });
    const rows = (await chartSource(ann, bord)).rows.map((r) => r.id);
    expect(rows).not.toContain(item.id);
    expect(rows).not.toContain(sub.id);
    await unarchiveRow(ann, item.id);
    expect((await chartSource(ann, bord)).rows.map((r) => r.id)).toContain(sub.id);
  });

  it("na een groep archiveren botst een volgende wijziging met het oude schema niet", async () => {
    const before = (await getDatabase(ann, bord)).schema;
    const withGroup = { ...before, properties: before.properties.map((p) => (p.id === gp ? { ...p, options: p.options!.map((o) => (o.id === q2 ? { ...o, archive: true } : o)) } : p)) };
    await saveSchema(ann, bord, withGroup, before);
    // De browser kent archivedAt nog niet en stuurt zijn eigen versie als basis mee.
    const renamed = { ...withGroup, properties: withGroup.properties.map((p) => (p.type === "status" ? { ...p, name: "Stand" } : p)) };
    await expect(saveSchema(ann, bord, renamed, withGroup)).resolves.toBeTruthy();
    const opt = (await getDatabase(ann, bord)).schema.properties.find((p) => p.id === gp)!.options!.find((o) => o.id === q2)!;
    expect(opt).toMatchObject({ archive: true, archivedBy: ann.id });
    expect(opt.archivedAt).toBeTruthy();
    await setGroupArchived(ann, bord, q2, false);
  });
});

describe("archivedRowsOf (tijdautomatiseringen)", () => {
  it("rekent net als het bord: subitems volgen hun hoofditem", async () => {
    const item = await createRow(ann, bord, { title: "Hoofd", props: { [gp]: q1 } });
    const sub = await addSubitem(ann, item.id, { title: "Sub" });
    const los = await createRow(ann, bord, { title: "Los", props: { [gp]: q1 } });
    await archiveRow(ann, item.id);
    const d = await getDatabase(ann, bord, { lazyArchive: false } as never);
    const all = await db.select({ id: pages.id, props: pages.props }).from(pages).where(eq(pages.parentId, bord));
    const set = archivedRowsOf(d.schema, bord, all.map((r) => ({ id: r.id, props: (r.props as Props | null) ?? null })));
    expect(set.has(item.id)).toBe(true);
    expect(set.has(sub.id)).toBe(true);
    expect(set.has(los.id)).toBe(false);
    await unarchiveRow(ann, item.id);
  });
});

describe("het archief als overzicht", () => {
  it("één lijst met items, groepen en borden, met wanneer, wie en waar vandaan", async () => {
    const item = await createRow(ann, bord, { title: "Kerstactie", props: { [gp]: q1 } });
    await addSubitem(ann, item.id, { title: "Banner" });
    await addSubitem(ann, item.id, { title: "Mail" });
    await archiveRow(bob, item.id);
    await setGroupArchived(bob, bord, q2, true);

    const { entries, boards } = await listArchive(ann);
    const e = entries.find((x) => x.id === item.id)!;
    expect(e).toMatchObject({ kind: "item", title: "Kerstactie", boardId: bord, boardTitle: "Campagnes", from: { id: q1 }, inGroup: null, archivedBy: { id: bob.id, name: "Bob" }, count: 2, canRestore: true });
    expect(e.archivedAt).toBeTruthy();
    // Subitems staan er niet los in.
    expect(entries.some((x) => x.title === "Banner")).toBe(false);

    const g = entries.find((x) => x.kind === "group" && x.id === q2)!;
    expect(g).toMatchObject({ boardId: bord, archivedBy: { name: "Bob" } });
    expect(g.archivedAt).toBeTruthy();
    expect(g.count).toBeGreaterThanOrEqual(1);
    // Items in de gearchiveerde groep: met de groep erbij, en de datum van de groep.
    const inGroup = entries.find((x) => x.title === "Q2-actie")!;
    expect(inGroup).toMatchObject({ kind: "item", inGroup: { id: q2 }, archivedAt: g.archivedAt });

    // Terugzetten naar: de gewone groepen van het bord.
    const b = boards.find((x) => x.id === bord)!;
    expect(b.groups.map((x) => x.id)).toContain(q1);
    expect(b.groups.some((x) => x.id === q2)).toBe(false);

    // Alleen dit bord.
    const single = await listArchive(ann, { boardId: bord });
    expect(single.entries.every((x) => x.boardId === bord)).toBe(true);

    // Groep terug: de datum is weer weg.
    await setGroupArchived(ann, bord, q2, false);
    const opt = (await getDatabase(ann, bord)).schema.properties.find((p) => p.id === gp)!.options!.find((o) => o.id === q2)!;
    expect(opt.archivedAt).toBeUndefined();
  });

  it("gearchiveerde borden staan in dezelfde lijst", async () => {
    const ander = (await createDatabase(bob, { spaceId: (await ensurePrivateSpace(bob)).id }, { title: "Bobs oude bord", template: "bord" })).id;
    await setBoardArchived(bob, ander, true);
    const e = (await listArchive(bob)).entries.find((x) => x.id === ander)!;
    expect(e).toMatchObject({ kind: "board", title: "Bobs oude bord", archivedBy: { name: "Bob" }, canRestore: true });
    expect((await listArchive(ann)).entries.some((x) => x.id === ander)).toBe(false);
  });

  it("volgt het hoofditem, houdt wezen zichtbaar en sluit afgeschermde archiefgroepen uit", async () => {
    const item = await createRow(ann, bord, { title: "Lente", props: { [gp]: q1 } });
    const sub = await addSubitem(ann, item.id, { title: "Omslag" });
    const [{ props }] = await db.select({ props: pages.props }).from(pages).where(eq(pages.id, sub.id));
    await db.update(pages).set({ props: { ...(props as Props), [gp]: q2 } }).where(eq(pages.id, sub.id));
    await setGroupArchived(ann, bord, q2, true);
    const ids = async (user: CurrentUser) => (await listArchive(user, { boardId: bord })).entries.map(e => e.id);
    expect(await ids(bob)).not.toContain(sub.id);
    await db.update(pages).set({ deletedAt: new Date() }).where(eq(pages.id, item.id));
    expect(await ids(bob)).toContain(sub.id);
    await setBoardRule(ann, bord, { targetType: "group", targetId: q2, viewers: [ann.id], editors: null });
    expect(await ids(bob)).not.toContain(sub.id);
    expect(await ids(bob)).not.toContain(q2);
    expect(await ids(ann)).toContain(sub.id);
  });
});
