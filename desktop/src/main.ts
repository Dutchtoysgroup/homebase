/**
 * Homebase voor Windows en macOS.
 *
 * De app is een eigen venster om https://homebase.dashboard-exit.com: alles wat in de web-app verandert, staat dus
 * meteen ook in de app. De app zelf (dit bestand en preload.ts) werkt zichzelf bij via electron-updater vanuit de
 * GitHub Releases van Dutchtoysgroup/homebase. Zie desktop/README.md en AGENTS.md (§ Desktop-apps).
 */
import { app, BrowserWindow, globalShortcut, Menu, Notification, dialog, ipcMain, nativeTheme, screen, session, shell, type MenuItemConstructorOptions } from "electron";
import { desktopTeksten as labels } from "./teksten";
import { autoUpdater } from "electron-updater";
import fs from "node:fs";
import path from "node:path";
import { feedState, markRead, newPage, refresh as refreshMeldingen, setBadge, startMeldingen } from "./meldingen";
import { createTray, hasTray, updateTray } from "./tray";
import { initFocus, setFocus } from "./focus";
import { startBrowserLogin } from "./browser-login";
import { gaMenu, helpMenu, parseCommands, type DesktopCommand, type FixedEntry } from "./ga-menu";

const HOME = (process.env.HOMEBASE_URL ?? "https://homebase.dashboard-exit.com").replace(/\/+$/, "");
const HOME_HOST = new URL(HOME).host;
/**
 * Inloggen gaat vanaf 1.5.0 via de gewone browser (browser-login.ts). In het venster inloggen kan nog steeds (knop
 * "Liever hier in het venster inloggen"), en dat loopt via Microsoft of via admin en het marketing dashboard: die
 * blijven in het venster.
 */
const IN_APP_HOSTS = new Set([HOME_HOST, "admin.dashboard-exit.com", "dashboard-exit.com", "www.dashboard-exit.com"]);
/**
 * Inloggen met Microsoft in het venster (vanaf 1.49.0): de aanmeldpagina van Entra mag in het venster laden, maar telt
 * niet als Homebase. Geen meldingen, geen app-functies via de brug (die checks gebruiken isInApp, niet deze lijst).
 */
const LOGIN_HOSTS = new Set(["login.microsoftonline.com", "login.microsoft.com"]);
const UPDATE_EVERY_MS = 4 * 60 * 60 * 1000;
/** homebase://open haalt de app naar voren (vanaf de pagina "Je bent ingelogd" in de browser). Verder doet het niets. */
const PROTOCOL = "homebase";

let win: BrowserWindow | null = null;
/** Echt stoppen (menu, systeemvak, update), in plaats van het venster naar het systeemvak te sturen (Windows). */
let quitting = false;
const SMOKE = process.env.HOMEBASE_SMOKE === "1";
let updateState: { status: "idle" | "checking" | "available" | "downloading" | "ready" | "none" | "error"; version?: string; percent?: number; message?: string } = { status: "idle" };

// Tijdens ontwikkelen een eigen app-map: anders botst de dev-versie met een geïnstalleerde Homebase (één exemplaar).
if (!app.isPackaged) app.setPath("userData", `${app.getPath("userData")} (ontwikkeling)`);

// --- Eén exemplaar ---------------------------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Ook als iemand homebase://… opent terwijl de app al draait (Windows): alleen het venster naar voren.
  app.on("second-instance", () => openInApp());
}

// --- homebase:// -------------------------------------------------------------------------------
// Alleen in de geïnstalleerde app (macOS: Info.plist via electron-builder.yml; Windows: register). De ontwikkel-app
// zou anders de kale Electron als standaard-app voor homebase:// registreren.
if (app.isPackaged) app.setAsDefaultProtocolClient(PROTOCOL);
app.on("open-url", (e, url) => {
  e.preventDefault();
  if (url.startsWith(`${PROTOCOL}:`) && app.isReady()) openInApp(); // voor ready maakt de start zelf het venster
});

app.setAppUserModelId("com.dutchtoysgroup.homebase");

