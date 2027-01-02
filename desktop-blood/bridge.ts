/**
 * window.homebaseDesktop voor Homebase Blood, gedeeld door de Mac- en Windows-app. Dezelfde functies als de preload
 * van de Electron-app (desktop/src/preload.ts), zodat de web-app geen verschil merkt. De native kant doet alleen wat
 * een webpagina niet kan: systeemmeldingen, het menubalk-icoon, menu's, vensters en updates. Wat er getoond wordt,
 * bepaalt dit script, met het rekenwerk van de Electron-app.
 *
 * esbuild maakt er één bestand van (resources.mjs, blood-beta/prepare.mjs). De app zet er `hbConfig` voor.
 */
import { gaMenu, helpMenu, normalizeAccelerator, parseCommands, type DesktopCommand, type FixedEntry, type MenuEntry } from "../desktop/src/ga-menu";
import { focusView, parseFocus, type DesktopFocus } from "../desktop/src/focus-view";
import { t } from "../src/lib/teksten";

export interface Config { origin: string; version: string; platform: "darwin" | "win32"; main: boolean }
type Message = { type: string; id?: number; data?: unknown };
type Melding = { id: string; read: boolean; createdAt: string; title: string; body: string; line: string; href: string | null; silent?: boolean };
export type Feed = { userId: string; unread: number; items: Melding[] };
type FeedState = Feed | "uit" | null;
type Seen = { userId: string; ids: string[] };
type Update = { status: string; version?: string; percent?: number; message?: string };
/** Een regel in een native menu. `do`: wat de app zelf doet; anders komt `id` terug via het event "menu". */
type Row = null | { id?: string; label: string; off?: boolean; key?: string; mods?: number; href?: string; show?: boolean; do?: string };

const SEEN_KEY = "homebase:blood:meldingen";
const REMINDER_KEY = "homebase:blood:updates";
const LOGIN_KEY = "homebase:blood:inloggen";
const ZOOM_KEY = "homebase:blood:zoom";
const CAPTURE = "/vastleggen?venster=1";
const LOCAL = /^\/(?!\/)[^\s\\]*$/;
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** Cmd of Ctrl = 1, Shift = 2, Alt = 4, Control op de Mac = 8. */
export function shortcut(accelerator: string | undefined, mac: boolean): { key?: string; mods?: number } {
  const parts = accelerator ? normalizeAccelerator(accelerator, mac)?.split("+") : undefined;
  const key = parts?.pop();
  if (!key || key.length !== 1) return {};
  const mods = parts!.reduce((sum, p) => sum + ({ cmd: 1, ctrl: mac ? 8 : 1, shift: 2, alt: 4 }[p] ?? 0), 0);
  return { key, mods };
}

/** Welke meldingen nieuw zijn. Bij een andere of eerste gebruiker telt alles wat er al staat als gezien. */
export function freshItems(feed: Feed, seen: Seen | null): { fresh: Melding[]; seen: Seen } {
  const ids = feed.items.map((m) => m.id);
  if (!seen || seen.userId !== feed.userId) return { fresh: [], seen: { userId: feed.userId, ids } };
  const known = new Set(seen.ids);
  const added = feed.items.filter((m) => !known.has(m.id));
  return {
    fresh: added.filter((m) => !m.read && !m.silent).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    seen: { userId: feed.userId, ids: [...seen.ids, ...added.map((m) => m.id)].slice(-500) },
  };
}

