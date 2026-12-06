import { describe, expect, it } from "vitest";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import {
  advance,
  breakAfter,
  chartPeriod,
  DEFAULT_FOCUS_SETTINGS,
  desktopFocus,
  focusChart,
  manualPomos,
  formatClock,
  formatFocusTime,
  freshFocus,
  parseFocusSettings,
  pomosFor,
  presetOf,
  remainingMs,
  stopRecord,
  type FocusTimer,
} from "@/lib/focus-model";
import {
  addFocusRecord,
  deleteFocusRecord,
  focusStatistics,
  finishFocusPhase,
  getFocus,
  listFocusRecords,
  pauseFocus,
  resumeFocus,
  saveFocusSettings,
  setFocusTask,
  skipBreak,
  startFocus,
  stopFocus,
} from "@/lib/focus";
import { addNote, manageNoteLists } from "@/lib/notes";
import { runTool } from "@/lib/api/tools";
import { focusView, parseFocus } from "../desktop/src/focus-view";

const MIN = 60_000;
const T0 = Date.parse("2026-12-02T09:00:00Z");
const S = DEFAULT_FOCUS_SETTINGS;
const running = (over: Partial<FocusTimer> = {}): FocusTimer => ({ ...freshFocus(S), startedAt: new Date(T0).toISOString(), ...over });

describe("focus: model", () => {
  it("pomo's: 25 min = 1, 50 min = 2; lange pauze na 4 pomo's; snelle keuzes", () => {
    expect([pomosFor(25), pomosFor(50), pomosFor(30), pomosFor(45), pomosFor(10)]).toEqual([1, 2, 1, 2, 1]);
    expect(breakAfter(S, 1)).toEqual({ phase: "short", minutes: 5 });
    expect(breakAfter(S, 4)).toEqual({ phase: "long", minutes: 15 });
    expect(presetOf({ focusMinutes: 50, shortBreakMinutes: 10 })).toBe("50");
    expect(presetOf({ focusMinutes: 40, shortBreakMinutes: 8 })).toBeNull();
    expect(parseFocusSettings({ focusMinutes: 999, shortBreakMinutes: "10", ambient: "disco", dailyGoal: -3 })).toMatchObject({ focusMinutes: 180, shortBreakMinutes: 10, ambient: "none", dailyGoal: 0 });
    expect(formatClock(25 * MIN)).toBe("25:00");
    expect(formatClock(65 * MIN + 1)).toBe("1:05:01");
    expect(formatFocusTime(100 * 60)).toBe("1u 40m");
  });

  it("pauzeren telt niet mee; afgelopen focus wordt een record en de pauze staat klaar", () => {
    const t = running({ pausedMs: 3 * MIN });
    expect(remainingMs(t, T0 + 10 * MIN)).toBe(18 * MIN);
    // Nog niet voorbij: niets.
    expect(advance(t, S, T0 + 27 * MIN, true)).toEqual({ record: null, next: t });
    const done = advance(t, S, T0 + 30 * MIN, true);
    expect(done.record).toMatchObject({ seconds: 25 * 60, pomos: 1, mode: "pomo" });
    expect(done.record!.endedAt.getTime()).toBe(T0 + 28 * MIN);
    expect(done.next).toMatchObject({ phase: "short", minutes: 5, startedAt: null, cycle: 1 });
  });

  it("50 minuten telt als 2; de lange pauze komt na genoeg pomo's en zet de telling terug", () => {
    const s50 = { ...S, focusMinutes: 50, shortBreakMinutes: 10 };
    const first = advance(running({ minutes: 50, cycle: 2 }), s50, T0 + 51 * MIN, true);
    expect(first.record!.pomos).toBe(2);
    expect(first.next).toMatchObject({ phase: "long", minutes: 15, cycle: 4 });
    const longBreak = advance({ ...first.next!, startedAt: new Date(T0 + 51 * MIN).toISOString() }, s50, T0 + 70 * MIN, false);
    expect(longBreak.next).toMatchObject({ phase: "focus", minutes: 50, startedAt: null, cycle: 0 });
  });

  it("vanzelf starten: pauze loopt door als niemand kijkt, de volgende focus alleen als iemand kijkt", () => {
    const auto = { ...S, autoStartBreak: true, autoStartFocus: true };
    // Niemand keek: focus voorbij om 25, pauze tot 30; om 40 staat de focus klaar maar loopt niet.
    const away = advance(running(), auto, T0 + 40 * MIN, false);
    expect(away.record!.pomos).toBe(1);
    expect(away.next).toMatchObject({ phase: "focus", startedAt: null, cycle: 1 });
    // Tijdens de pauze: die loopt al, vanaf het einde van de focus.
    const during = advance(running(), auto, T0 + 27 * MIN, false);
    expect(during.next).toMatchObject({ phase: "short", startedAt: new Date(T0 + 25 * MIN).toISOString() });
    // Iemand kijkt als de pauze klaar is: de volgende focus start meteen.
    const present = advance(during.next!, auto, T0 + 30 * MIN, true);
    expect(present.next).toMatchObject({ phase: "focus", startedAt: new Date(T0 + 30 * MIN).toISOString() });
  });

  it("eerder stoppen: vanaf 5 minuten focustijd, zonder pomo; korter of een pauze telt niet", () => {
    expect(stopRecord(running(), T0 + 4 * MIN)).toBeNull();
    expect(stopRecord(running(), T0 + 12 * MIN)).toMatchObject({ seconds: 12 * 60, pomos: 0 });
    expect(stopRecord(running({ phase: "short", minutes: 5 }), T0 + 5 * MIN)).toBeNull();
    // De stopwatch stopt vanzelf na 4 uur.
    const sw = running({ mode: "stopwatch", minutes: null });
    expect(advance(sw, S, T0 + 3 * 60 * MIN, false).next).toBe(sw);
    expect(advance(sw, S, T0 + 5 * 60 * MIN, false)).toMatchObject({ record: { seconds: 4 * 3600, pomos: 0, mode: "stopwatch" }, next: null });
  });
});

