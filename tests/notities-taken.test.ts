import { beforeAll, describe, expect, it } from "vitest";
import { alsBestaandAccount } from "./bestaand-account";
import { AccessError, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createRow, getDatabase } from "@/lib/databases";
import { dbSchemaSchema } from "@/lib/db-validation";
import {
  dayLabel,
  dueColumns,
  dueState,
  filterItems,
  noteCounts,
  SMART_LISTS,
  formatRepeat,
  nextDue,
  parseQuickAdd,
  parseQuickRepeat,
  parseRepeat,
  priorityOf,
  priorityValue,
  reminderAt,
  reminderPresets,
  repeatLabel,
  anchoredRepeat,
  repeatAnchor,
  sameRepeat,
  type NoteItem,
  type Repeat,
  moveFolder,
  moveListOption,
  stepListOption,
} from "@/lib/notes-model";
import { localParts } from "@/lib/automation-model";
import { runReminders as runNoteReminders } from "@/lib/reminders";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { addNote, assignedItems, completeNote, listNotes, manageNoteLists, notesDatabaseFor, todoDatabaseFor, undoCompleteNote, updateNote } from "@/lib/notes";
import { notesItems, KIND_BEHAVIOUR } from "@/lib/notes-model";
import { noteListProperty, notesViewOf } from "@/lib/db-model";
import { createDatabase } from "@/lib/databases";
import { ensurePrivateSpace } from "@/lib/access";
import { users } from "@/db/schema";

/** Een werkplek van vóór 1.28 nabootsen: een eigen To Do (en eventueel Kalender en taken). */
async function legacyWorkplace(u: CurrentUser, opts: { calendar?: boolean } = {}) {
  const space = await ensurePrivateSpace(u);
  const todo = await createDatabase(u, { spaceId: space.id }, { title: "To Do", template: "todo" });
  await db.update(users).set({ todoPageId: todo.id }).where(eq(users.id, u.id));
  const calendar = opts.calendar ? await createDatabase(u, { spaceId: space.id }, { title: "Kalender en taken", template: "taken" }) : null;
  return { todo: todo.id, calendar: calendar?.id ?? null };
}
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
  priority: 0,
  reminder: null,
  repeat: null,
  ...over,
});

