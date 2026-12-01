/**
 * Het icoon in de menubalk (macOS) of het systeemvak (Windows): aantal ongelezen meldingen, de laatste ongelezen
 * meldingen, snelkoppelingen, Homebase openen, Controleren op updates… en Stop.
 *
 * Op macOS is het een template-icoon (zwart op transparant): het systeem kleurt het zelf voor een lichte of donkere
 * menubalk. Bron: build/tray.svg, de PNG's staan in resources/.
 */
import { app, Menu, nativeImage, Tray, type MenuItemConstructorOptions } from "electron";
import path from "node:path";
import type { FeedState } from "./meldingen";

export interface TrayActions {
  open(href?: string): void;
  search(): void;
  newPage(): void;
  markAllRead(): void;
  markRead(id: string, href: string | null): void;
  checkForUpdates(): void;
}

const IN_MENU = 5;
let tray: Tray | null = null;
let actions: TrayActions;

export function createTray(a: TrayActions) {
  actions = a;
  const mac = process.platform === "darwin";
  const icon = nativeImage.createFromPath(path.join(__dirname, "resources", mac ? "trayTemplate.png" : "tray-windows.png"));
  if (mac) icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip("Homebase");
  // Windows: klikken opent Homebase, rechtsklikken toont het menu. macOS: klikken toont het menu.
  if (!mac) tray.on("click", () => actions.open());
  updateTray(null);
  return tray;
}

export function hasTray() {
  return tray !== null && !tray.isDestroyed();
}

const cut = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function updateTray(state: FeedState) {
  if (!tray || tray.isDestroyed()) return;
  const mac = process.platform === "darwin";
  const feed = state && state !== "uit" ? state : null;
  const unread = feed?.unread ?? 0;

  if (mac) tray.setTitle(unread > 0 ? (unread > 99 ? "99+" : String(unread)) : "", { fontType: "monospacedDigit" });
  tray.setToolTip(unread > 0 ? `Homebase: ${unread} ongelezen ${unread === 1 ? "melding" : "meldingen"}` : "Homebase");

  const items: MenuItemConstructorOptions[] = [];
  if (state === "uit") {
    items.push({ label: "Niet ingelogd", enabled: false }, { label: "Inloggen…", click: () => actions.open("/") });
  } else if (feed) {
    items.push({ label: unread === 0 ? "Geen ongelezen meldingen" : unread === 1 ? "1 ongelezen melding" : `${unread} ongelezen meldingen`, enabled: false });
    for (const m of feed.items.filter((x) => !x.read).slice(0, IN_MENU)) {
      items.push({ label: cut(m.line), click: () => actions.markRead(m.id, m.href) });
    }
    if (unread > 0) items.push({ label: "Alles gelezen", click: () => actions.markAllRead() });
  } else {
    items.push({ label: "Meldingen ophalen…", enabled: false });
  }

  items.push(
    { type: "separator" },
    { label: "Overzicht", click: () => actions.open("/overzicht") },
    { label: "Notities & taken", click: () => actions.open("/notities") },
    { label: "Zoeken…", click: () => actions.search() },
    { label: "Nieuwe pagina", click: () => actions.newPage() },
    { type: "separator" },
    { label: "Homebase openen", click: () => actions.open() },
    { label: "Controleren op updates…", click: () => actions.checkForUpdates() },
    { type: "separator" },
    { label: "Stop Homebase", click: () => app.quit() },
  );
  tray.setContextMenu(Menu.buildFromTemplate(items));
  if (!app.isPackaged) console.log(`Menubalk: [${unread}] ${items.map((i) => i.label ?? "—").join(" | ")}${mac ? ` · Dock: "${app.dock?.getBadge() ?? ""}"` : ""}`);
}