describe("focus: handmatig en statistieken (model)", () => {
  it("handmatig: een pomo per 25 minuten, afgerond; stopwatch nooit", () => {
    expect([manualPomos(50, "pomo"), manualPomos(25, "pomo"), manualPomos(12, "pomo"), manualPomos(40, "pomo"), manualPomos(90, "stopwatch")]).toEqual([2, 1, 0, 2, 0]);
  });

  it("perioden: week van maandag t/m zondag, maand, jaar, en verschuiven", () => {
    // 2 december 2026 is een woensdag.
    expect(chartPeriod("week", "2026-12-02")).toEqual({ from: "2026-11-30", to: "2026-12-07", label: "30 nov – 6 dec 2026" });
    expect(chartPeriod("week", "2026-12-02", 1).from).toBe("2026-12-07");
    expect(chartPeriod("month", "2026-12-02")).toEqual({ from: "2026-12-01", to: "2027-01-01", label: "december 2026" });
    expect(chartPeriod("month", "2026-01-15", -1)).toMatchObject({ from: "2025-12-01", to: "2026-01-01" });
    expect(chartPeriod("year", "2026-12-02", -1)).toEqual({ from: "2025-01-01", to: "2026-01-01", label: "2025" });
  });

  it("grafiek: per dag, per uur naar rato (pauzes eruit), per taak met Overig en Zonder taak", () => {
    const utc = (ms: number) => ({ day: new Date(ms).toISOString().slice(0, 10), hour: new Date(ms).getUTCHours() });
    const rec = (start: string, end: string, seconds: number, pomos: number, pageId: string | null = null) => ({ startedAt: start, endedAt: end, seconds, pomos, pageId, pageTitle: pageId ? `Taak ${pageId}` : null });
    const period = chartPeriod("week", "2026-12-02");
    const c = focusChart(
      [
        // 9:40–10:30, 50 min focus: 20 min in uur 9, 30 in uur 10.
        rec("2026-11-30T09:40:00Z", "2026-11-30T10:30:00Z", 3000, 2, "a"),
        // 14:00–15:00 met 30 min pauze: 30 min focus, verdeeld over uur 14.
        rec("2026-12-02T14:00:00Z", "2026-12-02T15:00:00Z", 1800, 0),
        // Buiten de week: telt niet.
        rec("2026-12-08T09:00:00Z", "2026-12-08T09:25:00Z", 1500, 1, "a"),
        ...["b", "c", "d", "e", "f", "g", "h"].map((id, i) => rec(`2026-12-03T0${i}:00:00Z`, `2026-12-03T0${i}:10:00Z`, 600 - i, 0, id)),
      ],
      "week",
      period,
      utc,
    );
    expect(c.buckets.map((b) => b.label)).toEqual(["ma", "di", "wo", "do", "vr", "za", "zo"]);
    expect(c.buckets[0]).toMatchObject({ key: "2026-11-30", seconds: 3000, pomos: 2 });
    expect(c.buckets[2].seconds).toBe(1800);
    expect(c.hours[9]).toBe(1200);
    expect(c.hours[10]).toBe(1800);
    expect(c.hours[14]).toBe(1800);
    expect(c.totalSeconds).toBe(3000 + 1800 + [0, 1, 2, 3, 4, 5, 6].reduce((s, i) => s + 600 - i, 0));
    expect(c.totalPomos).toBe(2);
    expect(c.activeDays).toBe(3);
    expect(c.tasks.map((t) => t.title)).toEqual(["Taak a", "Taak b", "Taak c", "Taak d", "Taak e", "Taak f", "Overig (2 taken)", "Zonder taak"]);
    // Jaar: per maand.
    const y = focusChart([rec("2026-03-05T10:00:00Z", "2026-03-05T10:25:00Z", 1500, 1)], "year", chartPeriod("year", "2026-06-01"), utc);
    expect(y.buckets).toHaveLength(12);
    expect(y.buckets[2]).toMatchObject({ label: "mrt", seconds: 1500, pomos: 1 });
  });
});

