import type { TekstKey } from "./teksten";

/**
 * Het commandoregister (F4, docs/ux-visie.md 3.1 en 3.2): elke actie één keer beschreven. Uit deze lijst komen de
 * sneltoetsen, het ?-overzicht, de acties in Ctrl+K, de tooltips met toets en het Ga-menu van de desktop-app.
 *
 * Puur: geen React, geen DOM. Het uitvoeren zit in src/components/Toetsen.tsx (`useCommando`), zodat een scherm zijn
 * eigen uitvoering geeft en dezelfde beschrijving houdt.
 *
 * Toetsnotatie: één toets is de `key` van de browser in kleine letters ("j", "enter", "arrowdown", " ", "?", "/").
 * "mod+" is Ctrl, op een Mac ⌘. Een spatie tussen twee toetsen is een reeks: "g m" is eerst G, dan M.
 */

/** Waar een toets geldt. "overal" is in de hele werkplek; de rest zet een scherm aan met `useToetsScope`. */
export type CommandoScope = "overal" | "lijst" | "mijn-werk" | "inbox" | "notities" | "bord" | "pagina";

/** Kopjes in het ?-overzicht en in Ctrl+K. */
export type CommandoGroep = "ga" | "maak" | "lijst" | "bewerk" | "hulp";

export interface Commando {
  id: string;
  label: TekstKey;
  /** Extra zoekwoorden voor Ctrl+K ("instellingen" vindt ook "voorkeuren"). */
  synoniemen?: string[];
  toetsen?: string[];
  scopes: CommandoScope[];
  groep: CommandoGroep;
  /** Een ga-naar-actie: waar hij heen gaat. */
  href?: string;
  /** In Ctrl+K te vinden. */
  palet?: boolean;
  /** In het Ga-menu van de desktop-app (besluit 48), met de sneltoets van het menu. */
  desktop?: { accelerator?: string };
  /**
   * De tool in de API en MCP die hetzelfde doet (besluit 19). `null` betekent: alleen het scherm, zoals navigeren of
   * de volgende regel kiezen. De test in tests/commandos.test.ts controleert dat elke kernactie er één heeft.
   */
  tool?: string | null;
  /** Kernactie uit M2: moet een toets of een Ctrl+K-regel hebben, en een tool. */
  kern?: boolean;
}

export const COMMANDOS: readonly Commando[] = [
  // --- Ga naar ------------------------------------------------------------------------------------------------------
  { id: "ga.mijn-werk", label: "commando.ga.mijnWerk", toetsen: ["g m"], scopes: ["overal"], groep: "ga", href: "/mijn-werk", palet: true, desktop: { accelerator: "CmdOrCtrl+Shift+H" }, tool: null, kern: true, synoniemen: ["taken", "vandaag", "werkplek"] },
  { id: "ga.inbox", label: "commando.ga.inbox", toetsen: ["g i"], scopes: ["overal"], groep: "ga", href: "/inbox", palet: true, desktop: {}, tool: null, synoniemen: ["meldingen", "notificaties"] },
  { id: "ga.notities", label: "commando.ga.notities", toetsen: ["g n"], scopes: ["overal"], groep: "ga", href: "/notities", palet: true, desktop: { accelerator: "CmdOrCtrl+Shift+T" }, tool: null, synoniemen: ["to-do", "todo", "taken"] },
  { id: "ga.borden", label: "commando.ga.borden", toetsen: ["g b"], scopes: ["overal"], groep: "ga", href: "/borden", palet: true, desktop: {}, tool: null, synoniemen: ["boards", "projecten"] },
  { id: "ga.focus", label: "commando.ga.focus", scopes: ["overal"], groep: "ga", href: "/focus", palet: true, desktop: { accelerator: "CmdOrCtrl+Shift+F" }, tool: null, synoniemen: ["timer", "pomodoro"] },

  // --- Maken --------------------------------------------------------------------------------------------------------
  { id: "maak.vastleggen", label: "commando.maak.vastleggen", toetsen: ["t"], scopes: ["overal"], groep: "maak", href: "/vastleggen", palet: true, tool: "quick_capture", kern: true, synoniemen: ["snel", "noteren"] },

  // --- Lijsten (3.2) -----------------------------------------------------------------------------------------------
  { id: "lijst.volgende", label: "commando.lijst.volgende", toetsen: ["j", "arrowdown"], scopes: ["lijst"], groep: "lijst", tool: null },
  { id: "lijst.vorige", label: "commando.lijst.vorige", toetsen: ["k", "arrowup"], scopes: ["lijst"], groep: "lijst", tool: null },
  { id: "lijst.openen", label: "commando.lijst.openen", toetsen: ["enter"], scopes: ["lijst"], groep: "lijst", tool: "get_page", kern: true },
  { id: "lijst.afhandelen", label: "commando.lijst.afhandelen", toetsen: [" ", "e"], scopes: ["mijn-werk", "notities", "inbox"], groep: "lijst", tool: "complete_task", kern: true },
  { id: "lijst.later", label: "commando.lijst.later", toetsen: ["l", "h"], scopes: ["mijn-werk", "inbox"], groep: "lijst", tool: "reschedule_task", kern: true },
  { id: "lijst.deadline", label: "commando.lijst.deadline", toetsen: ["d"], scopes: ["mijn-werk"], groep: "lijst", tool: "reschedule_task", kern: true },
  { id: "lijst.mijnDag", label: "commando.lijst.mijnDag", toetsen: ["m"], scopes: ["mijn-werk", "inbox"], groep: "lijst", tool: "set_day_plan" },
  { id: "lijst.antwoorden", label: "commando.lijst.antwoorden", toetsen: ["r"], scopes: ["inbox"], groep: "lijst", tool: "add_comment", kern: true },
  { id: "lijst.nieuw", label: "commando.lijst.nieuw", toetsen: ["n"], scopes: ["notities", "bord"], groep: "lijst", tool: "add_row", kern: true },
  { id: "lijst.zoeken", label: "commando.lijst.zoeken", toetsen: ["/"], scopes: ["lijst"], groep: "lijst", tool: "search_pages" },

  // --- Bord als raster (batch 4R, BO-6, BO-11). Het raster handelt deze toetsen zelf af (src/components/board/grid.ts);
  // hier staan ze voor het ?-overzicht. Enter staat er niet bij: die hoort in 3.2 bij "openen" in een lijst.
  { id: "bord.openen", label: "commando.bord.openen", toetsen: ["shift+enter"], scopes: ["bord"], groep: "lijst", tool: "get_page" }, // 4R
  { id: "bord.bewerken", label: "commando.bord.bewerken", toetsen: ["f2"], scopes: ["bord"], groep: "lijst", tool: "update_row" }, // 4R
  { id: "bord.rij", label: "commando.bord.rij", toetsen: [" "], scopes: ["bord"], groep: "lijst", tool: null }, // 4R
  { id: "bord.loslaten", label: "commando.bord.loslaten", toetsen: ["escape"], scopes: ["bord"], groep: "lijst", tool: null }, // 4R

  // --- Bewerken -----------------------------------------------------------------------------------------------------
  { id: "bewerk.ongedaan", label: "commando.bewerk.ongedaan", toetsen: ["mod+z"], scopes: ["overal"], groep: "bewerk", tool: "revert_activity", kern: true },

  // --- Hulp ---------------------------------------------------------------------------------------------------------
  { id: "hulp.palet", label: "commando.hulp.palet", toetsen: ["mod+k"], scopes: ["overal"], groep: "hulp", tool: "search_pages" },
  { id: "hulp.toetsen", label: "commando.hulp.toetsen", toetsen: ["?"], scopes: ["overal"], groep: "hulp", palet: true, desktop: { accelerator: "CmdOrCtrl+/" }, tool: null, synoniemen: ["sneltoetsen", "toetsenbord", "help"] },
];

