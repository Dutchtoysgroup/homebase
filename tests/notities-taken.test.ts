import { beforeAll, describe, expect, it } from "vitest";
import { AccessError, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createRow, getDatabase } from "@/lib/databases";
import { dbSchemaSchema } from "@/lib/db-model";
import { dayLabel, dueColumns, dueState, filterItems, parseQuickAdd, type NoteItem } from "@/lib/notes-model";
import { addNote, listNotes, manageNoteLists, notesDatabaseFor, todoDatabaseFor, updateNote } from "@/lib/notes";
import { runTool } from "@/lib/api/tools";

// 1 december 2026 is een dinsdag.
const TODAY = "2026-12-01";
const item = (over: Partial<NoteItem>): NoteItem => ({
  id: Math.random().toString(36).slice(2),
  title: "x",
  source: "notes",
  listId: null,
  kind: "note",
  due: null,
  done: false,
  pinned: false,
  createdAt: "2026-11-01T10:00:00.000Z",
  updatedAt: "2026-11-01T10:00:00.000Z",
  tag: null,
  ...over,
});

describe("notities en taken: model", () => {
  it("herkent datums bij snel toevoegen, zoals TickTick", () => {
    expect(parseQuickAdd("Bellen met Box morgen", TODAY)).toEqual({ title: "Bellen met Box", day: "2026-12-02" });
    expect(parseQuickAdd("Vandaag posten", TODAY)).toEqual({ title: "posten", day: TODAY });
    expect(parseQuickAdd("Verslag overmorgen af", TODAY)).toEqual({ title: "Verslag af", day: "2026-12-03" });
    expect(parseQuickAdd("Weekplanning vr", TODAY)).toEqual({ title: "Weekplanning", day: "2026-12-04" });
    // Dezelfde weekdag als vandaag = volgende week.
    expect(parseQuickAdd("Teammeet dinsdag", TODAY)).toEqual({ title: "Teammeet", day: "2026-12-08" });
    expect(parseQuickAdd("Evaluatie volgende week", TODAY)).toEqual({ title: "Evaluatie", day: "2026-12-07" });
    expect(parseQuickAdd("Kerstactie 24-12", TODAY)).toEqual({ title: "Kerstactie", day: "2026-12-24" });
    // Een datum die dit jaar al geweest is, valt volgend jaar.
    expect(parseQuickAdd("Jaarplan 15/1", TODAY)).toEqual({ title: "Jaarplan", day: "2027-01-15" });
    // Geen datum, of alleen een datum (dan blijft het de titel).
    expect(parseQuickAdd("Moodboard maken", TODAY)).toEqual({ title: "Moodboard maken", day: null });
    expect(parseQuickAdd("morgen", TODAY)).toEqual({ title: "morgen", day: null });
    expect(parseQuickAdd("Morgenster ontwerp", TODAY)).toEqual({ title: "Morgenster ontwerp", day: null });
    expect(parseQuickAdd("Reel 32-13", TODAY)).toEqual({ title: "Reel 32-13", day: null });
  });

  it("slimme lijsten: vandaag (met te laat), 7 dagen, postvak in, vastgezet, voltooid", () => {
    const te_laat = item({ kind: "task", due: "2026-11-28" });
    const vandaag = item({ kind: "task", due: "2026-12-01T09:00" });
    const zondag = item({ kind: "task", due: "2026-12-06" });
    const later = item({ kind: "task", due: "2026-12-20" });
    const klaar = item({ kind: "task", due: TODAY, done: true });
    const notitie = item({ pinned: true, listId: "o1" });
    const todo = item({ source: "todo", listId: "todo", kind: "task", due: TODAY });
    const all = [te_laat, vandaag, zondag, later, klaar, notitie, todo];
    expect(filterItems(all, "today", TODAY)).toEqual([te_laat, vandaag, todo]);
    expect(filterItems(all, "week", TODAY)).toEqual([te_laat, vandaag, zondag, todo]);
    expect(filterItems(all, "inbox", TODAY)).toEqual([te_laat, vandaag, zondag, later]);
    expect(filterItems(all, "pinned", TODAY)).toEqual([notitie]);
    expect(filterItems(all, "done", TODAY)).toEqual([klaar]);
    expect(filterItems(all, "all", TODAY)).not.toContain(klaar);
    expect(filterItems(all, "list:o1", TODAY)).toEqual([notitie]);
    expect(filterItems(all, "folder:f1", TODAY, () => ["o1"])).toEqual([notitie]);
    expect(filterItems(all, "todo", TODAY)).toEqual([todo]);
    expect(dueState("2026-11-30", TODAY)).toBe("overdue");
    expect(dueState("2026-12-07", TODAY)).toBe("week");
    expect(dueState("2026-12-08", TODAY)).toBe("later");
    expect(dayLabel("2026-12-02", TODAY)).toBe("Morgen");
    expect(dayLabel("2026-12-04", TODAY)).toBe("vr 4 dec");
    expect(dayLabel("2027-01-04", TODAY)).toBe("ma 4 jan 2027");
    const cols = dueColumns(all.filter((i) => i.kind === "task"), TODAY);
    expect(Object.fromEntries(cols.map((c) => [c.key, c.items.length]))).toEqual({ overdue: 1, today: 2, week: 1, later: 1, none: 0, done: 1 });
  });

  it("het schema bewaart type, map en weergave van lijsten, en de mappen", () => {
    const schema = {
      properties: [{ id: "p1", name: "Lijst", type: "select", folders: [{ id: "f1", name: "Werk" }], options: [{ id: "o1", name: "Social", color: "pink", kind: "task", folder: "f1", view: "board" }] }],
      views: [{ id: "v1", name: "TickTick", type: "ticktick", filters: [], sorts: [] }],
    };
    const parsed = dbSchemaSchema.parse(schema);
    expect(parsed.properties[0].folders).toEqual([{ id: "f1", name: "Werk" }]);
    expect(parsed.properties[0].options?.[0]).toMatchObject({ kind: "task", folder: "f1", view: "board" });
  });
});