describe("focus: per lijst (model)", () => {
  it("telt per lijst met de taken erin; zonder taak apart; na 6 lijsten Overig", () => {
    const utc = (ms: number) => ({ day: new Date(ms).toISOString().slice(0, 10), hour: new Date(ms).getUTCHours() });
    const rec = (h: number, seconds: number, pageId: string | null, list: string | null) => ({
      startedAt: `2026-12-01T${String(h).padStart(2, "0")}:00:00Z`,
      endedAt: `2026-12-01T${String(h).padStart(2, "0")}:50:00Z`,
      seconds,
      pomos: 0,
      pageId,
      pageTitle: pageId ? `Taak ${pageId}` : null,
      list: list ? { key: list, name: `Lijst ${list}`, color: list === "werk" ? "green" : null } : null,
    });
    const c = focusChart(
      [rec(8, 1500, "a", "werk"), rec(9, 3000, "b", "werk"), rec(10, 1500, "a", "werk"), rec(11, 600, "c", "school"), rec(12, 900, null, null), ...["l1", "l2", "l3", "l4", "l5", "l6"].map((l, i) => rec(13 + i, 100 - i, `t${l}`, l))],
      "week",
      chartPeriod("week", "2026-12-02"),
      utc,
    );
    expect(c.lists[0]).toMatchObject({ key: "werk", name: "Lijst werk", color: "green", seconds: 6000, tasks: [{ title: "Taak a", seconds: 3000 }, { title: "Taak b", seconds: 3000 }] });
    expect(c.lists[1]).toMatchObject({ key: "school", seconds: 600 });
    expect(c.lists).toHaveLength(7);
    expect(c.lists[6]).toMatchObject({ key: "overig", name: "Overig (2 lijsten)", seconds: 96 + 95, other: true });
    expect(c.withoutTaskSeconds).toBe(900);
  });
});