describe("notities en taken: model", () => {
  it("telt elke slimme lijst als de zichtbare open regels, ook rond de jaargrens", () => {
    const bronnen = ["notes", "todo", "assigned", "shared"] as const;
    const dagen = [null, "2026-12-30", "2026-12-31T23:59", "2027-01-01", "2027-01-06", "2027-01-07"];
    const items = Array.from({ length: 240 }, (_, n) => item({
      id: String(n), source: bronnen[n % bronnen.length], kind: n % 5 === 0 ? "note" : "task",
      listId: n % 3 ? null : "a", due: dagen[n % dagen.length], parentId: n % 7 ? undefined : String(n - 1),
      done: n % 13 === 0, pinned: n % 2 === 0, sharedWith: n % 9 === 0 ? ["Kim"] : undefined,
    }));
    for (const day of ["2026-12-31", "2027-01-01"]) {
      const counts = noteCounts(items, day, [{ id: "a" }]);
      for (const { key } of SMART_LISTS) {
        expect(counts[key]).toBe(key === "done" ? 0 : filterItems(items, key, day).length);
      }
    }
  });

  it("herkent datums bij snel toevoegen, zoals TickTick", () => {
    expect(parseQuickAdd("Bellen met Box morgen", TODAY)).toEqual({ title: "Bellen met Box", day: "2026-12-02" });
    expect(parseQuickAdd("Vandaag posten", TODAY)).toEqual({ title: "posten", day: TODAY });
    expect(parseQuickAdd("Verslag overmorgen af", TODAY)).toEqual({ title: "Verslag af", day: "2026-12-03" });
    expect(parseQuickAdd("Weekplanning op vr", TODAY)).toEqual({ title: "Weekplanning", day: "2026-12-04" });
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

  it("telt labels en mappen per losse notitie en neemt subtaken met een deadline mee in Vandaag", () => {
    const items = [
      item({ id: "hoofd", listId: "a", labels: ["x", "x", "y"], sharedWith: ["Kim"] }),
      item({ listId: "b", labels: ["x"], parentId: "hoofd", kind: "task", due: TODAY }),
      item({ listId: "b", labels: ["x"], parentId: "weg", kind: "task", pinned: true }),
      item({ listId: "a", labels: ["x"], kind: "task", done: true }),
      item({ source: "todo", listId: "todo", kind: "task", due: "2026-12-03" }),
      item({ source: "assigned", kind: "task" }),
    ];
    const counts = noteCounts(items, TODAY, [{ id: "a", folder: "f" }, { id: "b", folder: "f" }]);
    expect(counts).toMatchObject({
      all: 4, today: 1, week: 2, pinned: 1, done: 0, shared: 1, assigned: 1, todo: 1,
      "list:a": 1, "list:b": 1, "folder:f": 2, "label:x": 2, "label:y": 1,
    });
    for (const key of ["today", "week", "all", "shared", "assigned", "pinned", "label:x", "label:y", "folder:f"]) {
      expect(counts[key]).toBe(filterItems(items, key, TODAY, () => ["a", "b"]).length);
    }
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

  it("notitie- en takenlijsten: Vandaag alleen taken, afgevinkt blijft een taak, en elk type zijn eigen gedrag", () => {
    // Een notitie met een datum (van vroeger) blijft in zijn lijst, maar staat niet in Vandaag: afvinken kan niet.
    const notitieMetDatum = item({ kind: "note", due: TODAY, listId: "o1" });
    const taak = item({ kind: "task", due: TODAY, listId: "o2" });
    expect(filterItems([notitieMetDatum, taak], "today", TODAY)).toEqual([taak]);
    expect(filterItems([notitieMetDatum, taak], "week", TODAY)).toEqual([taak]);
    expect(filterItems([notitieMetDatum, taak], "list:o1", TODAY)).toEqual([notitieMetDatum]);
    expect(KIND_BEHAVIOUR.task).toMatchObject({ sort: "due", quickAddOpens: false });
    expect(KIND_BEHAVIOUR.note).toMatchObject({ sort: "updated", quickAddOpens: true });
  });

  it("prioriteit en herinnering: !hoog bij snel toevoegen, keuzes van het veld, snelle herinneringen", () => {
    expect(parseQuickAdd("Reel posten !hoog morgen", TODAY)).toEqual({ title: "Reel posten", day: "2026-12-02", priority: 3 });
    expect(parseQuickAdd("Idee morgen !l", TODAY, { dates: false })).toEqual({ title: "Idee morgen", day: null, priority: 1 });
    expect(parseQuickAdd("Offerte !2", TODAY)).toEqual({ title: "Offerte", day: null, priority: 2 });
    expect(parseQuickAdd("!hoog", TODAY)).toEqual({ title: "!hoog", day: null });
    expect(parseQuickAdd("Wauw!hoog", TODAY)).toEqual({ title: "Wauw!hoog", day: null });
    const prop = { id: "p", name: "Prioriteit", type: "select" as const, options: [{ id: "a", name: "Hoog", color: "red" as const }, { id: "b", name: "Middel", color: "orange" as const }, { id: "c", name: "Laag", color: "blue" as const }] };
    expect(priorityOf(prop, "a")).toBe(3);
    expect(priorityOf(prop, "c")).toBe(1);
    expect(priorityOf(prop, null)).toBe(0);
    expect(priorityValue(prop, 2)).toBe("b");
    expect(priorityValue(prop, 0)).toBeNull();
    // Hernoemde keuzes: op volgorde.
    const renamed = { ...prop, options: prop.options.map((o, i) => ({ ...o, name: ["Urgent", "Normaal", "Ooit"][i] })) };
    expect(priorityOf(renamed, "b")).toBe(2);
    expect(reminderAt("2026-12-03")).toBe("2026-12-03T09:00");
    // "1 dag van tevoren" en "Morgen" vallen hier samen: maar één keer.
    expect(reminderPresets("2026-12-03T14:30", TODAY).map((p) => p.value)).toEqual(["2026-12-03T14:30", "2026-12-03T13:30", "2026-12-02T09:00"]);
    expect(reminderPresets("2026-12-10", TODAY).map((p) => p.value)).toEqual(["2026-12-10T09:00", "2026-12-09T09:00", "2026-12-02T09:00"]);
    expect(reminderPresets(null, TODAY)).toEqual([{ label: "Morgen (09:00)", value: "2026-12-02T09:00" }]);
  });

  it("herhalingen: regel lezen en schrijven, volgende keer uitrekenen, tekst en snel toevoegen", () => {
    const weekly = parseRepeat("FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TH")!;
    expect(weekly).toEqual({ freq: "weekly", interval: 1, days: [1, 4] });
    expect(formatRepeat(weekly)).toBe("FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TH");
    expect(parseRepeat("rrule:freq=daily;from=done")).toEqual({ freq: "daily", interval: 1, fromDone: true });
    expect(parseRepeat("elke dag")).toBeNull();
    expect(parseRepeat("")).toBeNull();

    expect(nextDue("2026-12-01", { freq: "daily", interval: 1 }, TODAY)).toBe("2026-12-02");
    expect(nextDue("2026-12-01", weekly, TODAY)).toBe("2026-12-03"); // di → do
    expect(nextDue("2026-12-03", weekly, TODAY)).toBe("2026-12-07"); // do → ma
    expect(nextDue("2026-11-30", { freq: "weekly", interval: 2, days: [1] }, TODAY)).toBe("2026-12-14");
    expect(nextDue("2026-12-01T09:30", { freq: "weekly", interval: 1 }, TODAY)).toBe("2026-12-08T09:30");
    // De 31e: in november de 30e, en wie te laat afvinkt, komt niet in het verleden uit.
    expect(nextDue("2026-10-31", { freq: "monthly", interval: 1 }, TODAY)).toBe("2026-12-31");
    expect(nextDue("2028-02-29", { freq: "yearly", interval: 1 }, TODAY)).toBe("2029-02-28");
    // Vanaf afvinken: vanaf vandaag, wat de deadline ook was.
    expect(nextDue("2026-11-20", { freq: "daily", interval: 1, fromDone: true }, TODAY)).toBe("2026-12-02");
    // Lang niet afgevinkt: inhalen tot vandaag of later.
    expect(nextDue("2026-11-02", { freq: "weekly", interval: 1 }, TODAY)).toBe("2026-12-07");

    expect(repeatLabel(weekly, null)).toBe("Elke week op ma en do");
    expect(repeatLabel({ freq: "weekly", interval: 1, days: [5, 1, 2, 3, 4] }, null)).toBe("Elke werkdag");
    expect(repeatLabel({ freq: "monthly", interval: 1 }, "2026-12-15")).toBe("Elke maand op de 15e");
    expect(repeatLabel({ freq: "daily", interval: 3, fromDone: true }, null)).toBe("Elke 3 dagen (na afvinken)");
    expect(repeatLabel({ freq: "yearly", interval: 1 }, "2026-12-03")).toBe("Elk jaar op 3 dec");

    expect(parseQuickRepeat("Weekplanning elke maandag", TODAY)).toEqual({ title: "Weekplanning", rule: { freq: "weekly", interval: 1, days: [1] }, day: "2026-12-07" });
    expect(parseQuickRepeat("Standup elke werkdag", TODAY)).toMatchObject({ title: "Standup", day: TODAY });
    expect(parseQuickRepeat("Planten water geven elke 3 dagen", TODAY)).toMatchObject({ title: "Planten water geven", rule: { freq: "daily", interval: 3 } });
    expect(parseQuickRepeat("Huur maandelijks", TODAY)).toMatchObject({ title: "Huur", rule: { freq: "monthly", interval: 1 } });
    expect(parseQuickRepeat("elke dag", TODAY)).toBeNull();
    expect(parseQuickRepeat("Elkeen bellen", TODAY)).toBeNull();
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
    const todoId = (await legacyWorkplace(noa)).todo;
    expect(await todoDatabaseFor(noa)).toBe(todoId);
    const todoDb = await getDatabase(noa, todoId);
    const bellen = await addNote(noa, { title: "Box bellen", list: todoDb.title, deadline: "2026-11-30" });

    const vandaag = await listNotes(noa, { list: "Vandaag" });
    // Hangt af van de echte datum: alles met een deadline tot en met vandaag.
    expect(vandaag.notes.map((n) => n.id)).toEqual(expect.arrayContaining([reel.id, bellen.id]));
    expect(vandaag.notes.find((n) => n.id === bellen.id)?.list).toBe(todoDb.title);
    const all = await listNotes(noa);
    expect(all.folders).toEqual([{ name: "Stage", lists: ["Social"] }]);
    expect(all.lists.find((l) => l.name === "Social")).toMatchObject({ type: "task", color: "pink", folder: "Stage", count: 1 });
    const first = await listNotes(noa, { limit: 1 });
    expect(first.notes).toEqual(all.notes.slice(0, 1));
    expect(first.total).toBe(all.total);
    expect(first.lists).toEqual(all.lists);
    expect((await listNotes(noa, { query: "TRAMPOLINES", limit: 1 })).notes)
      .toEqual([{ ...first.notes[0], fragment: "Sneeuwpop van trampolines" }]);
    expect(all.notes[0].id).toBe(idee.id); // vastgezet eerst
    expect(all.notes.find((n) => n.id === idee.id)).toMatchObject({ type: "note", preview: "Sneeuwpop van trampolines" });
    expect((await listNotes(noa, { list: "Stage" })).notes.map((n) => n.id)).toEqual([reel.id]);

    // Afvinken: uit de lijst, in Voltooid. Ook in de To Do (via de status).
    await updateNote(noa, { id: reel.id, done: true });
    await updateNote(noa, { id: bellen.id, done: true, deadline: null });
    const voltooid = await listNotes(noa, { list: "Voltooid" });
    expect(voltooid.notes.map((n) => n.id).sort()).toEqual([reel.id, bellen.id].sort());
    expect(voltooid.notes.find((n) => n.id === bellen.id)?.deadline).toBeNull();
    // Sinds V7 is de oude To Do een gewone takenlijst in je Notities: ook vastzetten werkt.
    expect(await todoDatabaseFor(noa)).toBeNull();
    await updateNote(noa, { id: bellen.id, pinned: true });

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

  it("combineert nieuwe velden bij het herhalen van een gewone notitie en bewaart de eerste deadline", async () => {
    const me = await upsertUserFromLogin({ entraOid: null, email: `nt-velden-${stamp}@test.local`, name: "Taken" });
    const { id } = await addNote(me, { title: "Rondgang" });
    const today = localParts(new Date()).day;
    await updateNote(me, { id, priority: "hoog", repeat: "FREQ=DAILY", pinned: true, labels: ["Huis"] });
    expect((await listNotes(me)).notes.find(n => n.id === id)).toMatchObject({
      deadline: today, priority: "hoog", pinned: true, labels: ["Huis"], repeat: { label: "Elke dag" },
    });
    const { next } = await completeNote(me, id);
    expect(next).toBe(nextDue(today, parseRepeat("FREQ=DAILY")!, today));
    await updateNote(me, { id, repeat: "FREQ=WEEKLY", labels: [], priority: "middel" });
    expect((await listNotes(me)).notes.find(n => n.id === id)).toMatchObject({ deadline: next, priority: "middel", pinned: true });
    const { schema } = await getDatabase(me, await notesDatabaseFor(me));
    const names = schema.properties.map(p => p.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("prioriteit en herinnering via de MCP, en de herinnering komt één keer als melding", async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `nt-rem-${stamp}@test.local`, name: "Rem" });
    const rem: CurrentUser = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    const now = new Date("2026-12-01T09:30:00Z"); // 10:30 in Nederland
    const a = (await runTool(rem, "add_note", { title: "Offerte sturen", deadline: "2026-12-01T12:00", priority: "hoog", reminder: "2026-12-01T10:15" })) as { id: string };
    const b = await addNote(rem, { title: "Later", reminder: "2026-12-01T11:00" });
    const c = await addNote(rem, { title: "Al klaar", reminder: "2026-12-01T10:00" });
    await updateNote(rem, { id: c.id, done: true });
    const todo = await getDatabase(rem, (await legacyWorkplace(rem)).todo);
    const d = await addNote(rem, { title: "To Do met herinnering", list: todo.title, reminder: "2026-12-01", priority: "laag" });

    const list = await listNotes(rem);
    expect(list.notes.find((n) => n.id === a.id)).toMatchObject({ priority: "hoog", reminder: "2026-12-01T10:15", deadline: "2026-12-01T12:00" });
    expect(list.notes.find((n) => n.id === d.id)).toMatchObject({ priority: "laag", list: todo.title });

    await runNoteReminders(now, { send: null });
    await runNoteReminders(now, { send: null }); // tweede keer: niets dubbel
    const mine = await db.select().from(notifications).where(and(eq(notifications.userId, rem.id), eq(notifications.kind, "reminder")));
    expect(mine.map((n) => n.pageId).sort()).toEqual([a.id, d.id].sort()); // niet: later, en niet: al klaar
    expect(mine.find((n) => n.pageId === a.id)?.details).toMatchObject({ when: "set", at: "2026-12-01T10:15", note: true });

    // Verzet = opnieuw; weghalen = niets meer.
    await updateNote(rem, { id: b.id, reminder: "2026-12-01T10:20" });
    await runNoteReminders(now, { send: null });
    expect((await db.select().from(notifications).where(and(eq(notifications.userId, rem.id), eq(notifications.pageId, b.id)))).length).toBe(1);
    await updateNote(rem, { id: a.id, reminder: null, priority: "geen" });
    expect((await listNotes(rem)).notes.find((n) => n.id === a.id)).toMatchObject({ priority: "geen", reminder: null });
  });

  it("herhalende taken afvinken: deadline en herinnering schuiven door, afgevinkt exemplaar in Voltooid; ook in je To Do", async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `nt-herh-${stamp}@test.local`, name: "Herh" });
    const me: CurrentUser = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    const today = localParts(new Date()).day;
    const rule = "FREQ=WEEKLY;INTERVAL=1";
    const t = (await runTool(me, "add_note", { title: "Weekrapport", deadline: `${today}T16:00`, reminder: `${today}T15:00`, repeat: rule, priority: "middel" })) as { id: string };
    await expect(runTool(me, "add_note", { title: "Fout", repeat: "elke dag" })).rejects.toThrow(/herhaling/i);
    // Zonder deadline begint een herhaling vandaag.
    const zonder = await addNote(me, { title: "Elke dag", repeat: "FREQ=DAILY" });
    expect((await listNotes(me)).notes.find((n) => n.id === zonder.id)).toMatchObject({ deadline: today, repeat: { label: "Elke dag" } });

    const r = (await runTool(me, "update_note", { id: t.id, done: true })) as { next: string };
    const expected = nextDue(`${today}T16:00`, parseRepeat(rule)!, today);
    expect(r.next).toBe(expected);
    const after = await listNotes(me);
    const open = after.notes.find((n) => n.id === t.id)!;
    expect(open).toMatchObject({ done: false, deadline: expected, priority: "middel", repeat: { rule } });
    expect(open.reminder).toBe(`${expected.slice(0, 10)}T15:00`);
    const voltooid = (await listNotes(me, { list: "Voltooid" })).notes;
    expect(voltooid).toHaveLength(1);
    expect(voltooid[0]).toMatchObject({ title: "Weekrapport", done: true, deadline: `${today}T16:00`, repeat: null, reminder: null, priority: "middel" });

    // Niet meer herhalen: dan gewoon afvinken.
    await updateNote(me, { id: t.id, repeat: null });
    await updateNote(me, { id: t.id, done: true });
    expect((await listNotes(me, { list: "Voltooid" })).notes).toHaveLength(2);

    // To Do: herhaling via de status.
    const todo = await getDatabase(me, (await legacyWorkplace(me)).todo);
    const w = await addNote(me, { title: "Weekplanning", list: todo.title, deadline: today, repeat: "FREQ=DAILY" });
    await updateNote(me, { id: w.id, done: true });
    const lists = await listNotes(me, { list: todo.title });
    expect(lists.notes.find((n) => n.id === w.id)).toMatchObject({ done: false, deadline: nextDue(today, { freq: "daily", interval: 1 }, today) });
    expect((await listNotes(me, { list: "Voltooid" })).notes.filter((n) => n.title === "Weekplanning")).toHaveLength(1);
  });

  it("afvinken terugdraaien: gewoon, herhalend en in je To Do; en een takenlijst die notitielijst wordt", async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `nt-undo-${stamp}@test.local`, name: "Undo" });
    const me: CurrentUser = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    const today = localParts(new Date()).day;
    await manageNoteLists(me, { action: "create_list", name: "Werk", type: "task" });

    // Gewoon: weer open.
    const a = await addNote(me, { title: "Mail sturen", list: "Werk", deadline: today });
    const ra = await completeNote(me, a.id);
    expect(ra.next).toBeNull();
    await undoCompleteNote(me, a.id, ra.undo);
    expect((await listNotes(me, { list: "Werk" })).notes.find((n) => n.id === a.id)).toMatchObject({ done: false });

    // Herhalend: deadline en herinnering terug, het afgevinkte exemplaar weg.
    const b = await addNote(me, { title: "Weekrapport", list: "Werk", deadline: `${today}T16:00`, reminder: `${today}T15:00`, repeat: "FREQ=WEEKLY" });
    const rb = await completeNote(me, b.id);
    expect(rb.next).not.toBeNull();
    expect((await listNotes(me, { list: "Voltooid" })).notes.filter((n) => n.title === "Weekrapport")).toHaveLength(1);
    await undoCompleteNote(me, b.id, { ...rb.undo, due: rb.undo.due?.slice(0, 16) ?? null, reminder: rb.undo.reminder?.slice(0, 16) ?? null });
    expect((await listNotes(me, { list: "Voltooid" })).notes.filter((n) => n.title === "Weekrapport")).toHaveLength(0);
    expect((await listNotes(me, { list: "Werk" })).notes.find((n) => n.id === b.id)).toMatchObject({ done: false, deadline: `${today}T16:00`, reminder: `${today}T15:00` });
    // Een andere rij kan zo niet worden weggegooid.
    const ander = await addNote(me, { title: "Niet weggooien", list: "Werk" });
    await undoCompleteNote(me, b.id, { copyId: ander.id });
    expect((await listNotes(me, { list: "Werk" })).notes.some((n) => n.id === ander.id)).toBe(true);

    // To Do: de status van ervoor komt terug.
    const todo = await getDatabase(me, (await legacyWorkplace(me)).todo);
    const c = await addNote(me, { title: "Bellen", list: todo.title });
    const rc = await completeNote(me, c.id);
    expect(rc.undo.status).toBeTruthy();
    await undoCompleteNote(me, c.id, rc.undo);
    expect((await listNotes(me, { list: todo.title })).notes.find((n) => n.id === c.id)).toMatchObject({ done: false });

    // Takenlijst wordt notitielijst: open taken worden notities, afgevinkte blijven voltooide taken (en komen niet terug).
    await completeNote(me, a.id);
    await manageNoteLists(me, { action: "update_list", name: "Werk", type: "note" });
    const notes = await notesDatabaseFor(me);
    const data = await getDatabase(me, notes);
    const items = notesItems(data.schema, notesViewOf(data.schema), data.rows);
    const werk = noteListProperty(data.schema, notesViewOf(data.schema))!.options!.find((o) => o.name === "Werk")!;
    expect(items.find((i) => i.id === a.id)).toMatchObject({ kind: "task", done: true });
    expect(items.find((i) => i.id === ander.id)).toMatchObject({ kind: "note", listId: werk.id });
    expect((await listNotes(me, { list: "Werk" })).notes.find((n) => n.id === a.id)).toMatchObject({ type: "task", done: true });
    expect((await listNotes(me)).notes.some((n) => n.id === a.id)).toBe(false);
  });

  it("één plek: Kalender en taken als lijst, toegewezen taken van een gedeelde database, en de instelling om die te verbergen", async () => {
    const { sharePage } = await import("@/lib/access");
    const { createRow, updateRow, myTasks } = await import("@/lib/databases");
    const { setSettings } = await import("@/lib/settings");
    const u = await upsertUserFromLogin({ entraOid: null, email: `nt-een-${stamp}@test.local`, name: "Een" });
    await alsBestaandAccount(u.id);
    const me: CurrentUser = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    const today = localParts(new Date()).day;

    // Oude werkplek met Kalender en taken (gevonden op naam): een lijst, en wat vandaag moet staat in Vandaag.
    const legacy = await legacyWorkplace(me, { calendar: true });
    const cal = await getDatabase(me, legacy.calendar!);
    const calDate = cal.schema.properties.find((p) => p.type === "date")!;
    const shoot = await createRow(me, legacy.calendar!, { title: "Fotoshoot", props: { [calDate.id]: { start: today } } });
    const first = await listNotes(me);
    expect(first.calendarDatabaseId).toBe(legacy.calendar);
    expect(first.lists.map((l) => l.name)).toEqual(expect.arrayContaining(["To Do", "Kalender en taken"]));
    expect((await listNotes(me, { list: "Vandaag" })).notes.find((n) => n.id === shoot.id)?.list).toBe("Kalender en taken");

    // Een collega zet me op een taak in haar gedeelde database.
    const c = await upsertUserFromLogin({ entraOid: null, email: `nt-collega-${stamp}@test.local`, name: "Collega" });
    const collega: CurrentUser = { id: c.id, isAdmin: c.isAdmin, active: c.active, name: c.name, email: c.email };
    const team = await createDatabase(collega, { spaceId: (await ensurePrivateSpace(collega)).id }, { title: "Campagne", template: "taken" });
    const teamDb = await getDatabase(collega, team.id);
    const wie = teamDb.schema.properties.find((p) => p.type === "person")!;
    const datum = teamDb.schema.properties.find((p) => p.type === "date")!;
    const status = teamDb.schema.properties.find((p) => p.type === "status")!;
    const job = await createRow(collega, team.id, { title: "Banner maken", props: { [wie.id]: [me.id], [datum.id]: { start: today } } });
    await sharePage(collega, team.id, me.id, "edit");

    const original = (await getDatabase(collega, team.id)).rows.find(r => r.id === job.id)!;
    const assignments = await assignedItems(me);
    expect(assignments[0]).toMatchObject({ id: job.id, createdAt: original.createdAt, updatedAt: original.updatedAt });
    expect(await assignedItems(me)).toEqual(assignments);
    const vandaag = await listNotes(me, { list: "Vandaag" });
    expect(vandaag.notes.find((n) => n.id === job.id)).toMatchObject({ assigned: true, list: "Campagne" });
    expect((await listNotes(me, { list: "Toegewezen aan mij" })).notes.map((n) => n.id)).toEqual([job.id]);
    expect((await myTasks(me)).find((t) => t.id === job.id)?.source).toBe("assigned");
    // Op het bord van het team komen geen velden van ons bij.
    await expect(updateNote(me, { id: job.id, priority: "hoog" })).rejects.toBeInstanceOf(AccessError);
    // Afvinken hier = status Klaar op het bord.
    await updateNote(me, { id: job.id, done: true });
    const after = (await getDatabase(collega, team.id)).rows.find((r) => r.id === job.id)!;
    expect(status.options!.find((o) => o.id === after.props[status.id])?.group).toBe("done");
    expect((await listNotes(me, { list: "Toegewezen aan mij" })).notes).toHaveLength(0);

    // Instelling uit (#43): alleen Notities & taken verandert. Mijn werk, my_tasks en deadlinemeldingen blijven gelijk.
    const job2 = await createRow(collega, team.id, { title: "Copy schrijven", props: { [wie.id]: [me.id] } });
    expect((await listNotes(me)).notes.some((n) => n.id === job2.id)).toBe(true);
    const { addTodoForItem } = await import("@/lib/notes");
    const eigen = await addTodoForItem(me, job2.id, "Eerste versie typen", null);
    const met = await myTasks(me);
    expect(met.some((t) => t.id === job2.id)).toBe(true);
    await setSettings(me, { showAssigned: false });
    const uit = await listNotes(me);
    expect(uit.notes.some((n) => n.id === job2.id)).toBe(false);
    // Je eigen to-do bij een item blijft wel staan.
    expect(uit.notes.some((n) => n.id === eigen.id)).toBe(true);
    await expect(listNotes(me, { list: "Toegewezen aan mij" })).rejects.toBeInstanceOf(AccessError);
    expect(await myTasks(me)).toEqual(met);
    const { runReminders } = await import("@/lib/digest");
    const { listNotifications } = await import("@/lib/notifications");
    const job3 = await createRow(collega, team.id, { title: "Vandaag af", props: { [wie.id]: [me.id], [datum.id]: { start: today } } });
    await runReminders(new Date(`${today}T09:00:00Z`), { send: async () => {} });
    expect((await listNotifications(me)).some((n) => n.kind === "reminder" && n.pageId === job3.id)).toBe(true);
    await runTool(me, "update_settings", { showAssigned: true });
    expect((await listNotes(me)).notes.some((n) => n.id === job2.id)).toBe(true);
    await updateRow(collega, job2.id, { title: "Copy schrijven (v2)" });
  });

  it("voegt een snelle taak in een oudere werkplek toe aan To Do en laat de kalender apart", async () => {
    const me = await upsertUserFromLogin({ entraOid: null, email: `nt-oud-${stamp}@test.local`, name: "To Do" });
    const { todo, calendar } = await legacyWorkplace(me, { calendar: true });
    await runTool(me, "add_task", { title: "Boodschappen", day: "2030-01-02" });
    await addNote(me, { title: "Afspraak", list: "Kalender en taken", deadline: "2030-01-03" });
    expect((await getDatabase(me, todo)).rows.map(r => r.title)).toEqual(["Boodschappen"]);
    expect((await getDatabase(me, calendar!)).rows.map(r => r.title)).toEqual(["Afspraak"]);
  });

  it("nieuwe werkplek zonder To Do: add_task, my_tasks, complete_task en reschedule_task werken met Notities & taken", async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `nt-nieuw28-${stamp}@test.local`, name: "Nieuw" });
    const me: CurrentUser = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    const today = localParts(new Date()).day;
    expect(await todoDatabaseFor(me)).toBeNull();
    await runTool(me, "add_task", { title: "Weekplanning maken", day: today });
    const notes = await listNotes(me, { list: "To-do" });
    const task = notes.notes.find((n) => n.title === "Weekplanning maken")!;
    expect(task).toMatchObject({ type: "task", list: "To-do", deadline: today, done: false });
    const mine = (await runTool(me, "my_tasks", {})) as { id: string; source: string; day: string | null }[];
    expect(mine.find((t) => t.id === task.id)).toMatchObject({ source: "notes", day: today });
    // Een gewone notitie is geen taak.
    const idee = await addNote(me, { title: "Idee", list: "Algemeen" });
    expect(mine.some((t) => t.id === idee.id)).toBe(false);
    await runTool(me, "reschedule_task", { rowId: task.id, day: "2027-01-04" });
    expect((await listNotes(me, { list: "To-do" })).notes.find((n) => n.id === task.id)?.deadline).toBe("2027-01-04");
    await runTool(me, "complete_task", { rowId: task.id });
    expect((await runTool(me, "my_tasks", {}) as { id: string }[]).some((t) => t.id === task.id)).toBe(false);
    expect((await listNotes(me, { list: "Voltooid" })).notes.map((n) => n.id)).toContain(task.id);
  });
});

