/**
 * De focus-timer (pomodoro) buiten het venster, zoals TickTick dat doet:
 * - macOS: de resterende tijd als tekst naast het Homebase-icoon in de menubalk;
 * - Windows: een voortgangsbalk op de knop in de taakbalk (een icoon in het systeemvak kan geen tekst tonen) en de
 *   tijd in de tooltip van dat icoon;
 * - beide: bovenaan het menu van het icoon de focus met Pauzeren/Doorgaan, Stoppen en Naar Focus.
 *
 * De web-app geeft de stand door (window.homebaseDesktop.setFocus, src/components/focus/FocusEngine.tsx) met tijden op
 * de klok van deze computer. De app telt zelf elke seconde door, ook als het venster dicht is. Knoppen in het menu
 * gaan terug naar de web-app (homebase:focus-command), want de server is de baas over de timer.
 */
import { Notification, type BrowserWindow, type MenuItemConstructorOptions } from "electron";
import { setTrayFocus } from "./tray";
import { endNotice, focusView, parseFocus, type DesktopFocus } from "./focus-view";

export type FocusCommand = "pause" | "resume" | "stop" | "skip";

let state: DesktopFocus | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;
let doneSince: number | null = null;
/** Voor welk einde (endsAt) de melding al is getoond: één keer per focus of pauze. */
let noticeFor: number | null = null;
/** Getoonde meldingen vasthouden, anders ruimt JavaScript ze op en werkt klikken niet meer. */
const notices = new Set<Notification>();
let opts: { getWindow: () => BrowserWindow | null; command: (c: FocusCommand) => void; open: () => void } | null = null;

export function initFocus(o: NonNullable<typeof opts>) {
  opts = o;
}

/** Nieuwe stand uit de web-app (null = er loopt niets, of de gebruiker wil het niet in de menubalk). */
export function setFocus(raw: unknown) {
  state = parseFocus(raw);
  doneSince = null;
  if (ticker) clearInterval(ticker);
  ticker = state && state.pausedMs === null ? setInterval(render, 1000) : null;
  render();
}

const cut = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function render() {
  const win = opts?.getWindow() ?? null;
  if (!state) {
    setTrayFocus(null);
    if (win && !win.isDestroyed()) win.setProgressBar(-1);
    return;
  }
  const now = Date.now();
  const v = focusView(state, now);
  // Voorbij en niemand die de volgende stand stuurt (venster dicht): zelf een melding (de web-app draait niet, dus
  // die kan het niet), en na even 00:00 weer weg. Bij openen rondt de web-app de focus af en telt hij mee.
  if (v.done) {
    doneSince ??= now;
    const notice = endNotice(state, now, Boolean(win && !win.isDestroyed()));
    if (notice && noticeFor !== state.endsAt) {
      noticeFor = state.endsAt;
      showNotice(notice);
    }
    if (now - doneSince > 5_000 && !win) return setFocus(null);
  }
  const title = v.paused ? `${v.clock} ⏸︎` : v.clock;
  const tooltip = `${v.label}: ${v.clock}${v.paused ? " (stilgezet)" : ""}${state.task ? ` · ${state.task}` : ""}`;
  const menu: MenuItemConstructorOptions[] = [{ label: `${v.label}${v.paused ? " (stilgezet)" : ""}${state.task ? ` · ${cut(state.task)}` : ""}`, enabled: false }];
  if (state.phase === "focus") {
    menu.push(v.paused ? { label: "Doorgaan", click: () => opts?.command("resume") } : { label: "Pauzeren", click: () => opts?.command("pause") });
    menu.push({ label: "Stoppen", click: () => opts?.command("stop") });
  } else menu.push({ label: "Pauze overslaan", click: () => opts?.command("skip") });
  menu.push({ label: "Naar Focus", click: () => opts?.open() });
  // Het menu opnieuw opbouwen alleen als er iets anders in staat (niet elke seconde).
  setTrayFocus({ title, tooltip, menuKey: `${state.phase}|${state.mode}|${v.paused}|${state.task ?? ""}`, menu });
  if (process.platform === "win32" && win && !win.isDestroyed()) {
    if (v.progress === null) win.setProgressBar(-1);
    else win.setProgressBar(Math.max(0.01, v.progress), { mode: v.paused ? "paused" : "normal" });
  }
}

function showNotice(content: { title: string; body: string }) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ ...content, silent: false });
  notices.add(n);
  const forget = () => notices.delete(n);
  n.on("click", () => {
    forget();
    opts?.open();
  });
  n.on("close", forget);
  n.on("failed", forget);
  n.show();
}