// --- Vensterpositie onthouden ----------------------------------------------------------------
type Bounds = { x?: number; y?: number; width: number; height: number; maximized?: boolean };
const stateFile = () => path.join(app.getPath("userData"), "venster.json");
function loadBounds(): Bounds {
  try {
    const b = JSON.parse(fs.readFileSync(stateFile(), "utf8")) as Bounds;
    // Alleen als het venster nog op een scherm valt (bijvoorbeeld na het loskoppelen van een tweede monitor).
    const visible = screen.getAllDisplays().some((d) => b.x !== undefined && b.y !== undefined && b.x < d.bounds.x + d.bounds.width && b.x + b.width > d.bounds.x && b.y < d.bounds.y + d.bounds.height && b.y + b.height > d.bounds.y);
    return visible ? b : { width: b.width, height: b.height, maximized: b.maximized };
  } catch {
    return { width: 1320, height: 860 };
  }
}
function saveBounds() {
  if (!win) return;
  const b: Bounds = { ...win.getNormalBounds(), maximized: win.isMaximized() };
  try {
    fs.writeFileSync(stateFile(), JSON.stringify(b));
  } catch {
    /* niet belangrijk genoeg om te melden */
  }
}

// --- Licht of donker -------------------------------------------------------------------------
/**
 * De keuze uit Instellingen (#49), doorgegeven door de web-app (vanaf 1.63.0). Geldt voor de kleur van het venster
 * vóór de pagina er is, de menu's en het scherm "geen verbinding".
 */
const THEME_SOURCE = { systeem: "system", licht: "light", donker: "dark" } as const;
type Theme = keyof typeof THEME_SOURCE;
const isTheme = (v: unknown): v is Theme => typeof v === "string" && Object.hasOwn(THEME_SOURCE, v);
const themeFile = () => path.join(app.getPath("userData"), "uiterlijk.json");
function loadTheme(): Theme {
  try {
    const t = (JSON.parse(fs.readFileSync(themeFile(), "utf8")) as { theme?: unknown }).theme;
    return isTheme(t) ? t : "systeem";
  } catch {
    return "systeem";
  }
}
const windowColor = () => (nativeTheme.shouldUseDarkColors ? "#16191a" : "#f6f8f2");
ipcMain.on("homebase:theme", (e, theme: unknown) => {
  // Alleen vanuit Homebase zelf.
  if (!isInApp(e.sender.getURL()) || !isTheme(theme) || THEME_SOURCE[theme] === nativeTheme.themeSource) return;
  nativeTheme.themeSource = THEME_SOURCE[theme];
  for (const w of BrowserWindow.getAllWindows()) w.setBackgroundColor(windowColor());
  try {
    fs.writeFileSync(themeFile(), JSON.stringify({ theme }));
  } catch {
    /* dan geldt hij tot de app sluit; de web-app geeft hem bij het laden weer door */
  }
});

// --- Venster ---------------------------------------------------------------------------------
function isInApp(url: string) {
  try {
    const u = new URL(url);
    return (u.protocol === "https:" || (u.protocol === "http:" && u.hostname === "localhost")) && IN_APP_HOSTS.has(u.host);
  } catch {
    return false;
  }
}

/** Mag dit adres in het venster laden? Homebase (en admin), plus de aanmeldpagina van Microsoft. */
function staysInWindow(url: string) {
  if (isInApp(url)) return true;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && LOGIN_HOSTS.has(u.host);
  } catch {
    return false;
  }
}

function openExternal(url: string) {
  try {
    const u = new URL(url);
    if (["https:", "http:", "mailto:", "tel:"].includes(u.protocol)) void shell.openExternal(url);
  } catch {
    /* geen geldige link */
  }
}

/** Wachten op het hoofddocument. Laat een trage aanvraag gewoon doorlopen en sluit de melding bij herstel. */
function watchLoading(window: BrowserWindow) {
  const contents = window.webContents;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let probe: ReturnType<typeof setInterval> | undefined;
  let prompt: AbortController | undefined;
  const clear = () => {
    clearTimeout(timer);
    prompt?.abort();
    prompt = undefined;
  };
  contents.on("did-start-navigation", ({ isMainFrame, isSameDocument, url }) => {
    if (!isMainFrame || isSameDocument) return;
    clear();
    if (!url.startsWith("file:")) clearInterval(probe);
    if (SMOKE || !isInApp(url)) return;
    timer = setTimeout(() => {
      if (window.isDestroyed() || !contents.isLoadingMainFrame()) return;
      if (!window.isVisible()) window.show();
      prompt = new AbortController();
      const { signal } = prompt;
      void dialog.showMessageBox(window, {
        type: "warning", message: labels["verbinding.traag"], detail: labels["verbinding.wachttijd"],
        buttons: [labels["verbinding.wachten"], labels["verbinding.herladen"]], cancelId: 0, signal,
      }).then(({ response }) => {
        if (!signal.aborted && response === 1 && !window.isDestroyed()) void window.loadURL(url).catch(() => {});
      });
    }, 5000);
  });
  contents.on("did-finish-load", clear);
  contents.on("did-stop-loading", clear);
  window.on("closed", () => { clear(); clearInterval(probe); });
  const offline = (url: string, code: string) => {
    clear();
    if (url.startsWith("file:")) return;
    const terug = isInApp(url) ? url : HOME;
    void window.loadFile(path.join(__dirname, "offline.html"), { query: { terug, code } });
    clearInterval(probe);
    probe = setInterval(async () => {
      if (!contents.getURL().startsWith("file:")) return;
      const response = await fetch(HOME + "/api/health", { signal: AbortSignal.timeout(8000) }).catch(() => null);
      if (response?.ok && !window.isDestroyed() && contents.getURL().startsWith("file:")) {
        void window.loadURL(terug).catch(() => {});
      }
    }, 15000);
  };
  contents.on("did-fail-load", (_e, code, description, url, main) => {
    if (main && code !== -3) offline(url, [description, code].join(" "));
  });
  contents.on("did-navigate", (_e, url, status) => {
    if (isInApp(url) && status >= 500) offline(url, "HTTP " + status);
  });
}

