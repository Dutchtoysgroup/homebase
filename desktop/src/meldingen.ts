/**
 * Meldingen in de app: systeemmeldingen (macOS en Windows), de teller op het Dock-icoon (macOS) of een stip op het
 * taakbalk-icoon (Windows), en de gegevens voor het menubalk-icoon (tray.ts).
 *
 * De app vraagt zelf elke 45 seconden /api/desktop/notifications op, met de inlogcookie van het venster. Zo werkt het
 * ook als het venster dicht is. Welke meldingen al getoond zijn, staat in meldingen.json in de app-map: een melding
 * komt nooit twee keer, en na (opnieuw) inloggen tonen we de bestaande meldingen niet alsnog.
 */
import { app, nativeImage, net, Notification, powerMonitor, session, type BrowserWindow, type NativeImage } from "electron";
import fs from "node:fs";
import path from "node:path";

export type Melding = { id: string; read: boolean; createdAt: string; title: string; body: string; line: string; href: string | null; /** Geen systeemmelding voor deze soort (Instellingen › Meldingen). */ silent?: boolean };
export type Feed = { userId: string; unread: number; items: Melding[] };
/** null: nog niet bekend; "uit": niet ingelogd. */
export type FeedState = Feed | "uit" | null;

const POLL_MS = 45_000;
/** Korte afkoeltijd zodat snelle focus/load-gebeurtenissen achter elkaar niet dubbel ophalen. */
const MIN_REFRESH_GAP_MS = 3_000;
/** Meer nieuwe meldingen tegelijk dan dit worden één samenvattende melding. */
const MAX_LOS = 3;
const KEEP_SEEN = 500;

type Seen = { userId: string; ids: string[] };

export interface MeldingenDeps {
  home: string;
  getWindow(): BrowserWindow | null;
  /** Venster naar voren en dit pad openen (bijvoorbeeld /p/…). */
  open(href: string): void;
  onChange(state: FeedState): void;
}

let deps: MeldingenDeps;
let state: FeedState = null;
let lastKey = "";
let lastFetchAt = 0;
let seen: Seen | null = null;
let busy = false;
let again = false;
let timer: NodeJS.Timeout | null = null;
let badge: NativeImage | null = null;
/** Getoonde meldingen vasthouden, anders ruimt JavaScript ze op en werkt klikken niet meer. */
const shown = new Set<Notification>();

const seenFile = () => path.join(app.getPath("userData"), "meldingen.json");

function loadSeen(): Seen | null {
  try {
    const s = JSON.parse(fs.readFileSync(seenFile(), "utf8")) as Seen;
    return typeof s.userId === "string" && Array.isArray(s.ids) ? s : null;
  } catch {
    return null;
  }
}

function saveSeen() {
  if (!seen) return;
  const payload = JSON.stringify({ userId: seen.userId, ids: seen.ids.slice(-KEEP_SEEN) });
  void fs.promises.writeFile(seenFile(), payload).catch(() => {
    /* niet erg: hoogstens een melding die nog eens komt na herstarten */
  });
}

export function feedState(): FeedState {
  return state;
}

export function startMeldingen(d: MeldingenDeps) {
  deps = d;
  seen = loadSeen();
  if (process.platform === "win32") badge = nativeImage.createFromPath(path.join(__dirname, "resources", "badge.png"));
  void refresh();
  timer = setInterval(() => void refresh(), POLL_MS);
  powerMonitor.on("resume", () => void refresh());
  powerMonitor.on("unlock-screen", () => void refresh());
}

export function stopMeldingen() {
  if (timer) clearInterval(timer);
  timer = null;
}

async function api(pathname: string, init?: RequestInit) {
  // De sessie van het venster: dezelfde cookies, dus dezelfde ingelogde gebruiker.
  return session.defaultSession.fetch(`${deps.home}${pathname}`, {
    ...init,
    credentials: "include",
    headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}) },
  });
}

/** Meldingen ophalen; tegelijke aanvragen worden er één (met nog een ronde erna als dat nodig is). */
export async function refresh(force = false): Promise<void> {
  if (!deps) return;
  if (!force && Date.now() - lastFetchAt < MIN_REFRESH_GAP_MS) return;
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  lastFetchAt = Date.now();
  try {
    if (!net.isOnline()) return;
    const r = await api("/api/desktop/notifications");
    if (r.status === 401) return update("uit");
    if (!r.ok) return; // server even weg: de vorige stand laten staan
    const feed = (await r.json()) as Feed;
    if (!feed || typeof feed.userId !== "string" || !Array.isArray(feed.items)) return;
    announce(feed);
    update(feed);
  } catch {
    /* geen verbinding; volgende ronde opnieuw */
  } finally {
    busy = false;
    if (again) {
      again = false;
      void refresh(true);
    }
  }
}

