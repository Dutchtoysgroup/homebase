import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { ensurePrivateSpace, sharePage, unsharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, saveSchema, updateRow } from "@/lib/databases";
import { addDays, newId } from "@/lib/db-model";
import { localParts } from "@/lib/automation-model";
import { completeNote, undoCompleteNote } from "@/lib/notes";
import { reminderOf, remindersFor, runReminders, setReminder, shiftReminders } from "@/lib/reminders";
import { runTool } from "@/lib/api/tools";
import { db, pgClient } from "@/db";
import { notifications, reminders, users } from "@/db/schema";

/** R8: één motor voor herinneringen, en die zijn persoonlijk. */

const stamp = Date.now();
const person = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `hp-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
const remindersOf = (userId: string, pageId: string) =>
  db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.pageId, pageId), eq(notifications.kind, "reminder")));

let eigenaar: CurrentUser, ik: CurrentUser;
let bord: string, statusId: string, klaar: string, deadlineId: string;

beforeAll(async () => {
  eigenaar = await person("eigenaar");
  ik = await person("ik");
  const space = await ensurePrivateSpace(eigenaar);
  bord = (await createDatabase(eigenaar, { spaceId: space.id }, { title: "Campagnes", template: "bord" })).id;
  const schema = (await getDatabase(eigenaar, bord)).schema;
  const status = schema.properties.find((p) => p.type === "status")!;
  statusId = status.id;
  klaar = status.options!.find((o) => o.group === "done")!.id;
  deadlineId = schema.properties.find((p) => p.type === "date")!.id;
  await sharePage(eigenaar, bord, ik.id, "edit");
});

describe("herinneringen op items van een bord", () => {
  it("alleen wie hem zette krijgt hem, één keer", async () => {
    const item = await createRow(eigenaar, bord, { title: "Banner maken" });
    await setReminder(ik, item.id, "2026-12-07T10:00");
    expect(await reminderOf(ik.id, item.id)).toBe("2026-12-07T10:00");
    expect(await reminderOf(eigenaar.id, item.id)).toBeNull();
    // Er komt geen veld bij op het bord.
    expect((await getDatabase(eigenaar, bord)).schema.properties.some((p) => p.name === "Herinnering")).toBe(false);

    // 10:00 Nederlandse tijd = 09:00 UTC.
    await runReminders(new Date("2026-12-07T08:59:00Z"), { send: null });
    expect(await remindersOf(ik.id, item.id)).toHaveLength(0);
    await runReminders(new Date("2026-12-07T09:00:30Z"), { send: null });
    await runReminders(new Date("2026-12-07T09:05:00Z"), { send: null });
    expect(await remindersOf(ik.id, item.id)).toHaveLength(1);
    expect(await remindersOf(eigenaar.id, item.id)).toHaveLength(0);
  });

  it("een dag zonder tijd is om 09:00", async () => {
    const item = await createRow(eigenaar, bord, { title: "Persbericht" });
    await setReminder(ik, item.id, "2026-12-08");
    await runReminders(new Date("2026-12-08T07:59:00Z"), { send: null });
    expect(await remindersOf(ik.id, item.id)).toHaveLength(0);
    await runReminders(new Date("2026-12-08T08:00:00Z"), { send: null });
    expect(await remindersOf(ik.id, item.id)).toHaveLength(1);
  });

  it("onthoudt een verstuurd tijdstip per gebruiker, ook als het later expliciet om negen uur is gezet", async () => {
    const item = await createRow(eigenaar, bord, { title: "Zelfde taak" });
    await setReminder(ik, item.id, "2028-05-04");
    const now = new Date("2028-05-04T07:00:00Z");
    const runs = await Promise.all([runReminders(now, { send: null }), runReminders(now, { send: null })]);
    expect(runs[0].sent + runs[1].sent).toBe(1);
    await setReminder(ik, item.id, "2028-05-04T09:00");
    await setReminder(eigenaar, item.id, "2028-05-04T09:00");
    expect((await runReminders(now, { send: null })).sent).toBe(1);
    expect(await remindersOf(ik.id, item.id)).toHaveLength(1);
    expect(await remindersOf(eigenaar.id, item.id)).toHaveLength(1);
    await setReminder(ik, item.id, "2028-05-04T09:01");
    expect((await runReminders(now, { send: null })).sent).toBe(0);
    expect((await runReminders(new Date("2028-05-05T07:01:00Z"), { send: null })).sent).toBe(1);
    expect((await runReminders(new Date("2028-05-05T07:01:00Z"), { send: null })).sent).toBe(0);
  });

  it("niet voor een item dat al klaar is", async () => {
    const item = await createRow(eigenaar, bord, { title: "Al gedaan", props: { [statusId]: klaar } });
    await setReminder(ik, item.id, "2026-12-09T10:00");
    await runReminders(new Date("2026-12-09T09:01:00Z"), { send: null });
    expect(await remindersOf(ik.id, item.id)).toHaveLength(0);
  });

  it("niet meer als je er niet meer bij kunt", async () => {
    const item = await createRow(eigenaar, bord, { title: "Geheim" });
    await setReminder(ik, item.id, "2026-12-10T10:00");
    await unsharePage(eigenaar, bord, ik.id);
    await runReminders(new Date("2026-12-10T09:01:00Z"), { send: null });
    expect(await remindersOf(ik.id, item.id)).toHaveLength(0);
    await sharePage(eigenaar, bord, ik.id, "edit");
  });

  it("weghalen en een ongeldige tijd", async () => {
    const item = await createRow(eigenaar, bord, { title: "Weg ermee" });
    await setReminder(ik, item.id, "2026-12-11T10:00");
    await setReminder(ik, item.id, null);
    expect(await reminderOf(ik.id, item.id)).toBeNull();
    await expect(setReminder(ik, item.id, "morgen")).rejects.toThrow(/datum/);
  });

  it("via de API: set_reminder en list_reminders", async () => {
    const item = await createRow(eigenaar, bord, { title: "Via de API" });
    await runTool(ik, "set_reminder", { pageId: item.id, at: "2026-12-12T08:30" });
    const r = (await runTool(ik, "list_reminders", {})) as { reminders: { pageId: string; title: string; at: string }[] };
    expect(r.reminders).toContainEqual({ pageId: item.id, title: "Via de API", at: "2026-12-12T08:30" });
  });
});

describe("herhalen: herinneringen schuiven mee", () => {
  it("behoudt datum en lokale tijd per gebruiker bij een schrikkeldag of zomertijd en laat andere items staan", async () => {
    const item = await createRow(eigenaar, bord, { title: "Agenda" });
    const ander = await createRow(eigenaar, bord, { title: "Los" });
    await setReminder(ik, item.id, "2028-02-28");
    await setReminder(eigenaar, item.id, "2028-03-25T18:45");
    await setReminder(ik, ander.id, "2028-02-28");
    await shiftReminders(item.id, 0);
    expect(await reminderOf(ik.id, item.id)).toBe("2028-02-28");
    await shiftReminders(item.id, 1);
    expect(await reminderOf(ik.id, item.id)).toBe("2028-02-29");
    expect(await reminderOf(eigenaar.id, item.id)).toBe("2028-03-26T18:45");
    expect(await reminderOf(ik.id, ander.id)).toBe("2028-02-28");
    await shiftReminders(item.id, -1);
    expect(await reminderOf(ik.id, item.id)).toBe("2028-02-28");
    expect(await reminderOf(eigenaar.id, item.id)).toBe("2028-03-25T18:45");
  });

  it("van iedereen, evenveel dagen, en terug bij ongedaan maken", async () => {
    const herhaal = newId("p");
    const schema = (await getDatabase(eigenaar, bord)).schema;
    const withRepeat = await saveSchema(eigenaar, bord, { ...schema, properties: [...schema.properties, { id: herhaal, name: "Herhalen", type: "text" }] }, schema);
    void withRepeat;
    // Een week vooruit: herhalen springt naar de eerste keer na vandaag, dus vaste data verlopen vanzelf.
    const due = addDays(localParts(new Date()).day, 7);
    const next = addDays(due, 7);
    const item = await createRow(eigenaar, bord, { title: "Weekrapport", props: { [deadlineId]: { start: due }, [herhaal]: "FREQ=WEEKLY" } });
    await setReminder(ik, item.id, `${due}T09:30`);
    await setReminder(eigenaar, item.id, `${addDays(due, -1)}T16:00`);
    const r = await completeNote(eigenaar, item.id);
    expect(r.next?.slice(0, 10)).toBe(next);
    expect(await reminderOf(ik.id, item.id)).toBe(`${next}T09:30`);
    expect(await reminderOf(eigenaar.id, item.id)).toBe(`${addDays(next, -1)}T16:00`);
    // Het afgevinkte exemplaar krijgt geen herinnering.
    expect(await remindersFor(ik.id, [r.undo.copyId!])).toEqual({});
    await undoCompleteNote(eigenaar, item.id, r.undo);
    expect(await reminderOf(ik.id, item.id)).toBe(`${due}T09:30`);
  });

  it("terugdraaien kan alleen wie de taak mag bewerken", async () => {
    const lezer = await person("lezer");
    await sharePage(eigenaar, bord, lezer.id, "read");
    const item = await createRow(eigenaar, bord, { title: "Maandrapport" });
    const ander = await createRow(eigenaar, bord, { title: "Kwartaalrapport" });
    await setReminder(ik, item.id, "2028-05-10T09:00");
    await expect(undoCompleteNote(lezer, item.id, { copyId: ander.id, shift: 3 })).rejects.toThrow(/aanpassen/);
    expect(await reminderOf(ik.id, item.id)).toBe("2028-05-10T09:00");
  });
});

describe("overzetten van het oude veld Herinnering (migratie 0033)", () => {
  it("wordt een persoonlijke herinnering van de eigenaar, en het veld verdwijnt", async () => {
    const wie = await person("oud");
    const space = await ensurePrivateSpace(wie);
    const todo = await createDatabase(wie, { spaceId: space.id }, { title: "To Do", template: "todo" });
    await db.update(users).set({ todoPageId: todo.id }).where(eq(users.id, wie.id));
    const s0 = (await getDatabase(wie, todo.id)).schema;
    const remId = newId("p");
    await saveSchema(wie, todo.id, { ...s0, properties: [...s0.properties, { id: remId, name: "Herinnering", type: "date" }] }, s0);
    const a = await createRow(wie, todo.id, { title: "Bellen" });
    const b = await createRow(wie, todo.id, { title: "Mailen" });
    await updateRow(wie, a.id, { props: { [remId]: { start: "2026-12-15T11:00" } } });
    await updateRow(wie, b.id, { props: { [remId]: { start: "2026-12-16" } } });

    const sql = readFileSync("drizzle/0033_herinneringen_persoonlijk.sql", "utf8").split("--> statement-breakpoint");
    await pgClient.unsafe("SET search_path TO app_homebase");
    for (const stmt of sql.slice(-2)) await pgClient.unsafe(stmt);

    const mine = await db.select({ pageId: reminders.pageId, at: reminders.at }).from(reminders).where(eq(reminders.userId, wie.id));
    expect(Object.fromEntries(mine.map((m) => [m.pageId, m.at]))).toEqual({ [a.id]: "2026-12-15T11:00", [b.id]: "2026-12-16" });
    expect((await getDatabase(wie, todo.id)).schema.properties.some((p) => p.name === "Herinnering")).toBe(false);
  });
});