/** Het menu van het icoon in de menubalk of het systeemvak (gelijk aan desktop/src/tray.ts). */
export function trayRows(state: FeedState, focus: DesktopFocus | null): Row[] {
  const rows: Row[] = [];
  if (focus) {
    const v = focusView(focus, Date.now());
    rows.push({ label: v.label + (v.paused ? " (" + t("blood.stilgezet") + ")" : "") + (focus.task ? " · " + cut(focus.task, 40) : ""), off: true });
    if (focus.phase === "focus") {
      rows.push(v.paused ? { id: "focus:resume", label: t("blood.doorgaan") } : { id: "focus:pause", label: t("blood.pauzeren") });
      rows.push({ id: "focus:stop", label: t("blood.stoppen") });
    } else rows.push({ id: "focus:skip", label: t("blood.overslaan") });
    rows.push({ id: "go:/focus", label: t("blood.naarFocus"), href: "/focus", show: true }, null);
  }
  if (state === "uit") rows.push({ label: t("blood.nietIngelogd"), off: true }, { id: "go:/", label: t("blood.inloggen"), href: "/", show: true });
  else if (state) {
    rows.push({ label: state.unread === 0 ? t("blood.geenMeldingen") : t(state.unread === 1 ? "blood.eenMelding" : "blood.aantalMeldingen", { aantal: state.unread }), off: true });
    for (const m of state.items.filter((x) => !x.read).slice(0, 5)) {
      rows.push({ id: "melding:" + m.id, label: cut(m.line, 60), href: m.href ?? "/", show: true });
    }
    if (state.unread) rows.push({ id: "gelezen", label: t("blood.allesGelezen") });
  } else rows.push({ label: t("blood.ophalen"), off: true });
  rows.push(
    null,
    { id: "go:/mijn-werk", label: t("mijnWerk.titel"), href: "/mijn-werk", show: true },
    { id: "go:/notities", label: t("notities.titel"), href: "/notities", show: true },
    { id: "go:/focus", label: t("focus.titel"), href: "/focus", show: true },
    { id: "zoeken", label: t("blood.zoeken"), href: "/zoeken", show: true },
    { id: "nieuw", label: t("blood.nieuwePagina"), show: true },
    null,
    { label: t("blood.open"), do: "show" },
    { label: t("blood.controleer"), do: "update" },
    null,
    { label: t("blood.stop"), do: "quit" },
  );
  return rows;
}

/** De Windows-app krijgt regels "pad=waarde" in plaats van JSON: zo is er geen JSON-lezer in de app nodig. */
export function flatten(message: unknown): string {
  const lines: string[] = [];
  const walk = (value: unknown, path: string) => {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) lines.push(path + ".length=" + value.length);
    if (typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, path ? path + "." + k : k);
    else lines.push(path + "=" + String(value).replaceAll("\\", "\\\\").replaceAll("\r", "").replaceAll("\n", "\\n"));
  };
  walk(message, "");
  return lines.join("\n");
}

