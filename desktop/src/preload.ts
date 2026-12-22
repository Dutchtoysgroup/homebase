/**
 * Wat de web-app van de app mag weten en vragen, via window.homebaseDesktop. Niets anders: geen Node, geen bestanden.
 * De web-app gebruikt dit voor de versiemelding en de knop "Nu bijwerken" (src/components/DesktopUpdate.tsx) en om
 * de teller van de meldingen gelijk te houden met het icoon (src/components/NotificationBell.tsx), om een pagina in
 * een eigen venster te openen (src/components/PageMenu.tsx), om Bewerk › Herstel door te geven aan de
 * ongedaan-maken-laag (src/components/UndoLayer.tsx), en voor het Ga-menu en "Sneltoetsen…" uit het commandoregister
 * (src/components/DesktopCommandos.tsx).
 */
import { contextBridge, ipcRenderer, webFrame } from "electron";

type UpdateState = { status: string; version?: string; percent?: number; message?: string };

const ua = navigator.userAgent.match(/HomebaseDesktop\/([\d.]+)/);

type EditCommand = "undo" | "redo";
/** Wat de web-app aanmeldde voor Bewerk › Herstel en Opnieuw (besluit 48). Leeg: het oude gedrag. */
let editHandler: ((command: EditCommand) => unknown) | null = null;
// Het menu vraagt eerst de web-app; handelt die het niet af (geen functie, of de focus staat in een tekstveld), dan
// doet het venster het zelf (tekst-undo), zoals vroeger met de rol "undo".
ipcRenderer.on("homebase:edit-command", (_e, c: unknown) => {
  const command: EditCommand = c === "redo" ? "redo" : "undo";
  let handled = false;
  try {
    handled = editHandler?.(command) === true;
  } catch {
    handled = false;
  }
  if (!handled) ipcRenderer.send("homebase:edit-native", command);
});

/** Wat de web-app aanmeldde voor de menu-items uit het register (Ga-menu, Sneltoetsen…; besluit 48). Leeg: terugval. */
let commandHandler: ((id: string) => unknown) | null = null;
// Een menu-item vraagt eerst de web-app (voerUit in src/components/Toetsen.tsx). Lukt dat niet (geen functie, een
// pagina buiten de werkplek, of het commando kan hier niet), dan doet de app het oude: het pad laden.
ipcRenderer.on("homebase:command", (_e, id: unknown) => {
  if (typeof id !== "string") return;
  let handled = false;
  try {
    handled = commandHandler?.(id) === true;
  } catch {
    handled = false;
  }
  if (!handled) ipcRenderer.send("homebase:command-fallback", id);
});

contextBridge.exposeInMainWorld("homebaseDesktop", {
  version: ua?.[1] ?? "",
  platform: process.platform,
  captureKey: (key?: string) => ipcRenderer.invoke("homebase:capture-key", key),
  // Dezelfde Chromium-zoom als Weergave > Inzoomen. Per site, zonder het inlogvenster mee te schalen. Vanaf 1.70.1
  // tot 50% (#63). De web-app onthoudt de gekozen zoom zelf (src/lib/desktop-zoom.ts): de app vergeet hem bij herstarten.
  getZoom: () => Math.round(webFrame.getZoomFactor() * 100),
  setZoom: (percent: number) => {
    if (Number.isFinite(percent)) webFrame.setZoomFactor(Math.min(200, Math.max(50, Math.round(percent))) / 100);
  },
  getUpdateState: (): Promise<UpdateState> => ipcRenderer.invoke("homebase:update-state"),
  checkForUpdates: (): Promise<UpdateState> => ipcRenderer.invoke("homebase:check-updates"),
  installUpdate: (): Promise<UpdateState> => ipcRenderer.invoke("homebase:install-update"),
  onUpdate: (cb: (s: UpdateState) => void) => {
    const handler = (_e: unknown, s: UpdateState) => cb(s);
    ipcRenderer.on("homebase:update", handler);
    return () => ipcRenderer.removeListener("homebase:update", handler);
  },
  refreshNotifications: () => ipcRenderer.send("homebase:notifications-refresh"),
  onNotifications: (cb: (n: { unread: number }) => void) => {
    const handler = (_e: unknown, n: { unread: number }) => cb({ unread: Number(n?.unread) || 0 });
    ipcRenderer.on("homebase:notifications", handler);
    return () => ipcRenderer.removeListener("homebase:notifications", handler);
  },
  // Vanaf 1.4.0: een pagina in een eigen venster openen (paginamenu in de zijbalk). Alleen paden binnen Homebase.
  openWindow: (path: string) => ipcRenderer.send("homebase:open-window", String(path)),
  // Vanaf 1.5.0: inloggen via de gewone browser (src/browser-login.ts, src/app/login/BrowserLogin.tsx).
  // Vanaf 1.49.0 met { via: "microsoft" }: de browser gaat dan meteen naar Microsoft in plaats van naar het inlogscherm.
  loginInBrowser: (opts?: { via?: string }): Promise<{ ok: boolean; message?: string }> =>
    ipcRenderer.invoke("homebase:login-in-browser", opts?.via === "microsoft" ? "microsoft" : null),
  // Vanaf 1.9.0: hoe vaak de app een systeemmelding geeft over een update (instelling op /instellingen).
  setUpdateReminder: (reminder: string) => ipcRenderer.send("homebase:update-reminder", String(reminder)),
  // Vanaf 1.63.0: licht, donker of zoals het systeem (instelling op /instellingen), voor het venster en de menu's.
  setTheme: (theme: string) => ipcRenderer.send("homebase:theme", String(theme)),
  // Vanaf 1.33.0: de focus-timer in de menubalk (macOS) of de taakbalk (Windows), en de knoppen in dat menu.
  setFocus: (focus: unknown) => ipcRenderer.send("homebase:focus", focus ?? null),
  onFocusCommand: (cb: (command: string) => void) => {
    const handler = (_e: unknown, c: unknown) => {
      if (c === "pause" || c === "resume" || c === "stop" || c === "skip") cb(c);
    };
    ipcRenderer.on("homebase:focus-command", handler);
    return () => ipcRenderer.removeListener("homebase:focus-command", handler);
  },
  // Vanaf de versie na 1.69.0: Bewerk › Herstel en Opnieuw. De functie zegt of de web-app het afhandelde (true).
  onEditCommand: (cb: (command: EditCommand) => unknown) => {
    editHandler = cb;
    return () => {
      if (editHandler === cb) editHandler = null;
    };
  },
  // Vanaf de versie na 1.70.0 (batch 4): het Ga-menu en "Sneltoetsen…" uit het register van de web-app. De app
  // controleert de lijst zelf (src/ga-menu.ts).
  setCommands: (list: unknown) => ipcRenderer.send("homebase:commands", Array.isArray(list) ? list : null),
  // Vanaf de versie na 1.70.0: een menu-item uitvoeren. De functie zegt of het lukte (true); anders de terugval.
  onCommand: (cb: (id: string) => unknown) => {
    commandHandler = cb;
    return () => {
      if (commandHandler === cb) commandHandler = null;
    };
  },
});
