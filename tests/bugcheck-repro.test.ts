/**
 * Kladbestand voor de bugcheck: elke test hier legt het GEWENSTE gedrag vast. Ze staan op it.fails zolang de bug er is;
 * een fix zet de test om naar it.
 * Wordt na de fixes opgesplitst over de bestaande testbestanden.
 */
import { describe, expect, it } from "vitest";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, saveSchema } from "@/lib/databases";
import { newId } from "@/lib/db-model";
import { nextDue, parseQuickAdd, parseRepeat, type Repeat } from "@/lib/notes-model";
import { addNote, completeNote, listNotes, updateNote } from "@/lib/notes";
import { runNoteReminders } from "@/lib/note-reminders";
import { addFocusRecord, getFocus, listFocusRecords, startFocus } from "@/lib/focus";
import { logTime, myWeek, weekCsv } from "@/lib/time-tracking";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";

const stamp = Date.now();
async function person(name: string): Promise<CurrentUser> {
  const u = await upsertUserFromLogin({ entraOid: null, email: `bug-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
}

describe("herhalen: het volgende moment", () => {
  it.fails("elke maand op de 31e blijft op de 31e (of de laatste dag), ook na februari", () => {
    const rule: Repeat = { freq: "monthly", interval: 1 };
    const feb = nextDue("2027-01-31", rule, "2027-01-31");
    expect(feb).toBe("2027-02-28");
    // Na februari hoort hij terug te gaan naar de 31e, niet te blijven hangen op de 28e.
    expect(nextDue(feb, rule, "2027-02-28")).toBe("2027-03-31");
  });

  it.fails("vanaf afvinken: een maand na het afvinken, niet de dag van de oude deadline", () => {
    const rule = parseRepeat("FREQ=MONTHLY;INTERVAL=1;FROM=DONE")!;
    // Deadline was de 5e, afgevinkt op de 20e: volgende keer een maand na de 20e.
    expect(nextDue("2026-11-05", rule, "2026-11-20")).toBe("2026-12-20");
  });
});

describe("snel toevoegen", () => {
  it.fails('"to do" in een titel is geen donderdag', () => {
    expect(parseQuickAdd("Check de to do lijst", "2026-12-01")).toEqual({ title: "Check de to do lijst", day: null });
  });
  it.fails("31-2 is geen datum", () => {
    const r = parseQuickAdd("Factuur 31-2", "2026-12-01");
    expect(r.day === null || /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(r.day) && !Number.isNaN(Date.parse(`${r.day}T12:00:00Z`)) && new Date(`${r.day}T12:00:00Z`).toISOString().startsWith(r.day)).toBe(true);
  });
});

describe("herinneringen", () => {
  it.fails("een herinnering op een taak in Kalender en taken komt ook", async () => {
    const me = await person("kal");
    const space = await ensurePrivateSpace(me);
    const cal = await createDatabase(me, { spaceId: space.id }, { title: "Kalender en taken", template: "taken" });
    await db.update(users).set({ calendarPageId: cal.id }).where(eq(users.id, me.id));
    const schema = (await getDatabase(me, cal.id)).schema;
    const withRem = await saveSchema(me, cal.id, { ...schema, properties: [...schema.properties, { id: newId("p"), name: "Herinnering", type: "date" }] }, schema);
    const rem = withRem.properties.find((p) => p.name === "Herinnering")!;
    // Het scherm Notities & taken laat een herinnering op zo'n taak zetten; hier hetzelfde via de API.
    const row = await createRow(me, cal.id, { title: "Fotoshoot", props: {} });
    await updateNote(me, { id: row.id, reminder: "2026-12-02T09:00" });
    expect((await getDatabase(me, cal.id)).rows.find((r) => r.id === row.id)!.props[rem.id]).toEqual({ start: "2026-12-02T09:00" });
    const r = await runNoteReminders(new Date("2026-12-02T08:01:00Z"), { send: null });
    expect(r.sent).toBeGreaterThanOrEqual(1);
  });
});

describe("toegewezen taak op een bord met een vinkje Klaar", () => {
  it.fails("afvinken zet de status op Klaar en de taak verdwijnt; geen velden van ons op het bord", async () => {
    const collega = await person("bordeigenaar");
    const me = await person("toegewezen");
    const { setSettings } = await import("@/lib/settings");
    await setSettings(me, { showAssigned: true });
    const team = await createDatabase(collega, { spaceId: (await ensurePrivateSpace(collega)).id }, { title: "Campagne", template: "taken" });
    const s0 = (await getDatabase(collega, team.id)).schema;
    // Een team zet er een vinkje "Klaar" bij (heel gewoon Nederlands).
    const s1 = await saveSchema(collega, team.id, { ...s0, properties: [...s0.properties, { id: newId("p"), name: "Klaar", type: "checkbox" }] }, s0);
    const wie = s1.properties.find((p) => p.type === "person")!;
    const status = s1.properties.find((p) => p.type === "status")!;
    const job = await createRow(collega, team.id, { title: "Banner", props: { [wie.id]: [me.id] } });
    await sharePage(collega, team.id, me.id, "edit");

    await completeNote(me, job.id);
    const after = (await getDatabase(collega, team.id)).rows.find((r) => r.id === job.id)!;
    expect(status.options!.find((o) => o.id === after.props[status.id])?.group).toBe("done");
    expect((await listNotes(me, { list: "Toegewezen aan mij" })).notes.some((n) => n.id === job.id)).toBe(false);
  });
  it.fails("prioriteit zetten op zo'n bordtaak kan niet (er komt geen veld Prioriteit op het bord)", async () => {
    const collega = await person("bordeigenaar2");
    const me = await person("toegewezen2");
    const team = await createDatabase(collega, { spaceId: (await ensurePrivateSpace(collega)).id }, { title: "Campagne", template: "taken" });
    const s0 = (await getDatabase(collega, team.id)).schema;
    const s1 = await saveSchema(collega, team.id, { ...s0, properties: [...s0.properties, { id: newId("p"), name: "Klaar", type: "checkbox" }] }, s0);
    const wie = s1.properties.find((p) => p.type === "person")!;
    const job = await createRow(collega, team.id, { title: "Banner", props: { [wie.id]: [me.id] } });
    await sharePage(collega, team.id, me.id, "full");
    await updateNote(me, { id: job.id, priority: "hoog" }).catch(() => null);
    expect((await getDatabase(collega, team.id)).schema.properties.some((p) => p.name === "Prioriteit")).toBe(false);
  });
});

describe("focus", () => {
  const MIN = 60_000;
  it.fails("een focus van 1 minuut (API: minutes 1) telt niet als een volle pomo", async () => {
    const me = await person("kort");
    const now = Date.now() - 60 * MIN;
    await startFocus(me, { minutes: 1 }, now);
    const f = await getFocus(me, now + 2 * MIN);
    // Minder dan 5 minuten is geen record (zoals bij eerder stoppen), en zeker geen pomo.
    expect(f.stats.totalPomos).toBe(0);
  });

  it.fails("handmatig toevoegen in de pauze ná een afgelopen focus (niemand keek) mag", async () => {
    const me = await person("pauze");
    const now = Date.now();
    // Focus van 25 min, 2 uur geleden gestart; niemand keek, dus hij staat nog als "lopend" in de database.
    await startFocus(me, {}, now - 120 * MIN);
    // 60 tot 40 minuten geleden: ruim na het einde van die focus.
    const r = await addFocusRecord(me, { startedAt: new Date(now - 60 * MIN).toISOString(), endedAt: new Date(now - 40 * MIN).toISOString() }, now);
    expect(r.record.seconds).toBe(20 * 60);
    expect((await listFocusRecords(me)).records).toHaveLength(2);
  });
});

describe("uren", () => {
  it.fails("maandag 00:30 (Nederlandse tijd) hoort bij die week", async () => {
    const me = await person("uren");
    const space = await ensurePrivateSpace(me);
    const d = await createDatabase(me, { spaceId: space.id }, { title: "Werk", template: "taken" });
    const row = await createRow(me, d.id, { title: "Nachtwerk" });
    const { timeEntries } = await import("@/db/schema");
    // Maandag 7 december 2026, 00:30 in Nederland = zondag 6 december 23:30 UTC.
    await db.insert(timeEntries).values({ pageId: row.id, userId: me.id, startedAt: new Date("2026-12-06T23:30:00Z"), endedAt: new Date("2026-12-07T00:30:00Z") });
    const week = await myWeek(me, "2026-12-07", new Date("2026-12-08T12:00:00Z"));
    expect(week.perDay["2026-12-07"]).toBe(3600);
    const prev = await myWeek(me, "2026-11-30", new Date("2026-12-08T12:00:00Z"));
    expect(Object.keys(prev.perDay).every((k) => k < "2026-12-07")).toBe(true);
  });

  it("logTime op een dag komt op die dag (ook om 09:00 Nederlandse tijd)", async () => {
    const me = await person("log");
    const space = await ensurePrivateSpace(me);
    const d = await createDatabase(me, { spaceId: space.id }, { title: "Werk", template: "taken" });
    const row = await createRow(me, d.id, { title: "X" });
    await logTime(me, row.id, { minutes: 60, day: "2026-12-07" });
    const week = await myWeek(me, "2026-12-07", new Date("2026-12-08T12:00:00Z"));
    expect(week.entries[0]?.day).toBe("2026-12-07");
  });

  it.fails("CSV: een titel die met = begint, wordt geen formule in Excel", () => {
    const csv = weekCsv([{ id: "1", pageId: "p", title: '=HYPERLINK("http://x","klik")', databaseId: null, databaseTitle: "Bord", day: "2026-12-07", startedAt: "", endedAt: null, seconds: 600, note: null }]);
    expect(csv).not.toMatch(/;"=/);
  });
});

void addNote;
