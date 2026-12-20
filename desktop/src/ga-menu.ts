/**
 * Het Ga-menu en "Sneltoetsen…" uit het commandoregister van de web-app (batch 4, besluit 48).
 *
 * De app kan src/ van de web-app niet importeren; de web-app stuurt daarom de lijst via de brug
 * (`homebaseDesktop.setCommands`, src/components/DesktopCommandos.tsx). Hier: de lijst controleren en met de vaste
 * onderdelen van het menu samenvoegen. Puur (geen Electron), zodat het te testen is (tests/desktop-ga-menu.test.ts).
 */

/** Gelijk aan `DesktopMenuCommando` in src/lib/desktop-menu.ts. */
export type DesktopCommand = { id: string; label: string; accelerator?: string; groep: string; href?: string };

/** Een vast onderdeel van het Ga-menu. `covers`: paden waarmee een registerregel dit onderdeel vervangt. */
export type FixedEntry = { label: string; accelerator?: string; click: () => void; covers?: string[] } | "separator";

/** Een menuregel, als de opties van Electron (MenuItemConstructorOptions), zonder Electron te importeren. */
export type MenuEntry = { label: string; accelerator?: string; click: () => void } | { type: "separator" };

const MAX = 40;
const ID = /^[a-z][a-z0-9.-]{0,63}$/;
const MODS = new Set(["cmdorctrl", "commandorcontrol", "ctrl", "control", "cmd", "command", "alt", "option", "shift", "super", "meta"]);
const KEY = /^([a-z0-9]|f([1-9]|1[0-9]|2[0-4])|[/[\]\\;',.=`-]|plus|space|tab|enter|up|down|left|right|home|end|pageup|pagedown)$/;

/**
 * Sneltoetsen die al bij een ander menu horen (Bewerk, Weergave, Venster, Homebase). Daar wint het vaste menu: de
 * registerregel komt er zonder sneltoets in.
 */
export const RESERVED = [
  "CmdOrCtrl+Z", "Shift+CmdOrCtrl+Z", "Control+Y", "CmdOrCtrl+X", "CmdOrCtrl+C", "CmdOrCtrl+V", "Shift+CmdOrCtrl+V",
  "Alt+Shift+CmdOrCtrl+V", "CmdOrCtrl+A", "CmdOrCtrl+R", "Shift+CmdOrCtrl+R", "CmdOrCtrl+Alt+R", "CmdOrCtrl+0",
  "CmdOrCtrl+Plus", "CmdOrCtrl+=", "CmdOrCtrl+-", "F11", "Control+Command+F", "CmdOrCtrl+M", "CmdOrCtrl+W", "CmdOrCtrl+Q",
  "Command+H", "Alt+Command+H", "Alt+CmdOrCtrl+I", "Shift+CmdOrCtrl+I",
];

/**
 * Een sneltoets in één vorm, om te vergelijken: modifiers op volgorde, CmdOrCtrl als Cmd (macOS) of Ctrl. Geeft null
 * voor iets wat geen geldige sneltoets is, of een zonder Ctrl, Cmd of Alt (een losse letter zou typen in de weg zitten).
 */
export function normalizeAccelerator(accelerator: string, mac: boolean): string | null {
  if (typeof accelerator !== "string" || accelerator.length > 40) return null;
  const parts = accelerator.split("+").map((p) => p.trim().toLowerCase());
  const key = parts.pop() ?? "";
  if (!KEY.test(key) || parts.some((p) => !MODS.has(p))) return null;
  const mods = new Set(
    parts.map((p) => {
      if (p === "cmdorctrl" || p === "commandorcontrol") return mac ? "cmd" : "ctrl";
      if (p === "control") return "ctrl";
      if (p === "command" || p === "meta" || p === "super") return "cmd";
      if (p === "option") return "alt";
      return p;
    }),
  );
  if (!/^f\d+$/.test(key) && !mods.has("ctrl") && !mods.has("cmd") && !mods.has("alt")) return null;
  return [...[...mods].sort(), key].join("+");
}

/** Controleert de lijst uit de web-app. Ongeldige regels vallen weg; geen lijst (of een lege): null. */
export function parseCommands(raw: unknown): DesktopCommand[] | null {
  if (!Array.isArray(raw)) return null;
  const out: DesktopCommand[] = [];
  const seen = new Set<string>();
  for (const r of raw.slice(0, MAX)) {
    if (!r || typeof r !== "object") continue;
    const { id, label, accelerator, groep, href } = r as Record<string, unknown>;
    if (typeof id !== "string" || !ID.test(id) || seen.has(id)) continue;
    if (typeof label !== "string" || !label.trim() || label.length > 80) continue;
    if (typeof groep !== "string" || !/^[a-z-]{1,20}$/.test(groep)) continue;
    const c: DesktopCommand = { id, label: label.trim(), groep };
    // Alleen geldige sneltoetsen; een ongeldige zou Electron laten klagen. Op beide platformen te lezen.
    if (typeof accelerator === "string" && normalizeAccelerator(accelerator, false) && normalizeAccelerator(accelerator, true)) c.accelerator = accelerator;
    // Alleen een pad binnen Homebase, voor de terugval.
    if (typeof href === "string" && /^\/(?!\/)[\w\-/.?=&%]*$/.test(href) && href.length <= 200) c.href = href;
    seen.add(id);
    out.push(c);
  }
  return out.length ? out : null;
}

/**
 * Het Ga-menu: zonder lijst de vaste onderdelen zoals altijd (oude web-app). Met lijst eerst de registerregels
 * (behalve groep "hulp", die naar Help gaan), dan de vaste onderdelen die het register niet vervangt. Een vaste
 * sneltoets die het register nu gebruikt, valt weg bij het vaste onderdeel.
 */
export function gaMenu(fixed: FixedEntry[], commands: DesktopCommand[] | null, run: (c: DesktopCommand) => void, mac: boolean): MenuEntry[] {
  const asEntry = (f: FixedEntry, drop?: Set<string>): MenuEntry => {
    if (f === "separator") return { type: "separator" };
    const n = f.accelerator ? normalizeAccelerator(f.accelerator, mac) : null;
    return { label: f.label, ...(f.accelerator && !(n && drop?.has(n)) ? { accelerator: f.accelerator } : {}), click: f.click };
  };
  const reg = (commands ?? []).filter((c) => c.groep !== "hulp");
  if (!reg.length) return fixed.map((f) => asEntry(f));

  const reserved = new Set(RESERVED.map((a) => normalizeAccelerator(a, mac)));
  const used = new Set<string>();
  const regEntries: MenuEntry[] = reg.map((c) => commandEntry(c, run, mac, reserved, used));
  const hrefs = new Set(reg.flatMap((c) => (c.href ? [c.href] : [])));
  const kept = fixed.filter((f) => f === "separator" || !f.covers?.some((h) => hrefs.has(h))).map((f) => asEntry(f, used));
  return tidy([...regEntries, { type: "separator" }, ...kept]);
}

/** Help: de registerregels van groep "hulp" ("Sneltoetsen…"), bovenaan. Zonder lijst: niets (het menu van nu). */
export function helpMenu(commands: DesktopCommand[] | null, run: (c: DesktopCommand) => void, mac: boolean): MenuEntry[] {
  const reserved = new Set(RESERVED.map((a) => normalizeAccelerator(a, mac)));
  const used = new Set<string>();
  // Sneltoetsen uit het Ga-menu gaan voor (dat staat eerder in de menubalk).
  for (const c of commands ?? []) {
    const n = c.groep !== "hulp" && c.accelerator ? normalizeAccelerator(c.accelerator, mac) : null;
    if (n && !reserved.has(n)) used.add(n);
  }
  const entries = (commands ?? []).filter((c) => c.groep === "hulp").map((c) => commandEntry(c, run, mac, reserved, used));
  return entries.length ? [...entries, { type: "separator" }] : [];
}

function commandEntry(c: DesktopCommand, run: (c: DesktopCommand) => void, mac: boolean, reserved: Set<string | null>, used: Set<string>): MenuEntry {
  const n = c.accelerator ? normalizeAccelerator(c.accelerator, mac) : null;
  const ok = Boolean(n && !reserved.has(n) && !used.has(n));
  if (ok) used.add(n!);
  return { label: c.label, ...(ok ? { accelerator: c.accelerator } : {}), click: () => run(c) };
}

/** Geen scheidingslijn aan het begin of eind, en nooit twee achter elkaar. */
function tidy(entries: MenuEntry[]): MenuEntry[] {
  const out: MenuEntry[] = [];
  for (const e of entries) {
    const sep = "type" in e;
    if (sep && (!out.length || "type" in out[out.length - 1])) continue;
    out.push(e);
  }
  while (out.length && "type" in out[out.length - 1]) out.pop();
  return out;
}
