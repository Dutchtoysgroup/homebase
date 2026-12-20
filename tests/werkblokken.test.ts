import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, getDatabase, updateRow } from "@/lib/databases";
import { setBoardRule } from "@/lib/boards";
import { addComment } from "@/lib/comments";
import { boardWork, recentBoardUpdates } from "@/lib/work";
import { ME, battery, deadlinesThisWeek, personWork, resolvePeople, workItems, workload, type WorkSource } from "@/lib/work-blocks";
import { addDays, weekStart, dayKey, type DbSchema, type Row } from "@/lib/db-model";

/** Plan 4.8 punt 3: werkblokken (werk van een persoon, workload, statusbatterij, deadlines, updates). */

const today = "2026-12-02"; // woensdag
const schema = {
  properties: [
    { id: "own", name: "Eigenaar", type: "person" },
    { id: "st", name: "Status", type: "status", options: [
      { id: "o1", name: "Te doen", color: "gray", group: "todo" },
      { id: "o2", name: "Bezig", color: "orange", group: "doing" },
      { id: "o3", name: "Klaar", color: "green", group: "done" },
    ] },
    { id: "dl", name: "Deadline", type: "date" },
    { id: "par", name: "Hoofditem", type: "relation", subitems: true, relation: { databaseId: "B1" } },
    { id: "sown", name: "Eigenaar", type: "person", level: "subitem" },
    { id: "sst", name: "Status", type: "status", level: "subitem", options: [{ id: "s1", name: "Te doen", color: "gray", group: "todo" }, { id: "s3", name: "Klaar", color: "green", group: "done" }] },
    { id: "sdl", name: "Deadline", type: "date", level: "subitem" },
  ],
  views: [],
} as unknown as DbSchema;
for (const p of schema.properties) if (p.level === undefined && p.id !== "par") (p as { level?: string }).level = "item";
const row = (id: string, props: Row["props"]): Row => ({ id, title: id, props, createdAt: "2026-11-01T10:00:00Z", updatedAt: "2026-11-01T10:00:00Z" });
const src: WorkSource = {
  id: "B1",
  title: "Campagnes",
  schema,
  rows: [
    row("late", { own: ["ann"], st: "o1", dl: { start: "2026-11-28" } }),
    row("vandaag", { own: ["ann", "bob"], st: "o2", dl: { start: "2026-12-02" } }),
    row("zondag", { own: ["bob"], st: "o1", dl: { start: "2026-12-06" } }),
    row("klaar", { own: ["ann"], st: "o3", dl: { start: "2026-12-03" } }),
    row("geenDatum", { own: ["ann"], st: "o1" }),
    row("ouder", { own: ["ann"], st: "o1", dl: { start: "2026-12-20" } }),
    row("sub", { par: ["ouder"], sown: ["ann"], sst: "s1", sdl: { start: "2026-12-04" } }),
    row("weesje", { par: ["bestaatNiet"], sown: ["ann"], sst: "s1" }),
  ],
};

