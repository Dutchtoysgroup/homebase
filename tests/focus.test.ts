import { describe, expect, it } from "vitest";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import {
  advance,
  breakAfter,
  DEFAULT_FOCUS_SETTINGS,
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
  deleteFocusRecord,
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
import { addNote } from "@/lib/notes";
import { runTool } from "@/lib/api/tools";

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

describe("focus: server, API en MCP", () => {
  const stamp = Date.now();
  async function person(name: string): Promise<CurrentUser> {
    const u = await upsertUserFromLogin({ entraOid: null, email: `focus-${name}-${stamp}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  }

  it("een hele ronde: starten met taak, pauzeren, afronden (1 pomo), pauze overslaan, eerder stoppen", async () => {
    const me = await person("ronde");
    const now = Date.now();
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
    const now = Date.now();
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
  });
});