function createWindow(startPath = "/") {
  const b = loadBounds();
  win = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    minWidth: 380,
    minHeight: 500,
    title: "Homebase",
    show: false,
    backgroundColor: windowColor(),
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: { x: 14, y: 14 },
    autoHideMenuBar: process.platform !== "darwin",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });
  if (b.maximized) win.maximize();

  // De web-app herkent de app hieraan (versiemelding, downloadknop verbergen, ruimte voor de vensterknoppen op macOS).
  win.webContents.setUserAgent(`${win.webContents.getUserAgent()} HomebaseDesktop/${app.getVersion()} (${process.platform})`);

  win.once("ready-to-show", () => !SMOKE && win?.show());
  win.on("close", (e) => {
    saveBounds();
    // Windows: sluiten stuurt Homebase naar het systeemvak, zodat meldingen blijven komen. Stoppen kan via het icoon.
    if (process.platform === "win32" && !quitting && hasTray()) {
      e.preventDefault();
      win?.hide();
      tellAboutTray();
    }
  });
  // Afmelden of afsluiten van Windows: niet naar het systeemvak, maar echt stoppen.
  win.on("query-session-end", () => (quitting = true));
  win.on("session-end", () => (quitting = true));
  win.on("closed", () => (win = null));
  win.on("focus", () => void refreshMeldingen());
  // Na laden (ook na inloggen): meldingen ophalen en de teller op het icoon zetten (Windows: per venster).
  win.webContents.on("did-finish-load", () => {
    setBadge();
    void refreshMeldingen();
  });
  // Inloggen eindigt met een navigatie binnen de pagina (geen nieuwe load): dan ook meteen kijken.
  win.webContents.on("did-navigate-in-page", () => {
    if (feedState() === "uit" || feedState() === null) void refreshMeldingen();
  });

  // Links naar buiten (Box, Monday, websites) openen in de gewone browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (staysInWindow(url)) {
      void win?.loadURL(url);
    } else openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (staysInWindow(url) || url.startsWith("file:")) return;
    e.preventDefault();
    openExternal(url);
  });

  watchLoading(win);

  // Rooktest (CI en lokaal): laden, controleren en afsluiten. HOMEBASE_SMOKE=1.
  if (SMOKE) {
    win.webContents.once("did-finish-load", async () => {
      const result = await win!.webContents.executeJavaScript(
        "({ title: document.title, url: location.href, ua: navigator.userAgent.match(/HomebaseDesktop\\/[^ ]+/)?.[0] ?? null, bridge: typeof window.homebaseDesktop === 'object' ? window.homebaseDesktop.version : null })",
      );
      console.log("HOMEBASE_SMOKE " + JSON.stringify(result));
      app.exit(result.ua && result.bridge ? 0 : 1);
    });
  }

  void win.loadURL(HOME + startPath);
}

/**
 * Extra venster voor één pagina ("Openen in een nieuw venster" in het paginamenu). Gewoon sluiten, geen
 * systeemvak, geen meldingen: dat blijft bij het hoofdvenster. Links gedragen zich zoals in het hoofdvenster.
 */
