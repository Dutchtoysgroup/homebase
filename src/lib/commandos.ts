import type { LabFlag } from "./labs-model";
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
  /** Het scherm handelt de toets zelf af (het raster van het bord), zonder useCommando: dan toch in het ?-overzicht. */
  zelf?: boolean;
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
  /** Met deze Labs-functie aan heet het anders (`metLabs`). */
  lab?: { flag: LabFlag; label: TekstKey };
  /** Alleen voor beheerders: anders staat hij niet in Ctrl+K. */
  beheer?: boolean;
  /**
   * Zonder vaste toets: Ctrl+K toont hem op het scherm waar hij kan. "scherm": het scherm geeft de uitvoering met
   * useCommando. "item": het palet maakt de regel zelf, met het gekozen item erbij (src/lib/scherm-acties.ts).
   */
  hier?: "scherm" | "item";
  /** Kernactie uit M2: moet een toets of een Ctrl+K-regel hebben, en een tool. */
  kern?: boolean;
}

export const COMMANDOS: readonly Commando[] = [
  // --- Ga naar ------------------------------------------------------------------------------------------------------
  { id: "ga.mijn-werk", label: "commando.ga.mijnWerk", toetsen: ["g m"], scopes: ["overal"], groep: "ga", href: "/mijn-werk", palet: true, desktop: { accelerator: "CmdOrCtrl+Shift+H" }, tool: null, kern: true, synoniemen: ["taken", "vandaag", "werkplek", "my work"] },
  { id: "ga.inbox", label: "commando.ga.inbox", toetsen: ["g i"], scopes: ["overal"], groep: "ga", href: "/inbox", palet: true, desktop: {}, tool: null, synoniemen: ["meldingen", "notificaties"] },
  { id: "ga.notities", label: "commando.ga.notities", toetsen: ["g n"], scopes: ["overal"], groep: "ga", href: "/notities", lab: { flag: "alleen-notities", label: "notities2.commando.notities" }, palet: true, desktop: { accelerator: "CmdOrCtrl+Shift+T" }, tool: null, synoniemen: ["to-do", "todo", "taken"] },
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

  // 4S: wat alleen Inbox naar nul kent (src/components/inbox/toetsen.ts). Dezelfde toetsen, nu uit het register.
  { id: "inbox.uitklappen", label: "commando.inbox.uitklappen", toetsen: ["arrowright"], scopes: ["inbox"], groep: "lijst", tool: null }, // 4S
  { id: "inbox.inklappen", label: "commando.inbox.inklappen", toetsen: ["arrowleft"], scopes: ["inbox"], groep: "lijst", tool: null }, // 4S
  { id: "inbox.eerste", label: "commando.inbox.eerste", toetsen: ["home"], scopes: ["inbox"], groep: "lijst", tool: null }, // 4S
  { id: "inbox.laatste", label: "commando.inbox.laatste", toetsen: ["end"], scopes: ["inbox"], groep: "lijst", tool: null }, // 4S

  // --- Bord als raster (batch 4R, BO-6, BO-11). Het raster handelt deze toetsen zelf af (src/components/board/grid.ts);
  // hier staan ze voor het ?-overzicht. Enter staat er niet bij: die hoort in 3.2 bij "openen" in een lijst.
  { id: "bord.openen", label: "commando.bord.openen", toetsen: ["shift+enter"], scopes: ["bord"], groep: "lijst", zelf: true, tool: "get_page" }, // 4R
  { id: "bord.bewerken", label: "commando.bord.bewerken", toetsen: ["f2"], scopes: ["bord"], groep: "lijst", zelf: true, tool: "update_row" }, // 4R
  { id: "bord.rij", label: "commando.bord.rij", toetsen: [" "], scopes: ["bord"], groep: "lijst", zelf: true, tool: null }, // 4R
  { id: "bord.loslaten", label: "commando.bord.loslaten", toetsen: ["escape"], scopes: ["bord"], groep: "lijst", zelf: true, tool: null }, // 4R

  // --- Bewerken -----------------------------------------------------------------------------------------------------
  { id: "bewerk.ongedaan", label: "commando.bewerk.ongedaan", toetsen: ["mod+z"], scopes: ["overal"], groep: "bewerk", tool: "revert_activity", kern: true },

  // Op een item (BO-10): "status klaar", "toewijzen nik" en de rest uit Ctrl+K, voor het open, gekozen of aangewezen item.
  { id: "item.status", label: "palet.actie.status", scopes: ["bord"], groep: "bewerk", hier: "item", tool: "update_row", kern: true },
  { id: "item.deadline", label: "palet.actie.deadline", scopes: ["bord"], groep: "bewerk", hier: "item", tool: "reschedule_board_item", kern: true },
  { id: "item.persoon", label: "palet.actie.persoon", scopes: ["bord"], groep: "bewerk", hier: "item", tool: "update_row", kern: true },
  { id: "item.groep", label: "palet.actie.groep", scopes: ["bord"], groep: "bewerk", hier: "item", tool: "move_row" },
  { id: "item.archief", label: "palet.actie.archief", scopes: ["bord"], groep: "bewerk", hier: "item", tool: "archive_item", kern: true },
  { id: "pagina.todo", label: "actie2.maak", toetsen: ["mod+enter"], scopes: ["pagina"], groep: "bewerk", zelf: true, tool: "create_action_item" },
  { id: "pagina.todoPlek", label: "commando.pagina.todoPlek", toetsen: ["tab"], scopes: ["pagina"], groep: "bewerk", zelf: true, tool: null },
  { id: "pagina.delen", label: "commando.pagina.delen", scopes: ["overal"], groep: "bewerk", hier: "scherm", tool: "share_page", kern: true, synoniemen: ["delen", "share", "toegang", "uitnodigen"] },

  // --- Hulp ---------------------------------------------------------------------------------------------------------
  { id: "hulp.palet", label: "commando.hulp.palet", toetsen: ["mod+k"], scopes: ["overal"], groep: "hulp", tool: "search_pages" },
  { id: "hulp.toetsen", label: "commando.hulp.toetsen", toetsen: ["?"], scopes: ["overal"], groep: "hulp", palet: true, desktop: { accelerator: "CmdOrCtrl+/" }, tool: null, synoniemen: ["sneltoetsen", "toetsenbord", "help"] },

  // 4P: Ctrl+K kent de vaste schermen en acties (NAV-3, NAV-11). Ga-naar heeft geen tool; wat iets doet, wel (besluit 19).
  { id: "ga.vandaag", label: "commando.ga.vandaag", scopes: ["overal"], groep: "ga", href: "/notities?lijst=today", lab: { flag: "alleen-notities", label: "notities2.commando.vandaag" }, palet: true, tool: null, synoniemen: ["vandaag", "today", "to-do", "mijn dag"] },
  { id: "ga.uren", label: "commando.ga.uren", scopes: ["overal"], groep: "ga", href: "/uren", palet: true, tool: null, synoniemen: ["uren", "tijd", "urenregistratie", "timesheet"] },
  { id: "ga.instellingen", label: "commando.ga.instellingen", scopes: ["overal"], groep: "ga", href: "/instellingen", palet: true, tool: null, synoniemen: ["instellingen", "voorkeuren", "settings", "profiel", "thema", "meldingen", "mail"] },
  { id: "ga.afwezig", label: "commando.ga.afwezig", scopes: ["overal"], groep: "ga", href: "/instellingen#afwezig", palet: true, tool: "set_away", synoniemen: ["status", "afwezig", "vakantie", "ziek", "vrij", "vervanger"] },
  { id: "ga.archief", label: "commando.ga.archief", scopes: ["overal"], groep: "ga", href: "/archief", palet: true, tool: null, synoniemen: ["archief", "gearchiveerd", "archive"] },
  { id: "ga.prullenbak", label: "commando.ga.prullenbak", scopes: ["overal"], groep: "ga", href: "/prullenbak", palet: true, tool: null, synoniemen: ["prullenbak", "verwijderd", "weggegooid", "trash", "terugzetten"] },
  { id: "ga.gids", label: "commando.ga.gids", scopes: ["overal"], groep: "ga", href: "/gids", palet: true, tool: null, synoniemen: ["gids", "uitleg", "handleiding", "hulp", "beginnen"] },
  { id: "ga.automatiseringen", label: "commando.ga.automatiseringen", scopes: ["overal"], groep: "ga", href: "/automatiseringen", palet: true, tool: null, synoniemen: ["automatiseringen", "automatisering", "recepten", "regels", "automations"] },
  { id: "ga.productcontrole", label: "commando.ga.productcontrole", scopes: ["overal"], groep: "ga", href: "/productcontrole", palet: true, tool: "compare_product_documents", synoniemen: ["product", "productinformatie", "vergelijken", "specificaties", "controle"] },
  { id: "ga.download", label: "commando.ga.download", scopes: ["overal"], groep: "ga", href: "/download", palet: true, tool: null, synoniemen: ["app", "downloaden", "desktop", "mac", "windows"] },
  { id: "maak.bord", label: "commando.maak.bord", scopes: ["overal"], groep: "maak", href: "/borden?nieuw", palet: true, tool: "create_database", synoniemen: ["nieuw bord", "bord maken", "board", "project"] },
  { id: "maak.team", label: "commando.maak.team", scopes: ["overal"], groep: "maak", href: "/ruimte/nieuw", palet: true, tool: "create_shared_space", beheer: true, synoniemen: ["nieuw team", "team maken", "ruimte"] },
  // Uitloggen heeft geen tool: een API-sleutel of MCP-koppeling log je niet uit, die trek je in bij Instellingen.
  { id: "hulp.uitloggen", label: "commando.hulp.uitloggen", scopes: ["overal"], groep: "hulp", palet: true, tool: null, synoniemen: ["uitloggen", "afmelden", "log out", "logout", "sign out"] },
];

/** Dezelfde commando's, met de naam die hoort bij de Labs-functies die voor jou aan staan. */
export function metLabs(lijst: readonly Commando[], labs: ReadonlySet<LabFlag>): Commando[] {
  return lijst.map((c) => (c.lab && labs.has(c.lab.flag) ? { ...c, label: c.lab.label } : c));
}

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
export function voorOverzicht(scopes: ReadonlySet<CommandoScope>, heeft: (id: string) => boolean = () => true): { groep: CommandoGroep; commandos: Commando[] }[] {
  const groepen: CommandoGroep[] = ["lijst", "maak", "ga", "bewerk", "hulp"];
  return groepen
    .map((groep) => ({ groep, commandos: COMMANDOS.filter((c) => c.groep === groep && c.toetsen?.length && c.scopes.some((s) => scopes.has(s)) && (groep !== "lijst" || c.zelf || heeft(c.id))) }))
    .filter((g) => g.commandos.length);
}