export function installBridge(config: Config, post: (m: Message) => void) {
  const mac = config.platform === "darwin";
  const waiting = new Map<number, (value: unknown) => void>();
  let next = 0;
  const send = (type: string, data?: unknown) => post({ type, data });
  const ask = <T>(type: string, data?: unknown) =>
    new Promise<T>((resolve) => {
      waiting.set(++next, resolve as (v: unknown) => void);
      post({ type, id: next, data });
    });
  const read = <T>(key: string, store: Storage = localStorage): T | null => {
    try { return JSON.parse(store.getItem(key) ?? "null") as T | null; } catch { return null; }
  };
  const write = (key: string, value: unknown, store: Storage = localStorage) => {
    try { store.setItem(key, JSON.stringify(value)); } catch { /* hoogstens een melding die nog eens komt */ }
  };

  const updates = new Set<(s: Update) => void>();
  const unreads = new Set<(n: { unread: number }) => void>();
  const focusCommands = new Set<(c: string) => void>();
  const notices = new Map<string, { onclick: ((e: Event) => void) | null }>();
  let editHandler: ((c: "undo" | "redo") => unknown) | null = null;
  let commandHandler: ((id: string) => unknown) | null = null;
  let commands: DesktopCommand[] | null = null;
  const clicks = new Map<string, () => void>();
  let keys: { id: string; key: string; mods: number }[] = [];
  let zoom = read<number>(ZOOM_KEY, sessionStorage) ?? 100;
  let feed: FeedState = null;
  let focus: DesktopFocus | null = null;
  let lastTray = "", lastFetch = 0, busy = false, again = false;

  function go(href: string) {
    if (!LOCAL.test(href)) return;
    if (window.dispatchEvent(new CustomEvent("homebase:blood-go", { detail: href, cancelable: true }))) location.assign(href);
  }
  function api(path: string, init?: RequestInit) {
    return fetch(path, { cache: "no-store", ...init, headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}) } });
  }
  async function newPage() {
    const r = await api("/api/desktop/new-page", { method: "POST", body: "{}" }).catch(() => null);
    const href = r?.ok ? ((await r.json()) as { href?: string }).href : null;
    go(href ?? "/");
  }
  function search() {
    // Buiten de werkplek (inlogpagina) is er geen snelzoeken.
    if (document.querySelector(".shell")) window.dispatchEvent(new Event("homebase:search"));
    else go("/zoeken");
  }

  // --- Meldingen -----------------------------------------------------------------------------
  function drawTray() {
    if (!config.main) return;
    const data = { unread: feed && feed !== "uit" ? feed.unread : 0, rows: trayRows(feed, focus) };
    const key = JSON.stringify(data);
    if (key === lastTray) return;
    lastTray = key;
    send("tray", data);
  }
  async function refresh(force = false): Promise<void> {
    if (!config.main || (!force && Date.now() - lastFetch < 3000)) return;
    if (busy) { again = true; return; }
    busy = true;
    lastFetch = Date.now();
    try {
      const r = await api("/api/desktop/notifications");
      if (r.status === 401) feed = "uit";
      else if (r.ok) {
        const f = (await r.json()) as Feed;
        if (typeof f?.userId !== "string" || !Array.isArray(f.items)) return;
        const result = freshItems(f, read<Seen>(SEEN_KEY));
        write(SEEN_KEY, result.seen);
        feed = f;
        if (!(document.visibilityState === "visible" && document.hasFocus())) announce(result.fresh);
        for (const cb of unreads) cb({ unread: f.unread });
      }
      drawTray();
    } catch { /* geen verbinding; volgende ronde opnieuw */ } finally {
      busy = false;
      if (again) { again = false; void refresh(true); }
    }
  }
  function announce(fresh: Melding[]) {
    if (fresh.length > 3) {
      const last = fresh[fresh.length - 1];
      return send("notify", { id: "go:" + (last.href ?? "/"), title: t("blood.nieuweMeldingen", { aantal: fresh.length }), body: last.line });
    }
    for (const m of fresh) send("notify", { id: "melding:" + m.id + "|" + (m.href ?? "/"), title: m.title, body: m.body });
  }
  async function markRead(ids?: string[]) {
    await api("/api/desktop/notifications", { method: "POST", body: JSON.stringify(ids ? { ids } : {}) }).catch(() => null);
    await refresh(true);
  }
  function act(id: string) {
    if (id.startsWith("go:")) return go(id.slice(3));
    if (id.startsWith("focus:")) return focusCommands.forEach((cb) => cb(id.slice(6)));
    if (id.startsWith("melding:")) {
      const [melding, href] = id.slice(8).split("|");
      const item = feed && feed !== "uit" ? feed.items.find((m) => m.id === melding) : undefined;
      void markRead([melding]);
      return go(href ?? item?.href ?? "/");
    }
    if (id === "gelezen") return void markRead();
    if (id === "zoeken") return search();
    if (id === "nieuw") return void newPage();
    if (id.startsWith("web:")) {
      notices.get(id)?.onclick?.(new Event("click"));
      return;
    }
    clicks.get(id)?.();
  }

  // --- Ga-menu en Help ------------------------------------------------------------------------
  function drawMenu() {
    if (!config.main) return;
    clicks.clear();
    keys = [];
    const run = (c: DesktopCommand) => {
      if (commandHandler?.(c.id) === true) return;
      if (c.href) go(c.href);
      else if (c.id === "hulp.toetsen") window.dispatchEvent(new Event("homebase:toetsen"));
    };
    const native = new Map<() => void, string>();
    const own = (name: string) => { const f = () => {}; native.set(f, name); return f; };
    const fixed: FixedEntry[] = [
      { label: t("blood.werkplekMenu"), accelerator: "CmdOrCtrl+Shift+H", click: () => go("/mijn-werk"), covers: ["/", "/mijn-werk"] },
      { label: t("mijnWerk.titel"), click: () => go("/mijn-werk"), covers: ["/mijn-werk"] },
      { label: t("desktop.vastleggen"), click: own("capture") },
      { label: t("notities.titel"), accelerator: "CmdOrCtrl+Shift+T", click: () => go("/notities"), covers: ["/notities"] },
      { label: t("focus.titel"), accelerator: "CmdOrCtrl+Shift+F", click: () => go("/focus"), covers: ["/focus"] },
      { label: t("blood.nieuwePagina"), accelerator: "CmdOrCtrl+Alt+N", click: () => void newPage() },
      "separator",
      { label: t("notities.terug"), accelerator: mac ? "CmdOrCtrl+[" : undefined, click: own("back") },
      { label: t("blood.vooruit"), accelerator: mac ? "CmdOrCtrl+]" : undefined, click: own("forward") },
    ];
    const rows = (entries: MenuEntry[], prefix: string): Row[] =>
      entries.map((e, i) => {
        if ("type" in e) return null;
        const id = prefix + i;
        clicks.set(id, e.click);
        const s = shortcut(e.accelerator, mac);
        if (s.key && !native.has(e.click)) keys.push({ id, key: s.key, mods: s.mods ?? 0 });
        return { label: e.label, ...s, ...(native.has(e.click) ? { do: native.get(e.click) } : { id }) };
      });
    send("menu", { go: rows(gaMenu(fixed, commands, run, mac), "ga"), help: rows(helpMenu(commands, run, mac), "hulp") });
  }

  // --- Updates ---------------------------------------------------------------------------------
  function onUpdate(state: Update) {
    for (const cb of updates) cb(state);
    if (!config.main || state.status !== "ready") return;
    const r = read<{ reminder?: string; day?: string; version?: string }>(REMINDER_KEY) ?? {};
    const day = new Date().toLocaleDateString("sv-SE");
    if (r.version === state.version || r.reminder === "tien" || (r.reminder === "dagelijks" && r.day === day)) return;
    write(REMINDER_KEY, { ...r, day, version: state.version });
    send("notify", { id: "update", title: t("blood.bijgewerkt"), body: t("blood.klaar", { versie: state.version ?? "" }) });
  }

  // --- Inloggen via de gewone browser (RFC 8252, zie desktop/src/browser-login.ts) ---------------
  const base64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  async function loginInBrowser(opts?: { via?: string }) {
    const verifier = base64(crypto.getRandomValues(new Uint8Array(32)));
    const state = base64(crypto.getRandomValues(new Uint8Array(24)));
    const challenge = base64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    const query = new URLSearchParams({ state, challenge, ...(opts?.via === "microsoft" ? { via: "microsoft" } : {}) });
    write(LOGIN_KEY, verifier, sessionStorage);
    return ask<{ ok: boolean; message?: string }>("login", { state, query: query.toString() });
  }
  function exchange(code: string) {
    const verifier = read<string>(LOGIN_KEY, sessionStorage);
    sessionStorage.removeItem(LOGIN_KEY);
    const form = document.createElement("form");
    form.method = "post";
    form.action = "/desktop/login/inwisselen";
    for (const [name, value] of Object.entries({ code, verifier: verifier ?? "" })) {
      const field = document.createElement("input");
      field.type = "hidden";
      field.name = name;
      field.value = value;
      form.append(field);
    }
    document.body.append(form);
    form.submit();
  }

  const on = <T>(set: Set<T>, cb: T) => { set.add(cb); return () => void set.delete(cb); };
  const api2 = {
    version: config.version,
    platform: config.platform,
    blood: true,
    captureKey: (key?: string) => ask("hotkey", typeof key === "string" ? { key } : {}),
    getZoom: () => zoom,
    setZoom: (percent: number) => {
      if (!Number.isFinite(percent)) return;
      zoom = Math.min(200, Math.max(50, Math.round(percent)));
      write(ZOOM_KEY, zoom, sessionStorage);
      send("zoom", { percent: zoom });
    },
    getUpdateState: () => ask<Update>("update", { do: "state" }),
    checkForUpdates: () => ask<Update>("update", { do: "check" }),
    installUpdate: () => ask<Update>("update", { do: "install" }),
    onUpdate: (cb: (s: Update) => void) => on(updates, cb),
    refreshNotifications: () => void refresh(true),
    onNotifications: (cb: (n: { unread: number }) => void) => on(unreads, cb),
    openWindow: (path: string) => { if (LOCAL.test(path)) send("open", { path }); },
    loginInBrowser,
    setUpdateReminder: (reminder: string) => write(REMINDER_KEY, { ...read<object>(REMINDER_KEY), reminder }),
    setTheme: (theme: string) => send("theme", { theme }),
    setFocus: (raw: unknown) => {
      if (!config.main) return;
      focus = parseFocus(raw);
      const v = focus && focusView(focus, Date.now());
      send("focus", focus && v ? { endsAt: focus.endsAt, startedAt: focus.startedAt, pausedMs: focus.pausedMs, totalMs: focus.mode === "pomo" ? focus.totalMs : null, label: v.label + (focus.task ? " · " + cut(focus.task, 40) : "") } : null);
      drawTray();
    },
    onFocusCommand: (cb: (c: string) => void) => on(focusCommands, cb),
    onEditCommand: (cb: typeof editHandler) => { editHandler = cb; return () => { if (editHandler === cb) editHandler = null; }; },
    setCommands: (list: unknown) => { commands = parseCommands(list); drawMenu(); },
    onCommand: (cb: typeof commandHandler) => { commandHandler = cb; return () => { if (commandHandler === cb) commandHandler = null; }; },
  };
  Object.defineProperty(window, "homebaseDesktop", { value: Object.freeze(api2) });

  // Meldingen uit de pagina zelf (de focus-timer) gaan via de app: WKWebView heeft geen Notification.
  class AppNotification extends EventTarget {
    static permission = "granted";
    static requestPermission = async () => "granted";
    onclick: ((e: Event) => void) | null = null;
    private key = "web:" + ++next;
    constructor(title: string, options?: NotificationOptions) {
      super();
      notices.set(this.key, this);
      send("notify", { id: this.key, title: String(title), body: options?.body ?? "" });
    }
    close() { notices.delete(this.key); }
  }
  Object.defineProperty(window, "Notification", { value: AppNotification, configurable: true, writable: true });

  // WKWebView kent window.print() en -webkit-app-region niet: printen en slepen aan de bovenbalk doet de app.
  if (mac) window.print = () => send("print");
  if (mac) window.addEventListener("mousedown", (e) => {
    const target = e.target as Element | null;
    if (e.button || !target?.closest?.(".topbar, .mobile-bar") || target.closest("a, button, input, select, textarea, form, label, [role=button], [contenteditable=true], [draggable=true]")) return;
    send("drag", { double: e.detail === 2 });
  });

  // Op Windows krijgt de pagina een sneltoets eerst. Deed die er niets mee, dan is hij voor het menu.
  if (!mac) window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.repeat) return;
    const mods = (e.ctrlKey ? 1 : 0) + (e.shiftKey ? 2 : 0) + (e.altKey ? 4 : 0);
    const code = e.code.replace(/^(Key|Digit)/, "").toLowerCase();
    const hit = keys.find((k) => k.mods === mods && (k.key === e.key.toLowerCase() || k.key === code));
    if (!hit) return;
    e.preventDefault();
    act(hit.id);
  });

  // --- Van de app naar de pagina ----------------------------------------------------------------
  Object.defineProperty(window, "hbNative", {
    value: (type: string, data: never) => {
      const d = data as { id?: number; value?: unknown; percent?: number; command?: "undo" | "redo"; code?: string } & Update & string;
      if (type === "reply") { waiting.get(d.id!)?.(d.value); waiting.delete(d.id!); }
      else if (type === "act") act(d);
      else if (type === "update") onUpdate(d);
      else if (type === "code") exchange(d.code!);
      else if (type === "wake") void refresh();
      else if (type === "zoom") {
        if (zoom === d.percent) return;
        zoom = d.percent!;
        write(ZOOM_KEY, zoom, sessionStorage);
        window.dispatchEvent(new Event("resize"));
      } else if (type === "edit") {
        let handled = false;
        try { handled = editHandler?.(d.command!) === true; } catch { /* dan doet het venster het */ }
        if (!handled) send("edit", { command: d.command });
      }
    },
  });

  if (config.main) {
    const start = () => { drawMenu(); drawTray(); void refresh(true); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
    else start();
    window.addEventListener("online", () => void refresh());
  }
}

declare const hbConfig: Config | undefined;
type Native = {
  webkit?: { messageHandlers?: { homebase?: { postMessage(m: unknown): void } } };
  chrome?: { webview?: { postMessage(m: unknown): void; addEventListener(type: "message", cb: (e: MessageEvent) => void): void } };
  hbNative(type: string, data: unknown): void;
};
if (typeof hbConfig !== "undefined" && window === window.top && location.origin === hbConfig.origin) {
  const native = window as unknown as Native;
  const mac = native.webkit?.messageHandlers?.homebase;
  const edge = native.chrome?.webview;
  if (mac) installBridge(hbConfig, (m) => mac.postMessage(m));
  else if (edge) {
    installBridge(hbConfig, (m) => edge.postMessage(flatten(m)));
    edge.addEventListener("message", (e) => native.hbNative(e.data.type, e.data.data));
  }
}