const extraWindows = new Set<BrowserWindow>();
const capturePath = "/vastleggen?venster=1";
let captureWindow: BrowserWindow | null = null;
const captureKeys = ["CommandOrControl+Shift+Space", "CommandOrControl+Alt+J", "Alt+Shift+H"];
const captureFile = () => path.join(app.getPath("userData"), "vastleggen.json");
let captureKey = "";
let unavailable = false;
function showCapture() {
  if (captureWindow && !captureWindow.isDestroyed()) {
    if (captureWindow.isMinimized()) captureWindow.restore();
    captureWindow.show();
    captureWindow.focus();
  } else openExtraWindow(capturePath);
}
function registerCapture(next: string) {
  if (next === captureKey) { unavailable = false; return true; }
  if (next && (!captureKeys.includes(next) || !globalShortcut.register(next, showCapture))) return false;
  if (captureKey) globalShortcut.unregister(captureKey);
  captureKey = next;
  unavailable = false;
  return true;
}
ipcMain.handle("homebase:capture-key", (event, key?: unknown) => {
  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame || !isInApp(event.senderFrame.url)) return null;
  let ok = !unavailable;
  if (typeof key === "string") {
    const previous = captureKey;
    ok = registerCapture(key);
    if (ok) {
      try { fs.writeFileSync(captureFile(), JSON.stringify({ key })); }
      catch { registerCapture(previous); ok = false; }
    }
  }
  return { ok, current: captureKey, options: captureKeys };
});
app.on("will-quit", () => { if (captureKey) globalShortcut.unregister(captureKey); });

function openExtraWindow(pathname: string) {
  // Alleen paden binnen Homebase: één schuine streep vooraan, geen "//" (dat zou een ander domein zijn).
  if (!/^\/(?!\/)[^\s\\]*$/.test(pathname)) return;
  const base = win && !win.isDestroyed() ? win.getBounds() : { x: undefined, y: undefined, width: 1100, height: 800 };
  const small = pathname === capturePath;
  const offset = 28 * ((extraWindows.size % 6) + 1);
  const extra = new BrowserWindow({
    x: small || base.x === undefined ? undefined : base.x + offset,
    y: small || base.y === undefined ? undefined : base.y + offset,
    width: small ? 530 : Math.min(base.width, 1100),
    height: small ? 620 : base.height,
    minWidth: 380,
    minHeight: 500,
    title: "Homebase",
    show: false,
    backgroundColor: windowColor(),
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: { x: 14, y: 14 },
    autoHideMenuBar: process.platform !== "darwin",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  if (small) {
    captureWindow = extra;
    extra.once("closed", () => { if (captureWindow === extra) captureWindow = null; });
  }
  extraWindows.add(extra);
  extra.on("closed", () => extraWindows.delete(extra));
  extra.once("ready-to-show", () => extra.show());
  extra.webContents.setUserAgent(`${extra.webContents.getUserAgent()} HomebaseDesktop/${app.getVersion()} (${process.platform})`);
  extra.webContents.setWindowOpenHandler(({ url }) => {
    if (staysInWindow(url)) void extra.loadURL(url);
    else openExternal(url);
    return { action: "deny" };
  });
  extra.webContents.on("will-navigate", (e, url) => {
    if (staysInWindow(url) || url.startsWith("file:")) return;
    e.preventDefault();
    openExternal(url);
  });
  watchLoading(extra);
  void extra.loadURL(HOME + pathname).catch(() => {});
}

ipcMain.on("homebase:open-window", (e, pathname: unknown) => {
  // Alleen vanuit Homebase zelf.
  if (typeof pathname === "string" && isInApp(e.sender.getURL())) openExtraWindow(pathname);
});

/** Venster tonen (of maken) en eventueel een pad openen, bijvoorbeeld vanuit een melding of het menubalk-icoon. */
function openInApp(href?: string) {
  if (!win) {
    createWindow(href ?? "/");
    win!.once("ready-to-show", () => focusWindow());
    return;
  }
  if (href) void win.loadURL(HOME + href);
  focusWindow();
}

function focusWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (process.platform === "darwin") app.focus({ steal: true });
}

/** Snelzoeken openen (Ctrl/Cmd+K in de web-app); zonder ingelogde werkplek de zoekpagina. */
function openSearch() {
  const url = win?.webContents.getURL() ?? "";
  let inWorkspace = false;
  try {
    const u = new URL(url);
    inWorkspace = u.host === HOME_HOST && !/^\/(login|privacy|oauth)/.test(u.pathname);
  } catch {
    /* offline-scherm of nog niets geladen */
  }
  if (!win || !inWorkspace || win.webContents.isLoading()) return openInApp("/zoeken");
  focusWindow();
  void win.webContents.executeJavaScript("window.dispatchEvent(new Event('homebase:search'))").catch(() => openInApp("/zoeken"));
}

let toldAboutTray = false;
function tellAboutTray() {
  const file = path.join(app.getPath("userData"), "systeemvak-uitgelegd");
  if (toldAboutTray || fs.existsSync(file)) return;
  toldAboutTray = true;
  try {
    fs.writeFileSync(file, "1");
  } catch {
    /* hoogstens nog een keer uitleg */
  }
  if (Notification.isSupported()) {
    new Notification({ title: "Homebase draait op de achtergrond", body: "Je krijgt meldingen als er iets voor je is. Stoppen kan via het Homebase-icoon in het systeemvak." }).show();
  }
}

// --- Rechten ---------------------------------------------------------------------------------
function lockDownSession() {
  const allowed = new Set(["notifications", "clipboard-sanitized-write", "clipboard-read", "fullscreen"]);
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
    callback(allowed.has(permission) && isInApp(wc.getURL()));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission) => allowed.has(permission) && !!wc && isInApp(wc.getURL()));
}