const byId = new Map(COMMANDOS.map((c) => [c.id, c]));

export function commando(id: string): Commando | undefined {
  return byId.get(id);
}

/** Een toetsaanslag als tekst in de notatie van het register, of null voor losse modifiers. */
export function toetsVan(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">, mac: boolean): string | null {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
  if (["control", "meta", "shift", "alt", "os", "capslock"].includes(key)) return null;
  if (e.altKey) return null;
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (e.ctrlKey || e.metaKey) return mod ? `mod+${key}` : null;
  return key;
}

/**
 * Wat hoort bij de toetsen tot nu toe (een reeks, zoals ["g", "m"])? `match` is het commando als de reeks compleet is;
 * `prefix` zegt dat er een langere reeks met dit begin bestaat (dan wachten op de volgende toets).
 */
export function zoekToets(reeks: string[], scopes: ReadonlySet<CommandoScope>): { match: Commando | null; prefix: boolean } {
  const tekst = reeks.join(" ");
  let match: Commando | null = null;
  let prefix = false;
  for (const c of COMMANDOS) {
    if (!c.scopes.some((s) => scopes.has(s))) continue;
    for (const k of c.toetsen ?? []) {
      if (k === tekst) match ??= c;
      else if (k.startsWith(`${tekst} `)) prefix = true;
    }
  }
  return { match, prefix };
}

const NAMEN: Record<string, string> = {
  " ": "Spatie",
  enter: "Enter",
  escape: "Esc",
  arrowdown: "↓",
  arrowup: "↑",
  arrowleft: "←",
  arrowright: "→",
  home: "Home",
  end: "End",
  backspace: "⌫",
  tab: "Tab",
};

/** Een toets om te tonen, als losse knopjes: "g m" → ["G", "M"], "mod+k" → ["⌘", "K"] of ["Ctrl", "K"]. */
export function toonToets(toets: string, mac: boolean): string[] {
  const delen = toets === " " ? [" "] : toets.split(" ");
  return delen.flatMap((deel) => {
    if (deel === " ") return [NAMEN[" "]];
    const stukken = deel.split("+").filter(Boolean);
    const laatste = deel.endsWith("+") ? "+" : stukken.pop()!;
    const mods = stukken.map((m) => (m === "mod" ? (mac ? "⌘" : "Ctrl") : m === "shift" ? (mac ? "⇧" : "Shift") : m));
    return [...mods, NAMEN[laatste] ?? laatste.toUpperCase()];
  });
}

/** De eerste toets van een commando als korte tekst, voor een tooltip: "Afhandelen (E)". Zonder toets: het label. */
export function metToets(label: string, id: string, mac: boolean): string {
  const k = commando(id)?.toetsen?.[0];
  return k ? `${label} (${toonToets(k, mac).join(mac ? "" : "+")})` : label;
}

/** Commando's voor het ?-overzicht: wat in deze scopes werkt, in de volgorde van het register, per groep. */
export function voorOverzicht(scopes: ReadonlySet<CommandoScope>): { groep: CommandoGroep; commandos: Commando[] }[] {
  const groepen: CommandoGroep[] = ["lijst", "maak", "ga", "bewerk", "hulp"];
  return groepen
    .map((groep) => ({ groep, commandos: COMMANDOS.filter((c) => c.groep === groep && c.toetsen?.length && c.scopes.some((s) => scopes.has(s))) }))
    .filter((g) => g.commandos.length);
}
