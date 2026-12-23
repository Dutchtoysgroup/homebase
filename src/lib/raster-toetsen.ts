/**
 * Het bord met het toetsenbord (F4, batch 4R; docs/ux-visie.md 2.3 en 3.2, BO-6, BO-11, besluit 31).
 *
 * Puur: geen React en geen DOM. Het raster (src/components/board/grid.ts) vraagt hier wat een toets op een cel doet;
 * de celvensters (src/components/database/Popover.tsx en de zoeklijsten) vragen hier welke regel er na een pijltje
 * aan de beurt is. Zo zijn de afspraken te testen zonder browser.
 */

export type Pos = { r: number; c: number };

/** De delen van een toetsaanslag die we nodig hebben. */
export type Toets = Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey">;

export interface CelStaat {
  /** De cel waar de toets binnenkwam (of de actieve cel). */
  pos: Pos;
  /** Staat de focus op de cel zelf (niet op een knop of veld erin)? */
  opCel: boolean;
  /** Is de cel gekozen? Na Esc is hij losgelaten: dan zijn letters weer voor de sneltoetsen (T, N, G…). */
  gekozen: boolean;
  /** Is er een selectie van meer dan één cel? */
  bereik: boolean;
  /** Kun je in deze cel beginnen met typen (naam, tekst, getal, of zoeken in het celvenster) en mag je hem aanpassen? */
  typbaar: boolean;
  /** Mag je op dit bord iets aanpassen (leegmaken, doortrekken, de rij aanvinken)? */
  bewerkbaar: boolean;
  /** De laatste regel en kolom van het raster (kolom 0 is de naam). */
  maxR: number;
  maxC: number;
}

export type RasterActie =
  /** Naar een andere cel; met Shift erbij wordt het een selectie. */
  | { soort: "naar"; pos: Pos; uitbreiden: boolean }
  /** Bewerken: het celvenster openen of het tekstveld, zoals erop klikken. Bij de naam: de naam wijzigen. */
  | { soort: "bewerk" }
  /** Het item openen in het zijpaneel (zoals op de naam klikken). */
  | { soort: "open" }
  /** De rij aan- of uitvinken (de bestaande selectie met de bulkbalk). */
  | { soort: "rij" }
  /** Typen om te bewerken: het veld (of het zoek- of datumveld van het celvenster) gaat open met dit teken erin. */
  | { soort: "typ"; teken: string }
  /** Een letter op een gekozen cel waar je niet in kunt typen: niets doen, maar ook geen sneltoets (3.2). */
  | { soort: "slik" }
  /** Esc: de cel loslaten. De focus blijft staan; letters zijn weer voor de sneltoetsen. */
  | { soort: "los" }
  /** Esc met een selectie van meer cellen: alleen de selectie weg. */
  | { soort: "bereikWeg" }
  /** Delete of Backspace: de selectie leegmaken. */
  | { soort: "leeg" }
  /** Ctrl/Cmd+D: de bovenste waarde naar beneden doortrekken. */
  | { soort: "doortrekken" };

const STAPPEN: Record<string, Pos> = {
  ArrowUp: { r: -1, c: 0 },
  ArrowDown: { r: 1, c: 0 },
  ArrowLeft: { r: 0, c: -1 },
  ArrowRight: { r: 0, c: 1 },
};

const binnen = (p: Pos, maxR: number, maxC: number): Pos => ({
  r: Math.max(0, Math.min(maxR, p.r)),
  c: Math.max(0, Math.min(maxC, p.c)),
});

/** Eén teken dat je kunt typen (letter, cijfer, leesteken), zonder Ctrl, Cmd of Alt. */
export function isTypteken(k: Toets): boolean {
  return k.key.length === 1 && k.key !== " " && !k.ctrlKey && !k.metaKey && !k.altKey;
}

/**
 * Wat een toets op een cel van het raster doet, of null: dan doet het raster niets en gaat de toets door (naar de
 * sneltoetsen van de werkplek, of het gewone gedrag van de browser).
 */