// --- Updates ---------------------------------------------------------------------------------
function sendUpdateState() {
  win?.webContents.send("homebase:update", updateState);
}

function setupUpdater() {
  if (!app.isPackaged) return; // tijdens ontwikkelen geen updates
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("checking-for-update", () => { updateState = { status: "checking" }; sendUpdateState(); });
  autoUpdater.on("update-available", (i) => { updateState = { status: "downloading", version: i.version, percent: 0 }; sendUpdateState(); });
  autoUpdater.on("update-not-available", () => { updateState = { status: "none", version: app.getVersion() }; sendUpdateState(); });
  autoUpdater.on("download-progress", (p) => { updateState = { ...updateState, status: "downloading", percent: Math.round(p.percent) }; sendUpdateState(); });
  autoUpdater.on("error", (e) => { updateState = { status: "error", message: e?.message ?? String(e) }; sendUpdateState(); });
  autoUpdater.on("update-downloaded", (i) => {
    updateState = { status: "ready", version: i.version };
    sendUpdateState();
    if (Notification.isSupported() && shouldNotifyUpdate()) {
      const n = new Notification({ title: "Homebase is bijgewerkt", body: `Versie ${i.version} staat klaar. Herstart Homebase om hem te gebruiken.` });
      n.on("click", () => autoUpdater.quitAndInstall());
      n.show();
    }
  });
  const check = () => autoUpdater.checkForUpdates().catch(() => undefined);
  setTimeout(check, 5_000);
  setInterval(check, UPDATE_EVERY_MS);
}

/**
 * Hoe vaak de app een systeemmelding geeft als een update klaarstaat; de web-app geeft de instelling door (vanaf
 * 1.9.0, src/lib/update-reminder.ts). "elke": bij elke update. "dagelijks": hooguit één keer per dag. "tien": geen
 * systeemmelding; de balk in de web-app meldt zich na tien nieuwe versies. Installeren bij afsluiten gaat altijd door.
 */
type Reminder = "elke" | "tien" | "dagelijks";
const reminderFile = () => path.join(app.getPath("userData"), "updates.json");
function loadReminder(): { reminder: Reminder; lastNotifiedDay?: string } {
  try {
    const r = JSON.parse(fs.readFileSync(reminderFile(), "utf8")) as { reminder?: string; lastNotifiedDay?: string };
    return { reminder: r.reminder === "tien" || r.reminder === "dagelijks" ? r.reminder : "elke", lastNotifiedDay: r.lastNotifiedDay };
  } catch {
    return { reminder: "elke" };
  }
}
function saveReminder(r: { reminder: Reminder; lastNotifiedDay?: string }) {
  try {
    fs.writeFileSync(reminderFile(), JSON.stringify(r));
  } catch {
    /* dan hoogstens een melding te veel */
  }
}
function shouldNotifyUpdate() {
  const r = loadReminder();
  if (r.reminder === "tien") return false;
  if (r.reminder === "elke") return true;
  const today = new Date().toLocaleDateString("sv-SE");
  if (r.lastNotifiedDay === today) return false;
  saveReminder({ ...r, lastNotifiedDay: today });
  return true;
}
// Focus-timer in de menubalk of taakbalk (src/focus.ts). Alleen vanuit Homebase zelf.
ipcMain.on("homebase:focus", (e, focus: unknown) => {
  if (isInApp(e.sender.getURL())) setFocus(focus);
});

ipcMain.on("homebase:update-reminder", (e, reminder: unknown) => {
  // Alleen vanuit Homebase zelf.
  if (!isInApp(e.sender.getURL()) || (reminder !== "elke" && reminder !== "tien" && reminder !== "dagelijks")) return;
  const r = loadReminder();
  if (r.reminder !== reminder) saveReminder({ ...r, reminder });
});

