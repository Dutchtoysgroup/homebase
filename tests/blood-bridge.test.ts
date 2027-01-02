// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flatten, freshItems, installBridge, shortcut, trayRows, type Feed } from "../desktop-blood/bridge";

const item = (id: string, extra = {}) => ({ id, read: false, createdAt: "2027-01-02T10:00:0" + id.slice(-1), title: "Titel " + id, body: "Tekst", line: "Regel " + id, href: "/p/" + id, ...extra });
const feed = (items: ReturnType<typeof item>[], userId = "u1"): Feed => ({ userId, unread: items.filter((i) => !i.read).length, items });

describe("de brug van Homebase Blood", () => {
  it("meldt de eerste keer niets, daarna alleen nieuwe ongelezen meldingen, oudste eerst", () => {
    const first = freshItems(feed([item("a1")]), null);
    expect(first.fresh).toEqual([]);
    const next = freshItems(feed([item("a3"), item("a2"), item("a4", { read: true }), item("a5", { silent: true }), item("a1")]), first.seen);
    expect(next.fresh.map((m) => m.id)).toEqual(["a2", "a3"]);
    expect(freshItems(feed([item("a3")]), next.seen).fresh).toEqual([]);
    expect(freshItems(feed([item("b1")], "u2"), next.seen).fresh).toEqual([]);
  });

  it("vertaalt sneltoetsen per platform", () => {
    expect(shortcut("CmdOrCtrl+Shift+T", true)).toEqual({ key: "t", mods: 3 });
    expect(shortcut("CmdOrCtrl+Alt+N", false)).toEqual({ key: "n", mods: 5 });
    expect(shortcut(undefined, true)).toEqual({});
  });

  it("toont in het systeemvak dezelfde regels als de Electron-app", () => {
    const rows = trayRows(feed([item("a1"), item("a2", { read: true })]), null);
    expect(rows[0]).toMatchObject({ off: true });
    expect(rows.find((r) => r?.id === "melding:a1")).toMatchObject({ href: "/p/a1", show: true });
    expect(rows.some((r) => r?.id === "melding:a2")).toBe(false);
    expect(rows.at(-1)).toMatchObject({ do: "quit" });
    expect(trayRows("uit", null)[1]).toMatchObject({ href: "/" });
    const paused = trayRows(null, { mode: "pomo", phase: "focus", startedAt: Date.now(), endsAt: null, pausedMs: 60000, totalMs: 1500000, task: "Taak" } as never);
    expect(paused.map((r) => r?.id)).toEqual(expect.arrayContaining(["focus:resume", "focus:stop"]));
  });

  it("stuurt Windows platte regels zonder verlies van regeleinden en backslashes", () => {
    expect(flatten({ type: "x", data: { rows: [null, { label: "a=b\n\\c", off: true }] } }))
      .toBe("type=x\ndata.rows.length=2\ndata.rows.1.label=a=b\\n\\\\c\ndata.rows.1.off=true");
  });
});

describe("window.homebaseDesktop in Blood", () => {
  type Sent = { type: string; id?: number; data?: Record<string, unknown> };
  let sent: Sent[];
  const native = () => window as unknown as { homebaseDesktop: Record<string, (...a: unknown[]) => unknown>; hbNative(type: string, data?: unknown): void };
  const last = (type: string) => sent.findLast((m) => m.type === type)!;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    sent = [];
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(feed([item("a1")]))));
    // De brug zet vaste eigenschappen op window; elke test krijgt ze opnieuw.
    const define = Object.defineProperty;
    vi.spyOn(Object, "defineProperty").mockImplementation((o, p, d) => define(o, p, o === window ? { ...d, configurable: true } : d));
    installBridge({ origin: location.origin, version: "1.80.0", platform: "darwin", main: true }, (m) => void sent.push(m as Sent));
    vi.restoreAllMocks();
  });

  it("vult het menu en het systeemvak", async () => {
    expect((last("menu").data!.go as unknown[]).length).toBeGreaterThan(6);
    await vi.waitFor(() => expect(last("tray").data!.unread).toBe(1));
  });

  it("geeft antwoorden van de app aan de juiste vraag", async () => {
    const first = native().homebaseDesktop.getUpdateState();
    const second = native().homebaseDesktop.captureKey();
    native().hbNative("reply", { id: last("hotkey").id, value: { current: "" } });
    native().hbNative("reply", { id: last("update").id, value: { status: "idle" } });
    expect(await first).toEqual({ status: "idle" });
    expect(await second).toEqual({ current: "" });
  });

  it("opent alleen adressen binnen Homebase", () => {
    const go = vi.fn((e: Event) => e.preventDefault());
    window.addEventListener("homebase:blood-go", go);
    native().hbNative("act", "go:/inbox");
    native().hbNative("act", "go://voorbeeld.nl");
    native().homebaseDesktop.openWindow("https://voorbeeld.nl");
    window.removeEventListener("homebase:blood-go", go);
    expect(go).toHaveBeenCalledOnce();
    expect(sent.some((m) => m.type === "open")).toBe(false);
  });

  it("meldt een klare update één keer, en niet als de gebruiker dat uitzette", () => {
    native().hbNative("update", { status: "ready", version: "1.81.0" });
    native().hbNative("update", { status: "ready", version: "1.81.0" });
    expect(sent.filter((m) => m.type === "notify")).toHaveLength(1);
    native().homebaseDesktop.setUpdateReminder("tien");
    native().hbNative("update", { status: "ready", version: "1.82.0" });
    expect(sent.filter((m) => m.type === "notify")).toHaveLength(1);
  });

  it("stuurt het geheim van de browseraanmelding nooit mee", async () => {
    const login = native().homebaseDesktop.loginInBrowser({ via: "microsoft" });
    await vi.waitFor(() => expect(last("login")).toBeTruthy());
    const { state, query } = last("login").data as { state: string; query: string };
    const verifier = JSON.parse(sessionStorage.getItem("homebase:blood:inloggen")!) as string;
    expect(state.length).toBeGreaterThan(30);
    expect(query).toContain("via=microsoft");
    expect(query).not.toContain(verifier);
    native().hbNative("reply", { id: last("login").id, value: { ok: true } });
    expect(await login).toEqual({ ok: true });
  });

  it("laat Ongedaan maken aan het tekstveld als de pagina niets doet", () => {
    native().homebaseDesktop.onEditCommand((c: string) => c === "undo");
    native().hbNative("edit", { command: "undo" });
    expect(sent.some((m) => m.type === "edit")).toBe(false);
    native().hbNative("edit", { command: "redo" });
    expect(last("edit").data).toEqual({ command: "redo" });
  });
});
