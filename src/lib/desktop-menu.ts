import { COMMANDOS, type CommandoGroep } from "./commandos";
import { t, type TekstKey } from "./teksten";

/**
 * Het Ga-menu en "Sneltoetsen…" van de desktop-app uit het commandoregister (batch 4, besluit 48). De app kan
 * src/ niet importeren, dus de web-app stuurt deze lijst via de brug (`setCommands`, desktop/src/preload.ts); de app
 * bouwt er het menu mee (desktop/src/ga-menu.ts). Puur: geen React, geen DOM.
 */

/** Eén regel voor het menu van de app. Gelijk aan `DesktopCommand` in desktop/src/ga-menu.ts. */
export interface DesktopMenuCommando {
  id: string;
  label: string;
  /** Electron-notatie, zoals "CmdOrCtrl+Shift+H". */
  accelerator?: string;
  groep: CommandoGroep;
  /** Voor de terugval in de app als de web-app het commando niet kan uitvoeren. */
  href?: string;
}

/** Een eigen menutekst waar het menu meer vraagt dan het label ("Sneltoetsen…" opent een venster). */
const MENU_LABEL: Partial<Record<string, TekstKey>> = {
  "hulp.toetsen": "desktopMenu.sneltoetsen",
};

/** De commando's met `desktop` in het register, in de volgorde van het register. */
export function desktopMenuCommandos(): DesktopMenuCommando[] {
  return COMMANDOS.filter((c) => c.desktop).map((c) => ({
    id: c.id,
    label: t(MENU_LABEL[c.id] ?? c.label),
    ...(c.desktop?.accelerator ? { accelerator: c.desktop.accelerator } : {}),
    groep: c.groep,
    ...(c.href ? { href: c.href } : {}),
  }));
}

type Toets = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

const CODE: Record<string, string> = { "/": "Slash", "[": "BracketLeft", "]": "BracketRight", ",": "Comma", ".": "Period", ";": "Semicolon", "-": "Minus", "=": "Equal" };

/**
 * Is deze toetsaanslag de sneltoets van het menu? Voor het dubbel-filter: op Windows en Linux komt een sneltoets
 * zowel bij de pagina als bij het menu aan. Heeft de pagina hem al afgehandeld, dan telt het menu niet nog eens.
 */
export function isMenuToets(accelerator: string, e: Toets, mac: boolean): boolean {
  const delen = accelerator.split("+").map((d) => d.toLowerCase());
  const toets = delen.pop() ?? "";
  let ctrl = false;
  let meta = false;
  let alt = false;
  let shift = false;
  for (const d of delen) {
    if (d === "cmdorctrl" || d === "commandorcontrol") {
      if (mac) meta = true;
      else ctrl = true;
    } else if (d === "ctrl" || d === "control") ctrl = true;
    else if (d === "cmd" || d === "command" || d === "meta" || d === "super") meta = true;
    else if (d === "alt" || d === "option") alt = true;
    else if (d === "shift") shift = true;
  }
  if (e.ctrlKey !== ctrl || e.metaKey !== meta || e.altKey !== alt || e.shiftKey !== shift) return false;
  if (e.key.toLowerCase() === toets) return true;
  const code = /^[a-z]$/.test(toets) ? `Key${toets.toUpperCase()}` : /^\d$/.test(toets) ? `Digit${toets}` : CODE[toets];
  return Boolean(code && e.code === code);
}