ipcMain.handle("homebase:update-state", () => updateState);
ipcMain.handle("homebase:check-updates", async () => {
  if (!app.isPackaged) return { status: "none", version: app.getVersion(), message: "Updates werken alleen in de geïnstalleerde app." };
  await autoUpdater.checkForUpdates().catch(() => undefined);
  return updateState;
});
ipcMain.handle("homebase:install-update", () => {
  if (updateState.status === "ready") autoUpdater.quitAndInstall();
  return updateState;
});

/** "Controleren op updates…" uit het menu of het menubalk-icoon, met een venstertje als er niets nieuws is. */
async function checkForUpdatesInteractive() {
  if (!app.isPackaged) return void dialog.showMessageBox({ message: "Updates werken alleen in de geïnstalleerde app." });
  const before = updateState.status;
  await autoUpdater.checkForUpdates().catch(() => undefined);
  if (updateState.status === "none" && before !== "ready") {
    void dialog.showMessageBox({ message: "Je hebt de nieuwste versie", detail: `Homebase ${app.getVersion()}` });
  } else if (updateState.status === "ready") {
    const r = await dialog.showMessageBox({ message: `Versie ${updateState.version} staat klaar`, buttons: ["Nu herstarten", "Later"], defaultId: 0 });
    if (r.response === 0) autoUpdater.quitAndInstall();
  } else if (updateState.status === "downloading") {
    void dialog.showMessageBox({ message: `Versie ${updateState.version} wordt gedownload`, detail: "Je krijgt een melding zodra hij klaarstaat." });
  }
}

// --- Menu ------------------------------------------------------------------------------------

/**
 * Bewerk › Herstel en Opnieuw (besluit 48). Vroeger met de rollen "undo" en "redo": die doen alleen de tekst-undo van
 * het venster, dus buiten een tekstveld gebeurde er niets. Nu vraagt het menu eerst de web-app (preload.ts →
 * window.homebaseDesktop.onEditCommand): buiten een tekstveld draait die je laatste stap terug. Zegt de web-app nee
 * (tekstveld, of een web-app zonder die functie), dan stuurt de preload "homebase:edit-native" terug en doet het venster
 * het zelf. Buiten Homebase (inlogpagina, offline-scherm) meteen het oude gedrag.
 *
 * De toets zelf gaat eerst naar de pagina (Ctrl+Z komt daar als keydown aan, ook met de rol "undo"; getest in Electron
 * 45 op Linux). Op Windows en Linux registreren we de sneltoets daarom niet bij het menu: anders kwam dezelfde aanslag
 * ook nog via het menu. Op macOS gaat een Cmd-toets die de pagina niet afhandelt naar het menu (zo werkt Cmd+Z in een
 * tekstveld); de web-app herkent die echo van een aanslag die hij zelf al afhandelde.
 */
function editItem(command: "undo" | "redo"): MenuItemConstructorOptions {
  const mac = process.platform === "darwin";
  return {
    label: command === "undo" ? "Herstel" : "Opnieuw",
    accelerator: command === "undo" ? "CmdOrCtrl+Z" : process.platform === "win32" ? "Control+Y" : "Shift+CmdOrCtrl+Z",
    registerAccelerator: mac,
    click: () => sendEdit(command),
  };
}

function sendEdit(command: "undo" | "redo") {
  const contents = BrowserWindow.getFocusedWindow()?.webContents;
  if (!contents || contents.isDestroyed()) return;
  if (isInApp(contents.getURL())) contents.send("homebase:edit-command", command);
  else nativeEdit(contents, command);
}

function nativeEdit(contents: Electron.WebContents, command: "undo" | "redo") {
  if (command === "redo") contents.redo();
  else contents.undo();
}

ipcMain.on("homebase:edit-native", (e, command: unknown) => nativeEdit(e.sender, command === "redo" ? "redo" : "undo"));

// --- Ga-menu en Sneltoetsen… uit het register (batch 4, besluit 48) ---------------------------------

/**
 * De commando's die de web-app voor het menu meegaf (`homebaseDesktop.setCommands`, src/components/DesktopCommandos.tsx).
 * Null: een web-app zonder die functie, of nog niets geladen; dan het menu van vroeger. De lijst blijft staan als het
 * venster even iets anders toont (inlogpagina, offline-scherm); een klik valt daar terug op het pad.
 */
let commands: DesktopCommand[] | null = null;

ipcMain.on("homebase:commands", (e, list: unknown) => {
  // Alleen vanuit Homebase zelf.
  if (!isHomebase(e.senderFrame?.url ?? "")) return;
  const next = parseCommands(list);
  if (!next || JSON.stringify(next) === JSON.stringify(commands)) return;
  commands = next;
  buildMenu();
});