export function rasterToets(k: Toets, s: CelStaat): RasterActie | null {
  const mod = k.ctrlKey || k.metaKey;
  const stap = STAPPEN[k.key];
  if (stap) return { soort: "naar", pos: binnen({ r: s.pos.r + stap.r, c: s.pos.c + stap.c }, s.maxR, s.maxC), uitbreiden: k.shiftKey };
  if (k.key === "Tab") {
    // Aan de rand van het raster: Tab gaat gewoon verder naar wat na het raster komt.
    if ((!k.shiftKey && s.pos.c >= s.maxC) || (k.shiftKey && s.pos.c <= 0)) return null;
    return { soort: "naar", pos: { r: s.pos.r, c: s.pos.c + (k.shiftKey ? -1 : 1) }, uitbreiden: false };
  }
  if ((k.key === "Delete" || k.key === "Backspace") && s.bewerkbaar) return { soort: "leeg" };
  if (mod && k.key.toLowerCase() === "d" && s.bewerkbaar) return { soort: "doortrekken" };
  if (k.key === "Escape") {
    if (s.bereik) return { soort: "bereikWeg" };
    return s.opCel && s.gekozen ? { soort: "los" } : null;
  }
  // Wat hierna komt, geldt alleen als de focus op de cel zelf staat (niet op een knop of in een veld erin).
  // Een letter op een knop in een gekozen cel (na een klik met de muis) is ook geen sneltoets: N maakt dan geen item.
  if (!s.opCel) return s.gekozen && isTypteken(k) && k.key !== "?" ? { soort: "slik" } : null;
  if (mod || k.altKey) return null;
  if (k.key === "Enter") return k.shiftKey || s.pos.c === 0 ? { soort: "open" } : { soort: "bewerk" };
  if (k.key === "F2") return { soort: "bewerk" };
  if (k.key === " ") return s.bewerkbaar ? { soort: "rij" } : { soort: "slik" };
  if (!isTypteken(k) || !s.gekozen) return null;
  // ? opent altijd het overzicht van de sneltoetsen, ook op een gekozen cel.
  if (k.key === "?") return null;
  return s.typbaar ? { soort: "typ", teken: k.key } : { soort: "slik" };
}

/** Veldsoorten waarin je in de cel zelf kunt beginnen met typen. */
const TYPBAAR = new Set(["text", "url", "number", "phone", "email", "place"]);
export function typbaarType(type: string): boolean {
  return TYPBAAR.has(type);
}
/** Bij meer keuzes dan dit staat het zoekveld van een keuzevenster er meteen; anders zodra je begint te typen. */
export const VEEL_KEUZES = 7;
/** Veldsoorten met een celvenster met een zoek- of datumveld: typen opent het venster met die letter er al in. */
const VENSTER = new Set(["status", "select", "multiSelect", "person", "date", "relation"]);
export function vensterType(type: string): boolean {
  return VENSTER.has(type);
}

/**
 * De volgende regel in een keuzelijst (statussen, personen, menu's): ↓ en ↑ lopen rond, Home en End naar de eerste
 * en de laatste. Null: geen lijsttoets, of een lege lijst.
 */
export function lijstStap(huidig: number, lengte: number, key: string): number | null {
  if (lengte <= 0) return null;
  const nu = huidig < 0 || huidig >= lengte ? -1 : huidig;
  switch (key) {
    case "ArrowDown":
      return nu < 0 ? 0 : (nu + 1) % lengte;
    case "ArrowUp":
      return nu < 0 ? lengte - 1 : (nu - 1 + lengte) % lengte;
    case "Home":
      return 0;
    case "End":
      return lengte - 1;
    default:
      return null;
  }
}

/**
 * Mag een toets in het bord door naar de sneltoetsen van de werkplek (?, de G-reeksen, T en N)? Alleen een teken
 * zonder Ctrl/Cmd/Alt, en niet tijdens het bewerken: niet in een tekstveld en niet terwijl er een celvenster open is.
 * (Wat het raster zelf afhandelt, zoals typen om te bewerken, komt hier niet eens langs.)
 */
export function naarSneltoetsen(k: Toets, opts: { tekstveld: boolean; vensterOpen: boolean }): boolean {
  return isTypteken(k) && !opts.tekstveld && !opts.vensterOpen;
}