describe("Kalender en taken, en borden met een vinkje Klaar (bugcheck groep A)", () => {
  const stampA = Date.now();
  async function person(name: string): Promise<CurrentUser> {
    const u = await upsertUserFromLogin({ entraOid: null, email: `nt-a-${name}-${stampA}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  }
  async function teamDb(owner: CurrentUser, opts: { status: boolean }) {
    const { saveSchema } = await import("@/lib/databases");
    const { newId } = await import("@/lib/db-model");
    const team = await createDatabase(owner, { spaceId: (await ensurePrivateSpace(owner)).id }, { title: "Campagne", template: "taken" });
    const s0 = (await getDatabase(owner, team.id)).schema;
    const props = [...s0.properties.filter((p) => opts.status || p.type !== "status"), { id: newId("p"), name: "Klaar", type: "checkbox" as const }];
    const s1 = await saveSchema(owner, team.id, { ...s0, properties: props, views: s0.views.map((v) => ({ ...v, visible: v.visible?.filter((id) => props.some((p) => p.id === id)) })) }, s0);
    return { id: team.id, schema: s1 };
  }

  it("een herinnering op een taak in Kalender en taken komt ook", async () => {
    const { saveSchema } = await import("@/lib/databases");
    const { newId } = await import("@/lib/db-model");
    const me = await person("kal");
    const legacy = await legacyWorkplace(me, { calendar: true });
    await db.update(users).set({ calendarPageId: legacy.calendar }).where(eq(users.id, me.id));
    const schema = (await getDatabase(me, legacy.calendar!)).schema;
    void saveSchema;
    void newId;
    void schema;
    const row = await createRow(me, legacy.calendar!, { title: "Fotoshoot", props: {} });
    await updateNote(me, { id: row.id, reminder: "2026-12-02T09:00" });
    // 09:00 Nederlandse tijd = 08:00 UTC; één melding, ook als hij een minuut later nog eens draait.
    await runNoteReminders(new Date("2026-12-02T08:01:00Z"), { send: null });
    await runNoteReminders(new Date("2026-12-02T08:02:00Z"), { send: null });
    const sent = await db.select().from(notifications).where(and(eq(notifications.userId, me.id), eq(notifications.pageId, row.id)));
    expect(sent).toHaveLength(1);
  });

  it("bord met status én vinkje Klaar: afvinken zet de status op Klaar; prioriteit kan niet en er komt geen veld bij", async () => {
    const { sharePage } = await import("@/lib/access");
    const { setSettings } = await import("@/lib/settings");
    const collega = await person("eigenaar");
    const me = await person("toegewezen");
    await setSettings(me, { showAssigned: true });
    const team = await teamDb(collega, { status: true });
    const wie = team.schema.properties.find((p) => p.type === "person")!;
    const status = team.schema.properties.find((p) => p.type === "status")!;
    const job = await createRow(collega, team.id, { title: "Banner", props: { [wie.id]: [me.id] } });
    await sharePage(collega, team.id, me.id, "full");

    await expect(updateNote(me, { id: job.id, priority: "hoog" })).rejects.toBeInstanceOf(AccessError);
    // Een herinnering mag wel (R8): die is persoonlijk en komt niet als veld op het bord.
    await runTool(me, "update_note", { id: job.id, reminder: "2026-12-03T09:00" });
    expect((await getDatabase(collega, team.id)).schema.properties.map((p) => p.name)).not.toEqual(expect.arrayContaining(["Prioriteit"]));
    expect((await getDatabase(collega, team.id)).schema.properties.some((p) => ["Prioriteit", "Herinnering", "Deadline"].includes(p.name))).toBe(false);

    const r = await completeNote(me, job.id);
    const after = (await getDatabase(collega, team.id)).rows.find((x) => x.id === job.id)!;
    expect(status.options!.find((o) => o.id === after.props[status.id])?.group).toBe("done");
    expect((await listNotes(me, { list: "Toegewezen aan mij" })).notes.some((n) => n.id === job.id)).toBe(false);
    // Terugdraaien zet de status van ervoor terug.
    await undoCompleteNote(me, job.id, r.undo);
    expect((await listNotes(me, { list: "Toegewezen aan mij" })).notes.some((n) => n.id === job.id)).toBe(true);
  });

  it("bord zonder status maar met vinkje Klaar: afvinken zet dat vinkje en de taak verdwijnt; terugdraaien zet hem weer open", async () => {
    const { sharePage } = await import("@/lib/access");
    const { setSettings } = await import("@/lib/settings");
    const collega = await person("eigenaar2");
    const me = await person("toegewezen2");
    await setSettings(me, { showAssigned: true });
    const team = await teamDb(collega, { status: false });
    const wie = team.schema.properties.find((p) => p.type === "person")!;
    const klaar = team.schema.properties.find((p) => p.name === "Klaar")!;
    const job = await createRow(collega, team.id, { title: "Copy", props: { [wie.id]: [me.id] } });
    await sharePage(collega, team.id, me.id, "edit");
    expect((await listNotes(me, { list: "Toegewezen aan mij" })).notes.some((n) => n.id === job.id)).toBe(true);

    const r = await completeNote(me, job.id);
    expect((await getDatabase(collega, team.id)).rows.find((x) => x.id === job.id)!.props[klaar.id]).toBe(true);
    expect((await listNotes(me, { list: "Toegewezen aan mij" })).notes.some((n) => n.id === job.id)).toBe(false);
    await undoCompleteNote(me, job.id, r.undo);
    expect((await getDatabase(collega, team.id)).rows.find((x) => x.id === job.id)!.props[klaar.id]).toBe(false);
    expect((await getDatabase(collega, team.id)).schema.properties.length).toBe(team.schema.properties.length);
  });
});

describe("herhalen per maand en vanaf afvinken (bugcheck groep B)", () => {
  it("elke maand op de 31e blijft op de 31e, ook na februari; het ankerpunt staat in de regel", () => {
    const rule: Repeat = { freq: "monthly", interval: 1 };
    const anchored = anchoredRepeat("2027-01-31", rule, TODAY);
    expect(formatRepeat(anchored)).toBe("FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=31");
    expect(parseRepeat(formatRepeat(anchored))).toEqual({ freq: "monthly", interval: 1, monthDay: 31 });
    const feb = nextDue("2027-01-31", anchored, TODAY);
    expect(feb).toBe("2027-02-28");
    expect(repeatLabel(anchored, feb)).toBe("Elke maand op de 31e");
    expect(nextDue(feb, anchored, TODAY)).toBe("2027-03-31");
    // Zelf verzet naar de 15e: dan telt de 15e.
    expect(repeatAnchor("2027-03-15", anchored, TODAY)).toBe(15);
    expect(nextDue("2027-03-15", anchored, TODAY)).toBe("2027-04-15");
    // Jaarlijks op 29 februari: in een gewoon jaar de 28e, daarna weer de 29e.
    const leap = anchoredRepeat("2028-02-29", { freq: "yearly", interval: 1 }, TODAY);
    expect(nextDue("2028-02-29", leap, TODAY)).toBe("2029-02-28");
    expect(nextDue("2032-02-28", { ...leap }, "2031-03-01")).toBe("2033-02-28");
    expect(nextDue("2031-02-28", leap, "2031-01-01")).toBe("2032-02-29");
    // Een snelle keuze telt als gekozen, met of zonder ankerpunt.
    expect(sameRepeat(anchored, { freq: "monthly", interval: 1 })).toBe(true);
  });

  it("vanaf afvinken: een maand (of jaar) na de dag van afvinken; geen vaste dag in de naam", () => {
    const rule = parseRepeat("FREQ=MONTHLY;INTERVAL=1;FROM=DONE")!;
    expect(nextDue("2026-11-05", rule, "2026-11-20")).toBe("2026-12-20");
    expect(nextDue("2026-11-05", { freq: "yearly", interval: 1, fromDone: true }, "2026-11-20")).toBe("2027-11-20");
    expect(anchoredRepeat("2026-11-05", rule, "2026-11-20")).toBe(rule);
    expect(repeatLabel(rule, "2026-11-05")).toBe("Elke maand (na afvinken)");
    expect(formatRepeat({ ...rule, monthDay: 5 })).toBe("FREQ=MONTHLY;INTERVAL=1;FROM=DONE");
  });

  it("op de server: drie keer afvinken van een taak op de 31e geeft 28 februari en dan 31 maart", async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `nt-b-${Date.now()}@test.local`, name: "Maand" });
    const me: CurrentUser = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    const t = await addNote(me, { title: "Huur betalen", deadline: "2027-01-31", repeat: "FREQ=MONTHLY" });
    expect((await completeNote(me, t.id)).next).toBe("2027-02-28");
    const second = await completeNote(me, t.id);
    expect(second.next).toBe("2027-03-31");
    const listed = (await listNotes(me)).notes.find((n) => n.id === t.id)!;
    expect(listed.repeat).toEqual({ rule: "FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=31", label: "Elke maand op de 31e" });
    // Terugdraaien: weer 28 februari, en de volgende keer daarna weer 31 maart.
    await undoCompleteNote(me, t.id, second.undo);
    expect((await listNotes(me)).notes.find((n) => n.id === t.id)!.deadline).toBe("2027-02-28");
    expect((await completeNote(me, t.id)).next).toBe("2027-03-31");
  });
});

describe("snel toevoegen: korte dagnamen en ongeldige datums (bugcheck groep D)", () => {
  it('korte dagnamen alleen na "op"; "to do", "bel ma" en "za" blijven gewone woorden', () => {
    expect(parseQuickAdd("Check de to do lijst", TODAY)).toEqual({ title: "Check de to do lijst", day: null });
    expect(parseQuickAdd("Bel ma", TODAY)).toEqual({ title: "Bel ma", day: null });
    expect(parseQuickAdd("Weekplanning vr", TODAY)).toEqual({ title: "Weekplanning vr", day: null });
    expect(parseQuickAdd("Afspraak op do", TODAY)).toEqual({ title: "Afspraak", day: "2026-12-03" });
    expect(parseQuickAdd("Teammeet op dinsdag", TODAY)).toEqual({ title: "Teammeet", day: "2026-12-08" });
    expect(parseQuickAdd("Vrijdag borrel regelen", TODAY)).toEqual({ title: "borrel regelen", day: "2026-12-04" });
    // "elke do" blijft een herhaling.
    expect(parseQuickRepeat("Standup elke do", TODAY)).toMatchObject({ title: "Standup", rule: { freq: "weekly", days: [4] }, day: "2026-12-03" });
  });

  it("een dag die niet bestaat is geen datum (31-2, 31-4, 29-2 in een gewoon jaar)", () => {
    expect(parseQuickAdd("Factuur 31-2", TODAY)).toEqual({ title: "Factuur 31-2", day: null });
    expect(parseQuickAdd("Factuur 31/4", TODAY)).toEqual({ title: "Factuur 31/4", day: null });
    expect(parseQuickAdd("Schrikkel 29-2", TODAY)).toEqual({ title: "Schrikkel 29-2", day: null });
    expect(parseQuickAdd("Schrikkel 29-2", "2027-12-01")).toEqual({ title: "Schrikkel", day: "2028-02-29" });
    expect(parseQuickAdd("Oud en nieuw 31-12", TODAY)).toEqual({ title: "Oud en nieuw", day: "2026-12-31" });
  });

  it('dag met maandnaam ("12 dec", "3 jan", "3 januari") en !! als hoge prioriteit (MW-17, NAV-7)', () => {
    // TODAY is 1 december 2026.
    expect(parseQuickAdd("Palet offerte 12 dec !!", TODAY)).toEqual({ title: "Palet offerte", day: "2026-12-12", priority: 3 });
    expect(parseQuickAdd("Jaarplan 3 jan", TODAY)).toEqual({ title: "Jaarplan", day: "2027-01-03" });
    expect(parseQuickAdd("Jaarplan op 3 januari", TODAY)).toEqual({ title: "Jaarplan", day: "2027-01-03" });
    expect(parseQuickAdd("Kick-off 1 Maart", TODAY)).toEqual({ title: "Kick-off", day: "2027-03-01" });
    expect(parseQuickAdd("Beurs 15 sept.", TODAY)).toEqual({ title: "Beurs", day: "2027-09-15" });
    expect(parseQuickAdd("Terugblik 30 nov", TODAY)).toEqual({ title: "Terugblik", day: "2027-11-30" });
    expect(parseQuickAdd("Planning 5 mei 2028", TODAY)).toEqual({ title: "Planning", day: "2028-05-05" });
    expect(parseQuickAdd("Factuur 30 feb", TODAY)).toEqual({ title: "Factuur 30 feb", day: null });
    expect(parseQuickAdd("Stuur 2 mails", TODAY)).toEqual({ title: "Stuur 2 mails", day: null });
    expect(parseQuickAdd("Banner !!! morgen", TODAY)).toEqual({ title: "Banner", day: "2026-12-02", priority: 3 });
    // !! gelijk aan !hoog; los of vastgeplakt blijft het tekst.
    expect(parseQuickAdd("Box bellen !!", TODAY)).toEqual(parseQuickAdd("Box bellen !hoog", TODAY));
    expect(parseQuickAdd("Wauw!!", TODAY)).toEqual({ title: "Wauw!!", day: null });
    expect(parseQuickAdd("!!", TODAY)).toEqual({ title: "!!", day: null });
  });
});

describe("herhalende taken op een bord en veel notities (groep K)", () => {
  const stampK = Date.now();
  async function person(name: string): Promise<CurrentUser> {
    const u = await upsertUserFromLogin({ entraOid: null, email: `nt-k-${name}-${stampK}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  }

  it("afvinken op een bord: het afgevinkte exemplaar geeft geen melding 'toegewezen' en start geen automatisering", async () => {
    const { sharePage } = await import("@/lib/access");
    const { saveSchema } = await import("@/lib/databases");
    const { saveAutomation } = await import("@/lib/automations");
    const { automationRuns } = await import("@/db/schema");
    const { newId } = await import("@/lib/db-model");
    const owner = await person("bord");
    const me = await person("afvinker");
    const board = await createDatabase(owner, { spaceId: (await ensurePrivateSpace(owner)).id }, { title: "Teambord", template: "bord" });
    const s0 = (await getDatabase(owner, board.id)).schema;
    const s1 = await saveSchema(owner, board.id, { ...s0, properties: [...s0.properties, { id: newId("p"), name: "Herhalen", type: "text" }] }, s0);
    const wie = s1.properties.find((p) => p.type === "person")!;
    const datum = s1.properties.find((p) => p.type === "date")!;
    const herhalen = s1.properties.find((p) => p.name === "Herhalen")!;
    const auto = await saveAutomation(owner, board.id, { trigger: { type: "itemCreated" }, actions: [{ type: "setDate", column: datum.id, days: 3 }] });
    const job = await createRow(owner, board.id, { title: "Standup", props: { [wie.id]: [owner.id, me.id], [datum.id]: { start: "2027-01-04" }, [herhalen.id]: "FREQ=DAILY" } });
    await sharePage(owner, board.id, me.id, "edit");
    const assignedFor = async () => (await db.select().from(notifications).where(and(eq(notifications.userId, owner.id), eq(notifications.kind, "assigned")))).length;
    const runs = async () => (await db.select().from(automationRuns).where(eq(automationRuns.automationId, (auto as { id: string }).id))).length;
    const [n0, r0] = [await assignedFor(), await runs()];
    const r = await completeNote(me, job.id);
    expect(r.next).not.toBeNull();
    // Het afgevinkte exemplaar staat er wel (geschiedenis), met dezelfde personen.
    expect((await getDatabase(owner, board.id)).rows.find((x) => x.id === r.undo.copyId)!.props[wie.id]).toEqual([owner.id, me.id]);
    expect([await assignedFor(), await runs()]).toEqual([n0, r0]);
  });

  it("myTasks: met duizenden notities en afgevinkte exemplaren valt er geen taak weg", async () => {
    const { myTasks } = await import("@/lib/databases");
    const { sql } = await import("drizzle-orm");
    const me = await person("veel");
    const notes = await notesDatabaseFor(me);
    const space = await ensurePrivateSpace(me);
    await db.execute(sql`INSERT INTO app_homebase.pages (space_id, parent_id, kind, title, props, created_by, updated_by, position)
      SELECT ${space.id}, ${notes}, 'row', 'Notitie ' || g, '{}'::jsonb, ${me.id}, ${me.id}, g FROM generate_series(1, 6000) g`);
    const tasks = [];
    for (let i = 0; i < 10; i++) tasks.push(await addNote(me, { title: `Taak ${i}`, deadline: "2026-12-03" }));
    // Afgevinkt telt niet mee (en hoort niet in de lijst).
    const klaar = await addNote(me, { title: "Al klaar", deadline: "2026-12-03" });
    await updateNote(me, { id: klaar.id, done: true });
    const found = await myTasks(me);
    expect(tasks.filter((t) => !found.some((x) => x.id === t.id))).toEqual([]);
    expect(found.some((x) => x.id === klaar.id)).toBe(false);
  });
});

describe("opruimronde: één regel voor taken en de goede deadlinekolom", () => {
  it("noteIsTask: afgevinkt is een taak, in een lijst beslist het lijsttype, zonder lijst een deadline", async () => {
    const { noteIsTask } = await import("@/lib/notes-model");
    const noteList = { id: "o1", name: "Ideeën", color: "gray" as const, kind: "note" as const };
    const taskList = { id: "o2", name: "Werk", color: "blue" as const, kind: "task" as const };
    expect(noteIsTask(noteList, true, false)).toBe(false);
    expect(noteIsTask(noteList, false, true)).toBe(true);
    expect(noteIsTask(taskList, false, false)).toBe(true);
    expect(noteIsTask(null, true, false)).toBe(true);
    expect(noteIsTask(null, false, false)).toBe(false);
  });

  it("statusDueProperty: board.dueProperty, dan een naam als Deadline, dan de eerste datum (geen Herinnering)", async () => {
    const { statusDueProperty } = await import("@/lib/notes-model");
    const base = dbSchemaSchema.parse({
      properties: [
        { id: "pub", name: "Publicatiedatum", type: "date" },
        { id: "rem", name: "Herinnering", type: "date" },
        { id: "dl", name: "Deadline", type: "date" },
        { id: "g", name: "Groep", type: "select", options: [] },
      ],
      views: [{ id: "v", name: "Tabel", type: "table", filters: [], sorts: [] }],
    });
    expect(statusDueProperty(base)?.id).toBe("dl");
    expect(statusDueProperty({ ...base, board: { groupProperty: "g", dueProperty: "pub" } })?.id).toBe("pub");
    const zonderNaam = { ...base, properties: base.properties.filter((p) => p.id !== "dl") };
    expect(statusDueProperty(zonderNaam)?.id).toBe("pub");
  });
});

describe("lijsten en mappen slepen (1.51)", () => {
  const o = (id: string, folder?: string) => ({ id, name: id.toUpperCase(), color: "blue" as const, ...(folder ? { folder } : {}) });
  const ids = (list: { id: string; folder?: string }[]) => list.map((x) => (x.folder ? `${x.id}@${x.folder}` : x.id));
  const start = [o("a"), o("b"), o("c", "f1"), o("d", "f1"), o("test")];

  it("een lijst vóór of na een andere lijst, en dan in diens map", () => {
    expect(ids(moveListOption(start, "test", { before: "a" }))).toEqual(["test", "a", "b", "c@f1", "d@f1"]);
    expect(ids(moveListOption(start, "a", { after: "c" }))).toEqual(["b", "c@f1", "a@f1", "d@f1", "test"]);
    // Uit de map: vóór een lijst zonder map.
    expect(ids(moveListOption(start, "d", { before: "b" }))).toEqual(["a", "d", "b", "c@f1", "test"]);
  });

  it("op een map: onderaan in die map; onbekend doel laat alles staan", () => {
    expect(ids(moveListOption(start, "test", { intoFolder: "f1" }))).toEqual(["a", "b", "c@f1", "d@f1", "test@f1"]);
    expect(ids(moveListOption(start, "a", { intoFolder: "f2" }))).toEqual(["b", "c@f1", "d@f1", "test", "a@f2"]);
    expect(moveListOption(start, "test", { before: "zz" })).toBe(start);
    expect(moveListOption(start, "zz", { before: "a" })).toBe(start);
  });

  it("omhoog en omlaag blijft binnen de eigen groep", () => {
    expect(ids(stepListOption(start, "test", -1))).toEqual(["a", "test", "b", "c@f1", "d@f1"]);
    expect(ids(stepListOption(start, "a", -1))).toEqual(ids(start));
    expect(ids(stepListOption(start, "c", 1))).toEqual(["a", "b", "d@f1", "c@f1", "test"]);
    expect(ids(stepListOption(start, "d", 1))).toEqual(ids(start));
    // Een map die niet meer bestaat telt als geen map.
    const stale = [o("a"), o("x", "weg"), o("b")];
    expect(ids(stepListOption(stale, "b", -1, []))).toEqual(["a", "b", "x@weg"]);
  });

  it("mappen vóór of na een andere map", () => {
    const folders = [{ id: "f1", name: "Een" }, { id: "f2", name: "Twee" }, { id: "f3", name: "Drie" }];
    expect(moveFolder(folders, "f3", { before: "f1" }).map((f) => f.id)).toEqual(["f3", "f1", "f2"]);
    expect(moveFolder(folders, "f1", { after: "f2" }).map((f) => f.id)).toEqual(["f2", "f1", "f3"]);
  });

  it("via de MCP: move_list en move_folder", async () => {
    const u = await upsertUserFromLogin({ entraOid: `sleep-${Date.now()}`, email: `sleep-${Date.now()}@test.local`, name: "Sleep" });
    const me: CurrentUser = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    const lists = async () => {
      const dbId = await notesDatabaseFor(me);
      const schema = (await getDatabase(me, dbId)).schema;
      const p = noteListProperty(schema, notesViewOf(schema))!;
      return { names: (p.options ?? []).map((x) => x.name), folders: (p.folders ?? []).map((f) => f.name), folderOf: (n: string) => p.folders?.find((f) => f.id === p.options?.find((x) => x.name === n)?.folder)?.name ?? null };
    };
    await runTool(me, "manage_note_lists", { action: "create_list", name: "Testlijstje", type: "task" });
    const first = (await lists()).names[0]!;
    await runTool(me, "manage_note_lists", { action: "move_list", name: "Testlijstje", before: first });
    expect((await lists()).names[0]).toBe("Testlijstje");
    await runTool(me, "manage_note_lists", { action: "create_folder", name: "Stage" });
    await runTool(me, "manage_note_lists", { action: "create_folder", name: "Privé" });
    await runTool(me, "manage_note_lists", { action: "move_list", name: "Testlijstje", folder: "Stage" });
    expect((await lists()).folderOf("Testlijstje")).toBe("Stage");
    await runTool(me, "manage_note_lists", { action: "move_folder", name: "Privé", before: "Stage" });
    expect((await lists()).folders).toEqual(["Privé", "Stage"]);
    await expect(runTool(me, "manage_note_lists", { action: "move_list", name: "Testlijstje" })).rejects.toThrow(/before, after of folder/);
  });
});