function isHomebase(url: string) {
  try {
    return new URL(url).host === HOME_HOST;
  } catch {
    return false;
  }
}

/**
 * Een menu-item uit het register: de web-app voert het uit (voerUit, binnen de pagina navigeren of het ?-overzicht
 * openen). Ga-items gaan naar het hoofdvenster; iets zonder pad (Sneltoetsen…) naar het Homebase-venster dat focus
 * heeft. Laadt het venster nog, of staat er geen Homebase in, dan meteen de terugval.
 */
function runCommand(c: DesktopCommand) {
  const focused = BrowserWindow.getFocusedWindow();
  const target = !c.href && focused && focused !== captureWindow && isHomebase(focused.webContents.getURL()) ? focused : win;
  if (!target || target.isDestroyed() || target.webContents.isLoading() || !isHomebase(target.webContents.getURL())) return commandFallback(c.id, target);
  if (target === win) focusWindow();
  target.webContents.send("homebase:command", c.id);
}

/** De oude weg: het pad in het hoofdvenster laden (zoals het Ga-menu altijd deed). Sneltoetsen…: het event proberen. */
function commandFallback(id: string, target: BrowserWindow | null = win) {
  const c = commands?.find((x) => x.id === id);
  if (c?.href) return openInApp(c.href);
  if (id === "hulp.toetsen" && target && !target.isDestroyed() && isHomebase(target.webContents.getURL())) {
    void target.webContents.executeJavaScript("window.dispatchEvent(new Event('homebase:toetsen'))").catch(() => {});
  }
}

ipcMain.on("homebase:command-fallback", (e, id: unknown) => {
  if (typeof id === "string") commandFallback(id, BrowserWindow.fromWebContents(e.sender));
});