function announce(feed: Feed) {
  // Andere (of eerste) gebruiker: wat er nu staat is "gezien", anders krijg je bij inloggen een stapel oude meldingen.
  if (!seen || seen.userId !== feed.userId) {
    seen = { userId: feed.userId, ids: feed.items.map((m) => m.id) };
    saveSeen();
    return;
  }
  const known = new Set(seen.ids);
  const fresh = feed.items.filter((m) => !known.has(m.id));
  if (!fresh.length) return;
  seen.ids.push(...fresh.map((m) => m.id));
  saveSeen();

  // Al gelezen (bijvoorbeeld in de browser) of je zit er net met je neus op: geen systeemmelding.
  // Soorten die je in Instellingen uitzette als systeemmelding (silent), staan wel in het lijstje, maar komen niet op.
  const nieuw = fresh.filter((m) => !m.read && !m.silent).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const win = deps.getWindow();
  if (!nieuw.length || !Notification.isSupported()) return;
  if (win && win.isVisible() && win.isFocused()) return;

  if (nieuw.length > MAX_LOS) {
    const last = nieuw[nieuw.length - 1];
    show({ title: `${nieuw.length} nieuwe meldingen`, body: last.line }, () => deps.open(last.href ?? "/"));
    return;
  }
  for (const m of nieuw) {
    show({ title: m.title, body: m.body }, () => {
      void markRead([m.id]);
      deps.open(m.href ?? "/");
    });
  }
}

function show(content: { title: string; body: string }, onClick: () => void) {
  const n = new Notification({ ...content, silent: false });
  shown.add(n);
  const forget = () => shown.delete(n);
  n.on("click", () => {
    forget();
    onClick();
  });
  n.on("close", forget);
  n.on("failed", forget);
  if (!app.isPackaged) {
    // Tijdens ontwikkelen zichtbaar in de terminal; de ongesigneerde Electron mag op macOS vaak geen meldingen tonen.
    n.on("show", () => console.log(`Melding getoond: ${content.title} | ${content.body}`));
    n.on("failed", (_e, err) => console.log(`Melding niet getoond (${err}): ${content.title} | ${content.body}`));
  }
  n.show();
}

function update(next: FeedState) {
  const key = next === "uit" || next === null ? String(next) : `${next.userId}:${next.unread}:${next.items.map((m) => `${m.id}:${m.read ? 1 : 0}`).join(",")}`;
  state = next;
  if (key === lastKey) return;
  lastKey = key;
  const unread = next && next !== "uit" ? next.unread : 0;
  setBadge(unread);
  deps.getWindow()?.webContents.send("homebase:notifications", { unread });
  deps.onChange(next);
}

/** Teller op het Dock-icoon (macOS) of een rode stip op de taakbalk (Windows). */
export function setBadge(unread = state && state !== "uit" ? state.unread : 0) {
  if (process.platform === "darwin") {
    app.dock?.setBadge(unread > 0 ? (unread > 99 ? "99+" : String(unread)) : "");
  } else if (process.platform === "win32") {
    const win = deps?.getWindow();
    win?.setOverlayIcon(unread > 0 ? badge : null, unread > 0 ? `${unread} ongelezen ${unread === 1 ? "melding" : "meldingen"}` : "");
  } else {
    app.setBadgeCount(unread);
  }
}

/** Gelezen markeren (alles als ids ontbreekt) en de teller meteen bijwerken. */
export async function markRead(ids?: string[]) {
  try {
    await api("/api/desktop/notifications", { method: "POST", body: JSON.stringify(ids ? { ids } : {}) });
  } catch {
    /* volgende ronde gaat het vanzelf goed */
  }
  await refresh(true);
}

/** Lege pagina in je privé-ruimte; geeft het adres terug, of null als dat niet lukte (niet ingelogd, offline). */
export async function newPage(): Promise<string | null> {
  try {
    const r = await api("/api/desktop/new-page", { method: "POST", body: "{}" });
    if (!r.ok) return null;
    const { href } = (await r.json()) as { href?: string };
    return typeof href === "string" && href.startsWith("/") ? href : null;
  } catch {
    return null;
  }
}