describe("werkblokken (puur)", () => {
  const items = workItems([src]);

  it("leest deadline, personen en status op het niveau van de rij", () => {
    const sub = items.find((i) => i.rowId === "sub")!;
    expect(sub).toMatchObject({ parentId: "ouder", parentTitle: "ouder", due: "2026-12-04", people: ["ann"], open: true });
    expect(items.find((i) => i.rowId === "vandaag")!.status).toMatchObject({ label: "Bezig", group: "doing" });
    expect(items.some((i) => i.rowId === "weesje")).toBe(false);
  });

  it("werk van een persoon: per periode, subitems gaan voor hun hoofditem, klaar telt niet", () => {
    const sections = personWork(items, ["ann"], today);
    expect(sections.map((s) => [s.key, s.items.map((i) => i.rowId)])).toEqual([
      ["overdue", ["late"]],
      ["today", ["vandaag"]],
      ["week", ["sub"]],
      ["none", ["geenDatum"]],
    ]);
    expect(resolvePeople([ME, "bob", "bob"], "ann")).toEqual(["ann", "bob"]);
    expect(personWork(items, ["ann", "bob"], today).flatMap((s) => s.items.map((i) => i.rowId))).toContain("zondag");
  });

  it("workload per persoon", () => {
    expect(workload(items, today)).toEqual([
      { person: "ann", open: 4, overdue: 1, week: 2 },
      { person: "bob", open: 2, overdue: 0, week: 2 },
    ]);
    expect(workload(items, today, ["bob"]).map((r) => r.person)).toEqual(["bob"]);
  });

  it("verbergt een hoofditem alleen bij de eigenaar van de subtaak en toont ook geselecteerde mensen zonder werk", () => {
    const board = { ...src, rows: [
      row("hoofd", { own: ["ann", "bob"], dl: { start: "2026-11-28" } }),
      row("sub", { par: ["hoofd"], sown: ["ann", "ann"], sdl: { start: today } }),
    ] };
    expect(workload(workItems([board]), today, ["ann", "bob", "chris"])).toEqual([
      { person: "bob", open: 1, overdue: 1, week: 0 },
      { person: "ann", open: 1, overdue: 0, week: 1 },
      { person: "chris", open: 0, overdue: 0, week: 0 },
    ]);
  });

  it("statusbatterij: alleen items, per statusgroep, met percentage klaar", () => {
    const [b] = battery([src], items);
    expect(b.total).toBe(6);
    expect(b.counts).toMatchObject({ todo: 4, doing: 1, done: 1 });
    expect(b.done).toBe(17);
  });

  it("deadlines deze week, met of zonder wat te laat is", () => {
    const d = deadlinesThisWeek(items, today, true);
    expect(d.overdue.map((i) => i.rowId)).toEqual(["late"]);
    expect(d.week.map((i) => i.rowId)).toEqual(["vandaag", "sub", "zondag"]);
    expect(deadlinesThisWeek(items, today, false).week.map((i) => i.rowId)).toEqual(["vandaag", "sub", "zondag"]);
  });
});

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `wb-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser;
beforeAll(async () => {
  [ann, bob] = await Promise.all([cu("Ann"), cu("Bob")]);
});

describe("werkblokken (server)", () => {
  it("de limiet geldt per bord tot na het filteren op groepsrechten", async () => {
    const spaceId = (await ensurePrivateSpace(ann)).id;
    const a = (await createDatabase(ann, { spaceId }, { title: "Teksten", template: "bord" })).id;
    const b = (await createDatabase(ann, { spaceId }, { title: "Foto's", template: "bord" })).id;
    for (const id of [a, b]) await sharePage(ann, id, bob.id, "read");
    const open = await createRow(ann, a, { title: "Nieuwsbrief" });
    await addComment(ann, open.id, { body: "De tekst is klaar." });
    const group = (await getDatabase(ann, b)).schema.properties[0]!;
    const hidden = group.options![1]!.id;
    const closed = await createRow(ann, b, { title: "Portretten", props: { [group.id]: hidden } });
    await setBoardRule(ann, b, { targetType: "group", targetId: hidden, viewers: [ann.id], editors: null });
    for (let i = 0; i < 4; i++) await addComment(ann, closed.id, { body: `Foto ${i}` });
    expect((await recentBoardUpdates(bob, [a, b], 1)).map(r => r.rowId)).toEqual([open.id]);
    expect((await recentBoardUpdates(ann, [a, b], 1)).map(r => r.rowId)).toEqual([closed.id]);
  });

  it("rekent met de rechten van wie vraagt, en geeft recente updates", async () => {
    const id = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Lancering", template: "bord" })).id;
    const s = (await getDatabase(ann, id)).schema as DbSchema;
    const owner = s.properties.find((p) => p.type === "person" && p.level !== "subitem")!.id;
    const due = s.board?.dueProperty ?? s.properties.find((p) => p.type === "date" && p.level !== "subitem")!.id;
    const now = dayKey(new Date());
    const inWeek = now < addDays(weekStart(now), 6) ? addDays(now, 1) : now;
    const poster = await createRow(ann, id, { title: "Poster", props: { [owner]: [bob.id], [due]: { start: inWeek } } });
    await createRow(ann, id, { title: "Banner", props: { [owner]: [ann.id] } });
    await addSubitem(ann, poster.id, { title: "Tekst" });
    await addComment(ann, poster.id, { body: "Eerste versie staat klaar." });

    const mine = await boardWork(bob, { kind: "person", boardIds: [id] }).catch((e) => e);
    expect(mine).toBeInstanceOf(Error); // Bob mag het bord nog niet zien
    await sharePage(ann, id, bob.id, "read");

    const work = (await boardWork(bob, { kind: "person", boardIds: [id] })) as { sections: { items: { title: string }[] }[] };
    expect(work.sections.flatMap((x) => x.items.map((i) => i.title))).toEqual(["Poster"]);
    const load = (await boardWork(ann, { kind: "workload", boardIds: [id] })) as { people: { name: string; open: number }[] };
    expect(load.people.map((p) => [p.name, p.open]).sort()).toEqual([["Ann", 1], ["Bob", 1]]);
    const dl = (await boardWork(ann, { kind: "deadlines", boardIds: [id] })) as { week: { title: string }[] };
    expect(dl.week.map((i) => i.title)).toEqual(["Poster"]);
    const bat = (await boardWork(ann, { kind: "battery", boardIds: [id] })) as { boards: { total: number }[] };
    expect(bat.boards[0].total).toBe(2);

    const updates = await recentBoardUpdates(bob, [id]);
    expect(updates.map((u) => [u.rowTitle, u.authorName, u.excerpt])).toEqual([["Poster", "Ann", "Eerste versie staat klaar."]]);
    // Een bord dat je niet mag zien, wordt overgeslagen.
    const other = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Geheim", template: "bord" })).id;
    await addComment(ann, (await createRow(ann, other, { title: "X" })).id, { body: "Niet voor Bob" });
    expect((await recentBoardUpdates(bob, [id, other])).map((u) => u.rowTitle)).toEqual(["Poster"]);
    await updateRow(ann, poster.id, { title: "Poster (definitief)" });
  });
});

describe("Overzicht: updates op jouw werk", () => {
  it("updates van anderen op items waar je bij staat of die je volgt; eigen updates en verborgen items niet", async () => {
    const { myRecentUpdates } = await import("@/lib/work");
    const { setFollow } = await import("@/lib/follows");
    const id = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Shoot", template: "bord" })).id;
    const s = (await getDatabase(ann, id)).schema as DbSchema;
    const owner = s.properties.find((p) => p.type === "person" && p.level !== "subitem")!.id;
    await sharePage(ann, id, bob.id, "edit");
    const mine = await createRow(ann, id, { title: "Locatie", props: { [owner]: [bob.id] } });
    const followed = await createRow(ann, id, { title: "Catering" });
    const other = await createRow(ann, id, { title: "Vervoer" });
    await setFollow(bob, followed.id, true);
    await addComment(ann, mine.id, { body: "Locatie is rond." });
    await addComment(ann, followed.id, { body: "Lunch besteld." });
    await addComment(ann, other.id, { body: "Busje geregeld." });
    await addComment(bob, mine.id, { body: "Top, dank je." });
    const got = (await myRecentUpdates(bob, 10)).filter((u) => u.boardId === id);
    expect(got.map((u) => u.excerpt)).toEqual(["Lunch besteld.", "Locatie is rond."]);
    expect(got[0]).toMatchObject({ rowTitle: "Catering", authorName: "Ann", boardTitle: "Shoot" });
  });
});
