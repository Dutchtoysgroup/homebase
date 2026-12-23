import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { automationFired, automationRuns, boardAutomations, notifications, timeEntries } from "@/db/schema";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { runTool } from "@/lib/api/tools";
import { deleteAutomation, saveAutomation } from "@/lib/automations";
import { addComment, deleteComment, listComments, setPinned, toggleLike } from "@/lib/comments";
import { createDatabase, createRow, deleteRow, getDatabase } from "@/lib/databases";
import { recordDecision } from "@/lib/decisions";
import { addFocusRecord, deleteFocusRecord, listFocusRecords } from "@/lib/focus";
import { leesBon, maakBon, zetTerug } from "@/lib/herstel";
import { deleteTemplate, saveRowAsTemplate } from "@/lib/row-templates";
import { deleteEntry, startTimer } from "@/lib/time-tracking";

/** Ongedaan maken na verwijderen van iets zonder prullenbak: de herstelbon. */

process.env.AUTH_SECRET ??= "test-geheim-voor-herstel-0123456789";

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `herstel-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: false, active: true, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, board: string, item: string;

beforeAll(async () => {
  [ann, bob] = await Promise.all([cu("Ann"), cu("Bob")]);
  board = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Herstelbord", template: "bord" })).id;
  item = (await createRow(ann, board, { title: "Folder" })).id;
  await sharePage(ann, board, bob.id, "edit");
});

describe("de bon", () => {
  it("werkt alleen voor wie hem kreeg, een dag lang, en niet als er iets aan veranderd is", () => {
    const bon = maakBon(ann, "update", { a: 1 }, 1000)!;
    expect(leesBon(ann, bon, 2000)).toEqual({ soort: "update", wat: { a: 1 } });
    expect(() => leesBon(bob, bon, 2000)).toThrow();
    expect(() => leesBon(ann, bon, 1000 + 25 * 3600_000)).toThrow();
    expect(() => leesBon(ann, `A${bon}`, 2000)).toThrow();
    expect(() => leesBon(ann, "onzin", 2000)).toThrow();
  });
});

describe("terugzetten", () => {
  it("een gesprek komt terug met antwoorden, schrijver, tijd, duimpje, vastzetten en besluit, zonder nieuwe meldingen", async () => {
    const { id: eerste } = await addComment(ann, item, { body: "Welke foto?" });
    const { id: antwoord } = await addComment(bob, item, { body: "De tweede", parentId: eerste });
    await toggleLike(bob, eerste);
    await setPinned(ann, eerste, true);
    await recordDecision(ann, { commentId: eerste, reason: "Scherper" });
    const voor = await listComments(ann, item);
    const meldingen = async () => (await db.select({ id: notifications.id }).from(notifications).where(eq(notifications.pageId, item))).length;
    const aantal = await meldingen();

    const { bon } = await deleteComment(ann, eerste);
    expect((await listComments(ann, item)).threads).toEqual([]);
    await expect(zetTerug(bob, bon!)).rejects.toThrow();
    await zetTerug(ann, bon!);
    await zetTerug(ann, bon!); // twee keer doet niets extra
    const na = await listComments(ann, item);
    expect(na.threads).toEqual(voor.threads);
    expect(na.decisions).toEqual(voor.decisions);
    expect(await meldingen()).toBe(aantal);

    // Een antwoord kan niet terug als het gesprek intussen weg is.
    const los = await deleteComment(bob, antwoord);
    await deleteComment(ann, eerste);
    await expect(zetTerug(bob, los.bon!)).rejects.toThrow("gesprek");
  });

  it("wie er niet meer bij mag, kan niets terugzetten", async () => {
    const cas = await cu("Cas");
    await sharePage(ann, board, cas.id, "edit");
    const { id } = await addComment(cas, item, { body: "Van Cas" });
    const { bon } = await deleteComment(cas, id);
    await sharePage(ann, board, cas.id, "read");
    await expect(zetTerug(cas, bon!)).rejects.toThrow();
  });

  it("een automatisering houdt zijn maker, stand, logboek en wat al afging", async () => {
    const { schema } = await getDatabase(ann, board);
    const { id } = await saveAutomation(bob, board, { name: "Week", enabled: false, trigger: { type: "recurring", every: "week", weekday: 1, time: "09:00" }, conditions: [], actions: [{ type: "createItem", group: schema.properties[0]!.options![0]!.id, name: "Planning" }] });
    await db.insert(automationRuns).values({ automationId: id, status: "ok", message: "Gelukt" });
    await db.insert(automationFired).values({ automationId: id, key: "2026-W52" });
    const [voor] = await db.select().from(boardAutomations).where(eq(boardAutomations.id, id));
    const { bon } = await deleteAutomation(ann, id);
    await zetTerug(ann, bon!);
    expect((await db.select().from(boardAutomations).where(eq(boardAutomations.id, id)))[0]).toEqual(voor);
    expect(await db.select().from(automationRuns).where(eq(automationRuns.automationId, id))).toHaveLength(1);
    expect(await db.select().from(automationFired).where(eq(automationFired.automationId, id))).toHaveLength(1);
  });

  it("een sjabloon komt terug op zijn plek; een nieuw standaardsjabloon blijft de standaard", async () => {
    const a = (await saveRowAsTemplate(ann, item, "A", { isDefault: true })).template;
    await saveRowAsTemplate(ann, item, "B");
    const { bon } = await deleteTemplate(ann, board, a.id);
    await saveRowAsTemplate(ann, item, "C", { isDefault: true });
    await zetTerug(ann, bon!);
    const { schema } = await getDatabase(ann, board);
    expect(schema.templates!.map((x) => [x.name, Boolean(x.default)])).toEqual([["A", false], ["B", false], ["C", true]]);
  });

  it("een focusrecord en een lopende timer", async () => {
    const start = new Date(Date.now() - 3 * 3600_000);
    const tijd = { startedAt: start.toISOString(), endedAt: new Date(start.getTime() + 1500_000).toISOString() };
    const { record } = await addFocusRecord(ann, tijd);
    const weg = await deleteFocusRecord(ann, record.id);
    await zetTerug(ann, weg.bon!);
    expect((await listFocusRecords(ann)).records[0]).toEqual(record);
    const nog = await deleteFocusRecord(ann, record.id);
    await addFocusRecord(ann, tijd);
    await expect(zetTerug(ann, nog.bon!)).rejects.toThrow("focusrecord");

    const { since } = await startTimer(ann, item);
    const [loopt] = await db.select().from(timeEntries).where(eq(timeEntries.userId, ann.id));
    const t1 = await deleteEntry(ann, loopt!.id);
    await zetTerug(ann, t1.bon!);
    expect((await db.select().from(timeEntries).where(eq(timeEntries.userId, ann.id)))[0]!.startedAt.toISOString()).toBe(since);
    const t2 = await deleteEntry(ann, loopt!.id);
    await startTimer(ann, item);
    await expect(zetTerug(ann, t2.bon!)).rejects.toThrow("timer");
  });

  it("ook via de API: delete_comment geeft undo, undo_delete zet terug", async () => {
    const { id } = await addComment(ann, item, { body: "Via de API" });
    const weg = (await runTool(ann, "delete_comment", { commentId: id })) as { undo: string };
    expect(await runTool(ann, "undo_delete", { undo: weg.undo })).toEqual({ ok: true, restored: "update" });
    expect((await listComments(ann, item)).threads.map((x) => x.id)).toContain(id);
  });
});

it("een nieuw item zonder groep komt niet in een archiefgroep", async () => {
  const { saveSchema } = await import("@/lib/databases");
  const { schema } = await getDatabase(ann, board);
  const groep = schema.properties[0]!;
  const eerst = { ...schema, properties: schema.properties.map((p) => (p.id === groep.id ? { ...p, options: p.options!.map((o, i) => (i === 0 ? { ...o, archive: true } : o)) } : p)) };
  await saveSchema(ann, board, eerst, schema);
  const { id } = await createRow(ann, board, { title: "Los" });
  expect((await getDatabase(ann, board)).rows.find((r) => r.id === id)!.props[groep.id]).toBe(groep.options![1]!.id);
  await deleteRow(ann, id);
});