describe("focus: timer in de menubalk van de desktop-app", () => {
  it("van de stand in de web-app naar de tekst in de menubalk, met klokverschil, pauze, stopwatch en voortgang", () => {
    const local = 1_000_000;
    // De server loopt 30 s voor: de app krijgt tijden op zijn eigen klok.
    const t = running({ startedAt: new Date(T0).toISOString() });
    const f = desktopFocus(t, T0 + 10 * MIN, local - 30_000, "Moodboard")!;
    expect(f).toMatchObject({ phase: "focus", mode: "pomo", endsAt: local - 30_000 + 15 * MIN, pausedMs: null, totalMs: 25 * MIN, task: "Moodboard" });
    const parsed = parseFocus(JSON.parse(JSON.stringify(f)))!;
    expect(focusView(parsed, local - 30_000)).toMatchObject({ clock: "15:00", label: "Focus", paused: false, done: false });
    expect(focusView(parsed, local - 30_000).progress).toBeCloseTo(0.4);
    expect(focusView(parsed, local - 30_000 + 16 * MIN)).toMatchObject({ clock: "00:00", done: true });
    // Stilgezet: de tijd blijft staan.
    const p = parseFocus(desktopFocus({ ...t, pausedAt: new Date(T0 + 5 * MIN).toISOString() }, T0 + 9 * MIN, local, null))!;
    expect(focusView(p, local + 60 * MIN)).toMatchObject({ clock: "20:00", paused: true });
    // Stopwatch telt op; pauze heet zo.
    const sw = parseFocus(desktopFocus(running({ mode: "stopwatch", minutes: null }), T0 + 65 * MIN, local, null))!;
    expect(focusView(sw, local + 1000)).toMatchObject({ clock: "1:05:01", label: "Stopwatch", progress: null });
    expect(focusView(parseFocus(desktopFocus(running({ phase: "short", minutes: 5 }), T0, local, null))!, local).label).toBe("Korte pauze");
    // Niets lopen, of iets wat niet klopt: niets in de menubalk.
    expect(desktopFocus(freshFocus(S), T0, local, null)).toBeNull();
    expect(parseFocus({ phase: "focus", mode: "pomo" })).toBeNull();
    expect(parseFocus({ phase: "<b>", mode: "pomo", endsAt: 1 })).toBeNull();
    expect(parseFocus({ phase: "focus", mode: "pomo", endsAt: 5, task: "x".repeat(500) })!.task).toHaveLength(200);
  });

  it("de instelling staat standaard aan en is uit te zetten", () => {
    expect(DEFAULT_FOCUS_SETTINGS.menuBar).toBe(true);
    expect(parseFocusSettings({ menuBar: false }).menuBar).toBe(false);
  });
});