function buildMenu() {
  const mac = process.platform === "darwin";
  const checkItem: MenuItemConstructorOptions = { label: "Controleren op updates…", click: () => void checkForUpdatesInteractive() };
  // Het Ga-menu van vroeger. Komt er een lijst uit het register, dan vervangen die regels de onderdelen met hetzelfde
  // pad (`covers`; "/" stuurt door naar Mijn werk); Snel vastleggen, Nieuwe pagina, Terug en Vooruit blijven.
  const fixedGa: FixedEntry[] = [
    { label: "Werkplek", accelerator: "CmdOrCtrl+Shift+H", click: () => openInApp("/"), covers: ["/", "/mijn-werk"] },
    { label: "Mijn werk", click: () => openInApp("/mijn-werk"), covers: ["/mijn-werk"] },
    { label: labels["desktop.vastleggen"], click: showCapture },
    { label: "Notities & taken", accelerator: "CmdOrCtrl+Shift+T", click: () => openInApp("/notities"), covers: ["/notities"] },
    { label: "Focus", accelerator: "CmdOrCtrl+Shift+F", click: () => openInApp("/focus"), covers: ["/focus"] },
    { label: "Nieuwe pagina", accelerator: "CmdOrCtrl+Alt+N", click: () => void openNewPage() },
    "separator",
    { label: "Terug", accelerator: "CmdOrCtrl+[", click: () => win?.webContents.navigationHistory.goBack() },
    { label: "Vooruit", accelerator: "CmdOrCtrl+]", click: () => win?.webContents.navigationHistory.goForward() },
  ];
  const template: MenuItemConstructorOptions[] = [
    ...(mac
      ? [{ label: "Homebase", submenu: [{ role: "about" as const, label: "Over Homebase" }, checkItem, { type: "separator" as const }, { role: "hide" as const, label: "Verberg Homebase" }, { role: "hideOthers" as const, label: "Verberg andere" }, { role: "unhide" as const, label: "Toon alles" }, { type: "separator" as const }, { role: "quit" as const, label: "Stop Homebase" }] }]
      : []),
    { label: "Bewerk", submenu: [editItem("undo"), editItem("redo"), { type: "separator" }, { role: "cut", label: "Knip" }, { role: "copy", label: "Kopieer" }, { role: "paste", label: "Plak" }, { role: "pasteAndMatchStyle", label: "Plak zonder opmaak" }, { role: "selectAll", label: "Alles selecteren" }] },
    { label: "Ga", submenu: gaMenu(fixedGa, commands, runCommand, mac) },
    { label: "Weergave", submenu: [{ role: "reload", label: "Herladen" }, { role: "forceReload", label: "Helemaal herladen", accelerator: "CmdOrCtrl+Alt+R" }, { type: "separator" }, { role: "resetZoom", label: "Ware grootte" }, { role: "zoomIn", label: "Inzoomen" }, { role: "zoomOut", label: "Uitzoomen" }, { type: "separator" }, { role: "togglefullscreen", label: "Volledig scherm" }, ...(app.isPackaged ? [] : [{ role: "toggleDevTools" as const }])] },
    { label: "Venster", submenu: [{ role: "minimize", label: "Minimaliseer" }, { role: "zoom", label: "Zoom" }, ...(mac ? [{ type: "separator" as const }, { role: "front" as const, label: "Alles naar voren" }] : [{ role: "close" as const, label: "Sluiten" }])] },
    { label: "Help", submenu: [...helpMenu(commands, runCommand, mac), ...(mac ? [] : [checkItem, { type: "separator" as const }]), { label: `Homebase ${app.getVersion()}`, enabled: false }, { label: "Homebase in de browser openen", click: () => openExternal(win?.webContents.getURL() ?? HOME) }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// --- Meldingen en menubalk ---------------------------------------------------------------------
async function openNewPage() {
  const href = await newPage();
  openInApp(href ?? "/");
}

ipcMain.on("homebase:notifications-refresh", () => void refreshMeldingen(true));

// --- Inloggen via de browser -------------------------------------------------------------------
/** Wisselt de code uit de browser in het venster in; NextAuth zet de inlogcookie dan in de cookie-opslag van de app. */
async function exchangeInWindow(code: string, verifier: string): Promise<boolean> {
  if (!win) createWindow();
  const w = win!;
  try {
    await w.loadURL(`${HOME}/desktop/login/inwisselen`, {
      postData: [{ type: "rawData", bytes: Buffer.from(new URLSearchParams({ code, verifier }).toString()) }],
      extraHeaders: "Content-Type: application/x-www-form-urlencoded",
    });
  } catch {
    return false;
  }
  try {
    const u = new URL(w.webContents.getURL());
    return u.host === HOME_HOST && !u.pathname.startsWith("/login");
  } catch {
    return false;
  }
}

ipcMain.handle("homebase:login-in-browser", (e, via?: unknown) => {
  // Alleen vanuit Homebase zelf, niet vanuit een andere pagina die ooit in het venster terechtkomt.
  if (!isInApp(e.senderFrame?.url ?? "") || new URL(e.senderFrame!.url).host !== HOME_HOST) return { ok: false };
  return startBrowserLogin({
    home: HOME,
    openExternal,
    exchange: exchangeInWindow,
    focus: focusWindow,
    // Knop "Naar de Homebase-app" alleen als homebase:// geregistreerd is; op Windows meteen proberen, want daar mag
    // de app zichzelf niet zomaar naar voren halen.
    doneQuery: () => (app.isPackaged ? `app=1${process.platform === "win32" ? "&openen=1" : ""}` : ""),
    via: via === "microsoft" ? "microsoft" : undefined,
  });
});

function setupMeldingen() {
  if (process.platform === "darwin" || process.platform === "win32") {
    createTray({
      open: (href) => openInApp(href),
      search: openSearch,
      newPage: () => void openNewPage(),
      markAllRead: () => void markRead(),
      markRead: (id, href) => {
        void markRead([id]);
        openInApp(href ?? "/");
      },
      checkForUpdates: () => void checkForUpdatesInteractive(),
    });
  }
  startMeldingen({ home: HOME, getWindow: () => win, open: (href) => openInApp(href), onChange: updateTray });
  initFocus({
    getWindow: () => win,
    // Een knop in het menu: de web-app voert hem uit (de server is de baas). Geen venster: open Focus.
    command: (c) => (win && !win.isDestroyed() ? win.webContents.send("homebase:focus-command", c) : openInApp("/focus")),
    open: () => openInApp("/focus"),
  });
}

// --- Start -----------------------------------------------------------------------------------
app.on("before-quit", () => (quitting = true));

app.whenReady().then(() => {
  nativeTheme.themeSource = THEME_SOURCE[loadTheme()];
  lockDownSession();
  buildMenu();
  createWindow();
  setupUpdater();
  if (!SMOKE) {
    setupMeldingen();
    if (fs.existsSync(captureFile())) {
      try { unavailable = !registerCapture(JSON.parse(fs.readFileSync(captureFile(), "utf8")).key); }
      catch { unavailable = true; }
    }
  }
  app.on("activate", () => {
    if (!win) createWindow();
    else focusWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// Geen andere webinhoud (iframes, webviews) die zelf ergens heen navigeert.
app.on("web-contents-created", (_e, contents) => {
  contents.on("will-attach-webview", (e) => e.preventDefault());
});