describe("notities en taken: server, API en MCP", () => {
  const stamp = Date.now();
  let noa: CurrentUser;
  beforeAll(async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `nt-noa-${stamp}@test.local`, name: "Noa" });
    noa = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  });

  it("mappen, takenlijsten, deadlines en afvinken; Vandaag toont ook je To Do", async () => {
    const notes = await notesDatabaseFor(noa);
    await manageNoteLists(noa, { action: "create_folder", name: "Stage" });
    await manageNoteLists(noa, { action: "create_list", name: "Social", type: "task", color: "pink", folder: "Stage", view: "board" });
    await expect(manageNoteLists(noa, { action: "create_list", name: "Social" })).rejects.toBeInstanceOf(AccessError);
    await expect(manageNoteLists(noa, { action: "create_list", name: "X", folder: "Bestaat niet" })).rejects.toBeInstanceOf(AccessError);

    // Een taak met deadline maakt de velden Deadline en Klaar aan.
    const reel = await addNote(noa, { title: "Reel monteren", list: "Social", deadline: "2026-12-01" });
    const schema = (await getDatabase(noa, notes)).schema;
    expect(schema.properties.map((p) => p.name)).toEqual(expect.arrayContaining(["Deadline", "Klaar"]));
    const idee = await addNote(noa, { title: "Idee voor winteractie", markdown: "Sneeuwpop van trampolines", pinned: true });

    // Een taak in je To Do, ook met deadline.
    const todoId = (await todoDatabaseFor(noa))!;
    const todoDb = await getDatabase(noa, todoId);
    const bellen = await addNote(noa, { title: "Box bellen", list: todoDb.title, deadline: "2026-11-30" });

    const vandaag = await listNotes(noa, { list: "Vandaag" });
    // Hangt af van de echte datum: alles met een deadline tot en met vandaag.
    expect(vandaag.notes.map((n) => n.id)).toEqual(expect.arrayContaining([reel.id, bellen.id]));
    expect(vandaag.notes.find((n) => n.id === bellen.id)?.list).toBe(todoDb.title);
    const all = await listNotes(noa);
    expect(all.folders).toEqual([{ name: "Stage", lists: ["Social"] }]);
    expect(all.lists.find((l) => l.name === "Social")).toMatchObject({ type: "task", color: "pink", folder: "Stage", count: 1 });
    expect(all.notes[0].id).toBe(idee.id); // vastgezet eerst
    expect(all.notes.find((n) => n.id === idee.id)).toMatchObject({ type: "note", preview: "Sneeuwpop van trampolines" });
    expect((await listNotes(noa, { list: "Stage" })).notes.map((n) => n.id)).toEqual([reel.id]);

    // Afvinken: uit de lijst, in Voltooid. Ook in de To Do (via de status).
    await updateNote(noa, { id: reel.id, done: true });
    await updateNote(noa, { id: bellen.id, done: true, deadline: null });
    const voltooid = await listNotes(noa, { list: "Voltooid" });
    expect(voltooid.notes.map((n) => n.id).sort()).toEqual([reel.id, bellen.id].sort());
    expect(voltooid.notes.find((n) => n.id === bellen.id)?.deadline).toBeNull();
    await expect(updateNote(noa, { id: bellen.id, pinned: true })).rejects.toBeInstanceOf(AccessError);

    // Verplaatsen naar Postvak In en lijst verwijderen.
    await updateNote(noa, { id: reel.id, list: null, done: false });
    expect((await listNotes(noa, { list: "Postvak In" })).notes.map((n) => n.id)).toContain(reel.id);
    await manageNoteLists(noa, { action: "delete_folder", name: "Stage" });
    expect((await listNotes(noa)).lists.find((l) => l.name === "Social")?.folder).toBeNull();

    // Alles ook via de MCP, met dezelfde rechtencontrole.
    const viaTool = (await runTool(noa, "add_note", { title: "Via MCP", list: "Social", deadline: "2026-12-24T10:00" })) as { id: string };
    const row = await getDatabase(noa, notes).then((d) => d.rows.find((r) => r.id === viaTool.id));
    expect(row).toBeTruthy();
    await expect(runTool(noa, "add_note", { title: "Fout", deadline: "24 december" })).rejects.toThrow();
    const sam = await upsertUserFromLogin({ entraOid: null, email: `nt-sam-${stamp}@test.local`, name: "Sam" });
    await expect(updateNote({ id: sam.id, isAdmin: false, active: true, name: "Sam", email: sam.email }, { id: viaTool.id, done: true })).rejects.toBeInstanceOf(AccessError);
    await createRow(noa, notes, { title: "Gewone rij" });
  });
});
