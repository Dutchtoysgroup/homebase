import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, AccessError, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, saveSchema } from "@/lib/databases";
import { logTime, myWeek, startTimer, stopTimer, timeTotals, weekCsv } from "@/lib/time-tracking";
import { formatDuration } from "@/lib/time-format";

let fay: CurrentUser, nikita: CurrentUser;
const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  fay = cu(await upsertUserFromLogin({ entraOid: null, email: `u-fay-${stamp}@test.local`, name: `Fay ${stamp}` }));
  nikita = cu(await upsertUserFromLogin({ entraOid: null, email: `u-nikita-${stamp}@test.local`, name: `Nikita ${stamp}` }));
});

describe("urenregistratie", () => {
  it("timers, handmatige tijd, totalen en het weekoverzicht", async () => {
    const dbPage = await createDatabase(fay, { spaceId: (await ensurePrivateSpace(fay)).id }, { title: "Project" });
    const schema = (await getDatabase(fay, dbPage.id)).schema;
    await saveSchema(fay, dbPage.id, { ...schema, properties: [...schema.properties, { id: "tijd", name: "Tijd", type: "timeTracking" }] });
    const a = await createRow(fay, dbPage.id, { title: "Ontwerp" });
    const b = await createRow(fay, dbPage.id, { title: "Teksten" });

    const t0 = new Date("2026-12-01T09:00:00Z");
    await startTimer(fay, a.id, t0);
    // Een tweede timer stopt de eerste.
    await startTimer(fay, b.id, new Date(t0.getTime() + 45 * 60_000));
    await stopTimer(fay, undefined, new Date(t0.getTime() + 75 * 60_000));
    await logTime(fay, a.id, { minutes: 30, day: "2026-12-02", note: "Feedback verwerkt" });

    const totals = await timeTotals(fay, [a.id, b.id]);
    expect(totals[a.id].seconds).toBe(75 * 60);
    expect(totals[b.id].seconds).toBe(30 * 60);
    expect(totals[a.id].mine).toBeNull();
    expect((await getDatabase(fay, dbPage.id)).time?.[a.id].seconds).toBe(75 * 60);

    const week = await myWeek(fay, "2026-11-30");
    expect(week.totalSeconds).toBe(105 * 60);
    expect(week.perDay).toEqual({ "2026-12-01": 75 * 60, "2026-12-02": 30 * 60 });
    expect(weekCsv(week.entries)).toContain('2026-12-02;"Ontwerp";"Project";30;"Feedback verwerkt"');
    // Nikita ziet Livs uren niet in haar eigen week.
    expect((await myWeek(nikita, "2026-11-30")).entries).toHaveLength(0);
  });

  it("alleen met bewerkrecht, en een per ongeluk gestarte timer telt niet", async () => {
    const dbPage = await createDatabase(fay, { spaceId: (await ensurePrivateSpace(fay)).id }, { title: "Lezen" });
    const row = await createRow(fay, dbPage.id, { title: "X" });
    await sharePage(fay, dbPage.id, nikita.id, "read");
    await expect(startTimer(nikita, row.id)).rejects.toBeInstanceOf(AccessError);
    const t = new Date("2026-12-03T10:00:00Z");
    await startTimer(fay, row.id, t);
    expect((await stopTimer(fay, row.id, new Date(t.getTime() + 10_000))).stopped).toBe(0);
  });

  it("toont duur leesbaar", () => {
    expect(formatDuration(5400)).toBe("1u 30m");
    expect(formatDuration(3600)).toBe("1u");
    expect(formatDuration(252, true)).toBe("0:04:12");
  });
});

describe("uren: Nederlandse tijd en de CSV (bugcheck groep E)", () => {
  async function person(name: string): Promise<CurrentUser> {
    return cu(await upsertUserFromLogin({ entraOid: null, email: `u-e-${name}-${stamp}@test.local`, name }));
  }
  async function row(me: CurrentUser, title: string) {
    const d = await createDatabase(me, { spaceId: (await ensurePrivateSpace(me)).id }, { title: "Werk", template: "taken" });
    return createRow(me, d.id, { title });
  }

  it("maandag 00:30 Nederlandse tijd hoort bij die week, niet bij de week ervoor (de server draait in UTC)", async () => {
    const me = await person("nacht");
    const r = await row(me, "Nachtwerk");
    const { db } = await import("@/db");
    const { timeEntries } = await import("@/db/schema");
    // Maandag 7 december 2026, 00:30 in Nederland = zondag 6 december 23:30 UTC.
    await db.insert(timeEntries).values({ pageId: r.id, userId: me.id, startedAt: new Date("2026-12-06T23:30:00Z"), endedAt: new Date("2026-12-07T00:30:00Z") });
    const week = await myWeek(me, "2026-12-07", new Date("2026-12-08T12:00:00Z"));
    expect(week.perDay).toEqual({ "2026-12-07": 3600 });
    const prev = await myWeek(me, "2026-11-30", new Date("2026-12-08T12:00:00Z"));
    expect(prev.entries).toHaveLength(0);
    // Zondag 23:30 Nederlandse tijd hoort nog bij de week ervoor.
    await db.insert(timeEntries).values({ pageId: r.id, userId: me.id, startedAt: new Date("2026-12-06T22:30:00Z"), endedAt: new Date("2026-12-06T22:45:00Z") });
    expect((await myWeek(me, "2026-11-30", new Date("2026-12-08T12:00:00Z"))).perDay).toEqual({ "2026-12-06": 900 });
  });

  it("tijd achteraf invullen staat om 9:00 Nederlandse tijd, in de winter en in de zomer", async () => {
    const me = await person("log");
    const r = await row(me, "X");
    await logTime(me, r.id, { minutes: 60, day: "2026-12-07" });
    await logTime(me, r.id, { minutes: 30, day: "2027-07-05" });
    expect((await myWeek(me, "2026-12-07", new Date("2026-12-08T12:00:00Z"))).entries[0]).toMatchObject({ day: "2026-12-07", startedAt: "2026-12-07T08:00:00.000Z" });
    expect((await myWeek(me, "2027-07-05", new Date("2027-07-06T12:00:00Z"))).entries[0]).toMatchObject({ day: "2027-07-05", startedAt: "2027-07-05T07:00:00.000Z" });
  });

  it("CSV: tekst die met =, +, -, @ begint, wordt geen formule in Excel", () => {
    const entry = { id: "1", pageId: "p", databaseId: null, day: "2026-12-07", startedAt: "", endedAt: null, seconds: 600 };
    const csv = weekCsv([
      { ...entry, title: '=HYPERLINK("http://x","klik")', databaseTitle: "+Bord", note: "@iemand" },
      { ...entry, title: "Gewoon - met streepje", databaseTitle: "Bord", note: "-5 korting" },
    ]);
    expect(csv.split("\r\n")).toEqual([
      "Datum;Item;Database;Minuten;Notitie",
      `2026-12-07;"'=HYPERLINK(""http://x"",""klik"")";"'+Bord";10;"'@iemand"`,
      `2026-12-07;"Gewoon - met streepje";"Bord";10;"'-5 korting"`,
    ]);
  });
});