describe("focus: server, API en MCP", () => {
  const stamp = Date.now();
  async function person(name: string): Promise<CurrentUser> {
    const u = await upsertUserFromLogin({ entraOid: null, email: `focus-${name}-${stamp}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  }

  it("een hele ronde: starten met taak, pauzeren, afronden (1 pomo), pauze overslaan, eerder stoppen", async () => {
    const me = await person("ronde");
    // Vaste tijd midden op de dag: met de echte klok viel "vandaag" na 23:10 over middernacht (CI rond 23:40).
    const now = new Date("2026-06-15T08:00:00Z").getTime();
    const task = await addNote(me, { title: "Moodboard", deadline: null, list: undefined });
    expect((await getFocus(me, now)).timer).toBeNull();

    let f = await startFocus(me, { pageId: task.id }, now);
    expect(f.timer).toMatchObject({ phase: "focus", minutes: 25, pageId: task.id });
    expect(f.task).toEqual({ id: task.id, title: "Moodboard" });
    await expect(startFocus(me, {}, now + 1000)).rejects.toThrow(/loopt al/);
    await pauseFocus(me, now + 10 * MIN);
    f = await resumeFocus(me, now + 12 * MIN);
    expect(f.timer!.pausedMs).toBe(2 * MIN);

    // Te vroeg melden telt niet; op tijd wel, en maar één keer.
    expect((await finishFocusPhase(me, f.timer!.startedAt!, now + 20 * MIN)).completed).toBeNull();
    const done = await finishFocusPhase(me, f.timer!.startedAt!, now + 27 * MIN);
    expect(done.completed).toEqual({ phase: "focus", pomos: 1 });
    expect(done.focus.timer).toMatchObject({ phase: "short", startedAt: null, cycle: 1 });
    expect(done.focus.stats).toMatchObject({ todayPomos: 1, todaySeconds: 25 * 60, totalPomos: 1 });
    expect((await finishFocusPhase(me, f.timer!.startedAt!, now + 28 * MIN)).completed).toBeNull();
    expect((await listFocusRecords(me)).records).toHaveLength(1);

    f = await skipBreak(me, now + 28 * MIN);
    expect(f.timer).toMatchObject({ phase: "focus", startedAt: null, cycle: 1, pageId: task.id });
    await startFocus(me, {}, now + 30 * MIN);
    // Na 3 minuten stoppen: niet bewaard. Daarna 10 minuten: wel, zonder pomo.
    expect((await stopFocus(me, now + 33 * MIN)).saved).toBeNull();
    await startFocus(me, {}, now + 40 * MIN);
    const stopped = await stopFocus(me, now + 50 * MIN);
    expect(stopped.saved).toEqual({ seconds: 600 });
    expect(stopped.focus.stats).toMatchObject({ todayPomos: 1, todaySeconds: 35 * 60 });
    const { records } = await listFocusRecords(me);
    expect(records.map((r) => [r.pomos, r.seconds, r.pageTitle])).toEqual([
      [0, 600, "Moodboard"],
      [1, 1500, "Moodboard"],
    ]);
  });

  it("niemand keek: een afgelopen focus wordt bij het volgende verzoek afgerond; 50 minuten = 2 pomo's", async () => {
    const me = await person("weg");
    // Een vast moment midden op de dag: met "nu" ging de test 's avonds mis, omdat 3 uur later al morgen is.
    const now = new Date("2026-06-15T08:00:00Z").getTime();
    let f = await saveFocusSettings(me, { focusMinutes: 50, shortBreakMinutes: 10, dailyGoal: 6 }, now);
    expect(f.settings).toMatchObject({ focusMinutes: 50, shortBreakMinutes: 10 });
    await startFocus(me, {}, now);
    f = await getFocus(me, now + 3 * 60 * MIN);
    expect(f.stats).toMatchObject({ todayPomos: 2, todaySeconds: 50 * 60, goal: 6 });
    expect(f.timer).toMatchObject({ phase: "short", minutes: 10, startedAt: null });
    // Instellingen veranderen: wat klaarstaat, krijgt de nieuwe lengte.
    f = await saveFocusSettings(me, { shortBreakMinutes: 5, focusMinutes: 25 }, now + 3 * 60 * MIN);
    expect(f.timer).toMatchObject({ phase: "short", minutes: 5 });
    // Stopwatch: telt op, geen pomo.
    await skipBreak(me, now + 3 * 60 * MIN);
    await startFocus(me, { mode: "stopwatch" }, now + 3 * 60 * MIN);
    const sw = await stopFocus(me, now + 3 * 60 * MIN + 20 * MIN);
    expect(sw.saved).toEqual({ seconds: 1200 });
    expect(sw.focus.stats.totalPomos).toBe(2);
  });

  it("records zijn van jezelf; een taak van een ander kun je niet koppelen", async () => {
    const a = await person("a");
    const b = await person("b");
    const now = Date.now();
    const geheim = await addNote(b, { title: "Van B" });
    await expect(setFocusTask(a, geheim.id, now)).rejects.toThrow();
    await startFocus(a, {}, now);
    await stopFocus(a, now + 6 * MIN);
    const [rec] = (await listFocusRecords(a)).records;
    await expect(deleteFocusRecord(b, rec.id)).rejects.toThrow();
    expect((await listFocusRecords(b)).records).toHaveLength(0);
    await deleteFocusRecord(a, rec.id);
    expect((await listFocusRecords(a)).records).toHaveLength(0);
  });

  it("handmatig toevoegen: telt mee, geen overlap, niet in de toekomst, 5 min tot 12 uur; statistieken", async () => {
    const me = await person("handmatig");
    const now = Date.now();
    const at = (minAgo: number) => new Date(now - minAgo * MIN).toISOString();
    const task = await addNote(me, { title: "Rapport" });
    const r = await addFocusRecord(me, { startedAt: at(180), endedAt: at(130), pageId: task.id }, now);
    expect(r.record).toMatchObject({ seconds: 3000, pomos: 2, mode: "pomo", pageTitle: "Rapport" });
    expect(r.focus.stats).toMatchObject({ totalPomos: 2, totalSeconds: 3000 });
    await expect(addFocusRecord(me, { startedAt: at(150), endedAt: at(100) }, now)).rejects.toThrow(/overlapt/);
    await expect(addFocusRecord(me, { startedAt: at(20), endedAt: at(-30) }, now)).rejects.toThrow(/toekomst/);
    await expect(addFocusRecord(me, { startedAt: at(20), endedAt: at(17) }, now)).rejects.toThrow(/5 minuten/);
    await expect(addFocusRecord(me, { startedAt: at(60 * 14), endedAt: at(60) }, now)).rejects.toThrow(/12 uur/);
    // Aansluitend mag wel; stopwatch zonder pomo.
    expect((await addFocusRecord(me, { startedAt: at(130), endedAt: at(110), mode: "stopwatch" }, now)).record.pomos).toBe(0);
    // Niet over de focus die nu loopt heen.
    await startFocus(me, {}, now - 10 * MIN);
    await expect(addFocusRecord(me, { startedAt: at(15), endedAt: at(5) }, now)).rejects.toThrow(/nu loopt/);
    await stopFocus(me, now - 9 * MIN);

    const stats = await focusStatistics(me, "week");
    expect(stats.totalSeconds).toBeGreaterThanOrEqual(3000);
    expect(stats.tasks.find((t) => t.title === "Rapport")?.seconds).toBe(3000);
    // Per lijst: de taak staat in Postvak In (geen lijst); een taak in een takenlijst krijgt die lijst met kleur.
    expect(stats.lists.find((l) => l.name === "Postvak In")?.tasks[0]).toMatchObject({ title: "Rapport", seconds: 3000 });
    await manageNoteLists(me, { action: "create_list", name: "Stage", type: "task", color: "purple" });
    const stageTask = await addNote(me, { title: "Verslag", list: "Stage" });
    await addFocusRecord(me, { startedAt: at(300), endedAt: at(275), pageId: stageTask.id }, now);
    const st2 = await focusStatistics(me, "month", new Date(now).toISOString().slice(0, 10));
    expect(st2.lists.find((l) => l.name === "Stage")).toMatchObject({ color: "purple", seconds: 1500, tasks: [{ title: "Verslag", seconds: 1500 }] });
    expect(st2.withoutTaskSeconds).toBe(20 * 60);
    expect(stats.buckets).toHaveLength(7);
    expect(stats.hours.reduce((a, b) => a + b, 0)).toBe(stats.totalSeconds);
  });

  it("API en MCP: get_focus, start_focus, stop_focus, update_focus_settings, list_focus_records", async () => {
    const me = await person("mcp");
    const s = (await runTool(me, "update_focus_settings", { preset: "50" })) as { settings: { focusMinutes: number; shortBreakMinutes: number } };
    expect(s.settings).toMatchObject({ focusMinutes: 50, shortBreakMinutes: 10 });
    const started = (await runTool(me, "start_focus", {})) as { timer: { minutes: number; running: boolean } };
    expect(started.timer).toMatchObject({ minutes: 50, running: true });
    const status = (await runTool(me, "get_focus", {})) as { timer: { phase: string; remaining: string } };
    expect(status.timer.phase).toBe("Focus");
    await runTool(me, "pause_focus", {});
    await runTool(me, "resume_focus", {});
    const stopped = (await runTool(me, "stop_focus", {})) as { saved: unknown };
    expect(stopped.saved).toBeNull();
    expect(((await runTool(me, "list_focus_records", {})) as { records: unknown[] }).records).toHaveLength(0);
    const added = (await runTool(me, "add_focus_record", { startedAt: new Date(Date.now() - 60 * MIN).toISOString(), endedAt: new Date(Date.now() - 35 * MIN).toISOString() })) as { record: { pomos: number }; stats: { todayPomos: number } };
    expect(added.record.pomos).toBe(1);
    const st = (await runTool(me, "get_focus_statistics", { range: "month" })) as { totalPomos: number; period: { label: string } };
    expect(st.totalPomos).toBe(1);
  });
});

describe("focus: bugcheck groep C", () => {
  const stampC = Date.now();
  async function who(name: string): Promise<CurrentUser> {
    const u = await upsertUserFromLogin({ entraOid: null, email: `focus-c-${name}-${stampC}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  }

  it("korter dan 5 minuten is geen focus: start_focus weigert het, startFocus maakt er 5 van", async () => {
    const me = await who("kort");
    const now = Date.now() - 60 * MIN;
    await expect(runTool(me, "start_focus", { minutes: 1 })).rejects.toThrow();
    const f = await startFocus(me, { minutes: 1 }, now);
    expect(f.timer!.minutes).toBe(5);
    expect((await getFocus(me, now + 2 * MIN)).stats.totalPomos).toBe(0);
  });

  it("handmatig toevoegen: een focus die afliep terwijl niemand keek, wordt eerst afgerond (en telt voor de overlap)", async () => {
    const me = await who("pauze");
    const now = Date.now();
    const at = (minAgo: number) => new Date(now - minAgo * MIN).toISOString();
    // 25 minuten focus, 2 uur geleden gestart; niemand keek.
    await startFocus(me, {}, now - 120 * MIN);
    // Ná het einde van die focus: mag.
    const r = await addFocusRecord(me, { startedAt: at(60), endedAt: at(40) }, now);
    expect(r.record.seconds).toBe(20 * 60);
    expect((await listFocusRecords(me)).records.map((x) => x.seconds)).toEqual([20 * 60, 25 * 60]);
    // 1 pomo voor de afgeronde focus van 25 minuten, 1 voor het record van 20 minuten (afgerond).
    expect(r.focus.stats.totalPomos).toBe(2);
    // Over die afgeronde focus heen: overlap met het record, niet met "de focus die nu loopt".
    await expect(addFocusRecord(me, { startedAt: at(115), endedAt: at(105) }, now)).rejects.toThrow(/overlapt met een focusrecord/);
  });

  it("tabbladen: een nieuwe stand gaat naar de andere tabbladen (stoppen in het ene, stil in het andere)", async () => {
    const { vi } = await import("vitest");
    vi.doMock("@/components/Toast", () => ({ showToast: () => {} }));
    const g = globalThis as { document?: unknown };
    const hadDocument = "document" in g;
    if (!hadDocument) g.document = {};
    try {
      vi.resetModules();
      const tabA = await import("@/components/focus/focus-store");
      vi.resetModules();
      const tabB = await import("@/components/focus/focus-store");
      expect(tabA).not.toBe(tabB);
      tabB.listenToOtherTabs();
      const base = { settings: S, task: null, stats: { todayPomos: 0, todaySeconds: 0, totalPomos: 0, totalSeconds: 0, goal: 8 } };
      const running = { ...base, timer: { ...freshFocus(S), startedAt: new Date(T0).toISOString() }, serverNow: new Date(T0 + 1000).toISOString() };
      tabA.setFocusSnapshot(running);
      await new Promise((r) => setTimeout(r, 50));
      // Tab B kent nu de lopende focus...
      expect(tabB.snapshotForTest()?.timer?.startedAt).toBe(running.timer.startedAt);
      // ...en na stoppen in tab A ook dat hij gestopt is (de klaarstaande focus loopt niet), dus geen eindgeluid.
      tabA.setFocusSnapshot({ ...base, timer: freshFocus(S), serverNow: new Date(T0 + 5 * MIN).toISOString() });
      await new Promise((r) => setTimeout(r, 50));
      expect(tabB.snapshotForTest()?.timer).toMatchObject({ phase: "focus", startedAt: null });
      // Een oudere stand uit een ander tabblad overschrijft geen nieuwere.
      tabA.setFocusSnapshot(running);
      await new Promise((r) => setTimeout(r, 50));
      expect(tabB.snapshotForTest()?.timer?.startedAt).toBeNull();
    } finally {
      if (!hadDocument) delete g.document;
      vi.doUnmock("@/components/Toast");
      vi.resetModules();
    }
  });
});

describe("focus: desktop-app zonder venster (groep L)", () => {
  it("afgelopen zonder venster: de app geeft zelf een melding (één keer bepaald door endsAt), anders niet", async () => {
    const { endNotice } = await import("../desktop/src/focus-view");
    const local = 2_000_000;
    const t = running({ startedAt: new Date(T0).toISOString() });
    const f = parseFocus(JSON.parse(JSON.stringify(desktopFocus(t, T0, local, "Moodboard", true))))!;
    const end = f.endsAt!;
    expect(end).toBe(local + 25 * MIN);
    // Nog niet afgelopen, of er is een venster (dan doet de web-app het): geen melding.
    expect(endNotice(f, end - 1000, false)).toBeNull();
    expect(endNotice(f, end + 1000, true)).toBeNull();
    // Afgelopen zonder venster: wel.
    expect(endNotice(f, end + 1000, false)).toEqual({ title: "Focus klaar", body: "Moodboard: tijd voor een pauze. Open Homebase om verder te gaan." });
    // Pauze voorbij.
    const pauze = parseFocus(desktopFocus(running({ phase: "short", minutes: 5 }), T0, local, null))!;
    expect(endNotice(pauze, local + 6 * MIN, false)?.title).toBe("Pauze voorbij");
    // Stilgezet, stopwatch of meldingen uit: nooit.
    const stil = parseFocus(desktopFocus({ ...t, pausedAt: new Date(T0 + 5 * MIN).toISOString() }, T0 + 6 * MIN, local, null))!;
    expect(endNotice(stil, local + 60 * MIN, false)).toBeNull();
    expect(endNotice(parseFocus(desktopFocus(running({ mode: "stopwatch", minutes: null }), T0, local, null))!, local + 60 * MIN, false)).toBeNull();
    expect(endNotice(parseFocus(desktopFocus(t, T0, local, null, false))!, end + 1000, false)).toBeNull();
  });

  it("de instelling meldingen gaat mee naar de app; een oudere web-app zonder het veld betekent: aan", () => {
    const local = 1_000_000;
    expect(desktopFocus(running(), T0, local, null)!.notify).toBe(true);
    expect(desktopFocus(running(), T0, local, null, false)!.notify).toBe(false);
    expect(parseFocus({ phase: "focus", mode: "pomo", endsAt: 5 })!.notify).toBe(true);
    expect(parseFocus({ phase: "focus", mode: "pomo", endsAt: 5, notify: false })!.notify).toBe(false);
    expect(parseFocus({ phase: "focus", mode: "pomo", endsAt: 5, notify: "nee" })!.notify).toBe(true);
  });
});
