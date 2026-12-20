import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { quickAddTodo } from "@/lib/databases";
import { runReminders } from "@/lib/digest";
import { digestPeriod, digestTasks, dueForReminder } from "@/lib/digest-model";
import { listNotifications } from "@/lib/notifications";

describe("herinneringen: regels", () => {
  const t = (id: string, day: string | null) => ({ id, title: id, databaseTitle: "To Do", day, time: null });
  it("kiest taken van vandaag en morgen", () => {
    const r = dueForReminder([t("a", "2026-12-01"), t("b", "2026-12-02"), t("c", "2026-12-05"), t("d", null)], "2026-12-01", "2026-12-02");
    expect(r.today.map((x) => x.id)).toEqual(["a"]);
    expect(r.tomorrow.map((x) => x.id)).toEqual(["b"]);
  });
  it("overzicht: te laat, binnenkort en zonder datum", () => {
    const r = digestTasks([t("a", "2026-11-28"), t("b", "2026-12-01"), t("c", "2026-12-06"), t("d", "2026-12-20"), t("e", null)], "2026-12-01", "2026-12-07");
    expect(r.overdue.map((x) => x.id)).toEqual(["a"]);
    expect(r.upcoming.map((x) => x.id)).toEqual(["b", "c"]);
    expect(r.undated).toBe(1);
  });
  it("overzichtsmail alleen op het juiste moment", () => {
    expect(digestPeriod("uit", { day: "2026-11-30", weekday: 1, hour: 9 })).toBeNull();
    expect(digestPeriod("wekelijks", { day: "2026-11-30", weekday: 1, hour: 7 })).toBeNull();
    expect(digestPeriod("wekelijks", { day: "2026-11-30", weekday: 1, hour: 8 })).toBe("w:2026-11-30");
    expect(digestPeriod("wekelijks", { day: "2026-12-01", weekday: 2, hour: 8 })).toBeNull();
    expect(digestPeriod("dagelijks", { day: "2026-12-05", weekday: 6, hour: 9 })).toBeNull();
    expect(digestPeriod("dagelijks", { day: "2026-12-04", weekday: 5, hour: 9 })).toBe("d:2026-12-04");
  });
});

describe("herinneringen: versturen", () => {
  const stamp = Date.now();
  let liv: CurrentUser;
  beforeAll(async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `h-liv-${stamp}@test.local`, name: `Liv ${stamp}` });
    liv = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  });

  it("melding per deadline en mails alleen als ze aan staan, elk maar één keer", async () => {
    // Maandag 30 november 2026, 9 uur in Nederland.
    const now = new Date("2026-11-30T08:00:00Z");
    await quickAddTodo(liv, "Presentatie afmaken", "2026-11-30");
    await quickAddTodo(liv, "Offerte nalezen", "2026-12-01");
    const sent: { to: string; subject: string; text: string }[] = [];
    const send = async (to: string, m: { subject: string; text: string }) => void sent.push({ to, ...m });

    await runReminders(now, { send });
    let mine = (await listNotifications(liv)).filter((n) => n.kind === "reminder");
    expect(mine.map((n) => n.details?.when).sort()).toEqual(["today", "tomorrow"]);
    expect(sent.filter((m) => m.to === liv.email)).toHaveLength(0);

    await db.update(users).set({ reminderEmail: true, digest: "wekelijks" }).where(eq(users.id, liv.id));
    await runReminders(now, { send });
    await runReminders(now, { send });
    const mails = sent.filter((m) => m.to === liv.email);
    expect(mails.map((m) => m.subject).sort()).toEqual(["2 deadlines vandaag of morgen", "Je week in Homebase"]);
    expect(mails.find((m) => m.subject.startsWith("Je week"))!.text).toContain("Presentatie afmaken");
    mine = (await listNotifications(liv)).filter((n) => n.kind === "reminder");
    expect(mine).toHaveLength(2);

    // Uit = uit.
    await db.update(users).set({ deadlineReminders: false, reminderEmail: false, digest: "uit" }).where(eq(users.id, liv.id));
    await quickAddTodo(liv, "Nog eentje", "2026-11-30");
    await runReminders(now, { send });
    expect((await listNotifications(liv)).filter((n) => n.kind === "reminder")).toHaveLength(2);
    // runReminders loopt alle collega's in de gedeelde testdatabase langs; naast de rest van de tests duurt dat in CI
    // soms langer dan de standaard 5 seconden.
  }, 30_000);

  it("probeert een mislukte mail opnieuw en blijft nieuwe deadlines op dezelfde dag melden", async () => {
    const now = new Date("2028-03-06T09:00:00Z");
    await db.update(users).set({ deadlineReminders: true, reminderEmail: true, digest: "dagelijks" }).where(eq(users.id, liv.id));
    await quickAddTodo(liv, "Eerste deadline", "2028-03-06");
    await quickAddTodo(liv, "Nog open van vorige week", "2028-02-28");
    const mails: string[] = [];
    let failed = false;
    const send = async (to: string, m: { text: string }) => {
      if (to !== liv.email) return;
      if (!failed) {
        failed = true;
        throw new Error("eenmalige verzendfout");
      }
      mails.push(m.text);
    };
    expect((await runReminders(now, { send })).failed).toBe(1);
    await runReminders(now, { send });
    expect(mails).toHaveLength(2);
    expect(mails.filter((m) => m.includes("Nog open van vorige week"))).toHaveLength(1);
    const count = async () => (await listNotifications(liv)).filter((n) => n.kind === "reminder").length;
    const before = await count();
    await quickAddTodo(liv, "Later toegevoegd", "2028-03-06");
    await runReminders(now, { send });
    expect(await count()).toBe(before + 1);
    expect(mails).toHaveLength(2);
  }, 30_000);

  it("doet niets vóór 8 uur", async () => {
    expect(await runReminders(new Date("2026-11-30T05:00:00Z"), { send: async () => {} })).toEqual({ reminders: 0, mails: 0, failed: 0 });
  });
});
