import { addDays } from "./db-model";
import type { Priority, Repeat, RepeatFreq } from "./notes-model";

/**
 * De ene ontleding van een getypte regel (bouwsteen F5, docs/ux-visie.md 3.1). "Banner checken morgen 14:00 !hoog" geeft
 * de titel "Banner checken", de dag, de tijd en de prioriteit, en per herkenning het stuk tekst waar hij vandaan kwam.
 * Zo kan het scherm er chips van maken en elk stuk weer tekst laten worden (`weg`), alleen voor deze regel.
 *
 * Elke ingang gebruikt dit: Mijn werk, Notities, subtaken, Snel vastleggen, Ctrl+K, "+ item toevoegen" en de API.
 * `parseQuickAdd`, `parseQuickRepeat` en `parseQuickLabels` onderaan zijn de oude ingangen op dezelfde regels.
 *
 * Uitbreiden (vlaggenschip 3): een nieuw soort chip is een `Zoeker` in `opties.zoekers`, zoals `zoekPersonen`. Zijn
 * vondsten komen als `Stuk` in `stukken`; de rest (chips, Backspace, weer tekst) werkt dan vanzelf.
 *
 * Pure functies zonder React. Geen lookbehind in de regels: oudere iPhones kennen dat niet.
 */

export type Soort = "dag" | "tijd" | "herhaling" | "prioriteit" | "label" | "persoon" | "bord";

/** Eén herkenning: waar hij staat in de tekst (begin tot eind), en wat hij betekent. */
export interface Stuk {
  soort: Soort;
  begin: number;
  eind: number;
  tekst: string;
  /** soort "dag" (en "herhaling": de eerste keer): "JJJJ-MM-DD". */
  dag?: string;
  /** soort "tijd": "UU:MM". */
  tijd?: string;
  prioriteit?: Exclude<Priority, 0>;
  regel?: Repeat;
  /** soort "label": de naam. */
  label?: string;
  /** soort "persoon" of "bord". */
  id?: string;
  naam?: string;
}

/** Een stuk dat de gebruiker weer tekst maakte (klik op de chip, of Backspace erna). */
export type Weg = { tekst: string };

/** Waar je typt: de standaard voor wat je niet zegt (kernles: de plek bepaalt de standaard). */
export interface Plek {
  /** Vandaag, "JJJJ-MM-DD". */
  vandaag: string;
  /** Hoe laat het is ("UU:MM"): een tijd zonder dag die al voorbij is, wordt dan morgen. */
  nu?: string;
  /** De dag van deze plek, zoals het vak Morgen in Mijn werk. */
  dag?: string | null;
  /** Zonder dag op Mijn dag (besluit 42). */
  mijnDag?: boolean;
}

export interface Persoon {
  id: string;
  name: string;
}

/** Zoekt zelf stukken in de tekst. `vrij` zegt of een stuk nog niet van een andere herkenning is (of weer tekst is). */
export type Zoeker = (tekst: string, vrij: (begin: number, eind: number) => boolean) => Stuk[];

export interface Opties {
  /** Datums lezen (standaard aan). */
  datum?: boolean;
  /** Tijden lezen: ja (standaard, als datums aan staan), nee, of alleen als er ook een dag staat. */
  tijd?: boolean | "metDag";
  /** Herhaling lezen (standaard aan, als datums aan staan). */
  herhaling?: boolean;
  prioriteit?: boolean;
  /** #woord is een label (alleen in Notities). */
  labels?: boolean;
  /** Extra soorten, zoals personen op een bord. */
  zoekers?: Zoeker[];
  /** Stukken die weer tekst zijn. */
  weg?: Weg[];
  /** Een regel met alleen een bord of persoon houdt zijn chips, ook zonder titel (Eén regel); het veld bewaart dan nog niet. */
  zonderTitel?: boolean;
}

/** Wat een regel wordt. */
export interface Regel {
  titel: string;
  /** De dag: uit de tekst, anders die van de plek. */
  dag: string | null;
  tijd: string | null;
  /** Zoals hij bewaard wordt: "JJJJ-MM-DD" of "JJJJ-MM-DDTUU:MM", of null. */
  deadline: string | null;
  prioriteit?: Exclude<Priority, 0>;
  herhaling: Repeat | null;
  labels: string[];
  personen: string[];
  /** Geen dag, en de plek zet hem dan op Mijn dag. */
  mijnDag: boolean;
  /** Alles wat herkend is, op volgorde in de tekst. */
  stukken: Stuk[];
}

// ---------------------------------------------------------------------------------------------
// Rekenen met dagen
// ---------------------------------------------------------------------------------------------

const DAGEN = "zondag|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag";
const DAGEN_KORT = "zo|ma|di|wo|do|vr|za";
const WEEKDAG: Record<string, number> = {
  zo: 0, zondag: 0, ma: 1, maandag: 1, di: 2, dinsdag: 2, wo: 3, woensdag: 3, do: 4, donderdag: 4, vr: 5, vrijdag: 5, za: 6, zaterdag: 6,
};
const MAAND: Record<string, number> = {
  jan: 1, januari: 1, feb: 2, februari: 2, mrt: 3, maart: 3, apr: 4, april: 4, mei: 5, jun: 6, juni: 6, jul: 7, juli: 7,
  aug: 8, augustus: 8, sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const TELWOORD: Record<string, number> = { een: 1, "één": 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, elf: 11, twaalf: 12 };
const GETAL = `\\d{1,2}|${Object.keys(TELWOORD).join("|")}`;
const getal = (x: string) => TELWOORD[x.toLowerCase()] ?? Number(x);

const pad = (n: number) => String(n).padStart(2, "0");
const weekdagVan = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const maandagVan = (day: string) => addDays(day, -((weekdagVan(day) + 6) % 7));
const laatsteVanMaand = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Dag en maand als datum: dit jaar, of volgend jaar als hij al geweest is. Bestaat de dag niet (31-2), dan null. */
function dagEnMaand(vandaag: string, d: number, mo: number, year?: number): string | null {
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
  let y = year ?? Number(vandaag.slice(0, 4));
  let day = `${y}-${pad(mo)}-${pad(d)}`;
  if (!year && day < vandaag) day = `${++y}-${pad(mo)}-${pad(d)}`;
  return d <= laatsteVanMaand(y, mo) ? day : null;
}

/** Met een jaar erbij kan de dag al geweest zijn ("factuur 3 maart 2025"): dat is een naam, geen deadline. */
function metJaar(vandaag: string, d: number, mo: number, jaar?: string): string | null {
  const x = dagEnMaand(vandaag, d, mo, jaar ? Number(jaar) : undefined);
  return x && x >= vandaag ? x : null;
}

function plusMaanden(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const total = y * 12 + m - 1 + n;
  const ny = Math.floor(total / 12), nm = (total % 12) + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(d, laatsteVanMaand(ny, nm)))}`;
}

/** De vrijdag van deze week; in het weekend die van volgende week. */
const eindVanDeWeek = (vandaag: string) => addDays(vandaag, (5 - weekdagVan(vandaag) + 7) % 7);
const volgendeMaandag = (vandaag: string) => addDays(maandagVan(vandaag), 7);

// ---------------------------------------------------------------------------------------------
// De regels
// ---------------------------------------------------------------------------------------------

/** Wat er om een vondst heen staat, om valkuilen te herkennen. */
interface Om {
  vandaag: string;
  /** De tekst ervoor en erna, in kleine letters en zonder spaties aan de rand. */
  voor: string;
  na: string;
  /** Alleen bij een tijd: staat er direct voor of na een herkende dag of herhaling? */
  naastDag: boolean;
  /** De dag staat er direct voor: "morgen 9.30". */
  naDag: boolean;
}
/** Groep 1 is altijd het begin van de regel of een spatie. */
type Regels<T> = [RegExp, (m: RegExpMatchArray, om: Om) => T | null][];

/** Een komma, punt of uitroepteken achter een datum hoort erbij ("morgen, dan bellen"); een vraagteken blijft een vraag. */
const EIND = "[,;.!]?(?=\\s|$)";
const re = (bron: string) => new RegExp(`(^|\\s)${bron}${EIND}`, "gi");
/** "op vrijdag", "voor vrijdag", "uiterlijk vrijdag": het voorzetsel hoort bij de datum en blijft niet in de titel hangen. */
const VOOR = "(?:(?:uiterlijk\\s+op|uiterlijk|op|voor|vóór|tegen|vanaf|rond)\\s+)?";

/** "maandag t/m woensdag" of "tot vrijdag" is een periode, geen dag: die blijft tekst. */
const isPeriode = (om: Om) => /^(t\/m|tm|tot|en met|[-–])(\s|$)/.test(om.na) || /(^|\s)(t\/m|tm|tot|en met)$/.test(om.voor);
/** "Notulen van vrijdag" gaat over een dag die er al was, of zegt van wie iets is. */
const isVan = (om: Om) => /(^|\s)(van|naar|vorige|afgelopen|elke|iedere|eerste|tweede|derde|vierde|laatste|goede|witte)$/.test(om.voor);
/** "maandag, dinsdag en woensdag" en "vrijdag of maandag": meer dagen, dus geen enkele is de deadline. */
const LOSSE_DAG = `(?:vandaag|morgen|overmorgen|${DAGEN}|${DAGEN_KORT})`;
const NOG_EEN_DAG = new RegExp(`^(?:(?:en|of|\\/|,)\\s*)?${LOSSE_DAG}(?:[\\s,.]|$)`);
const AL_EEN_DAG = new RegExp(`(?:^|\\s)${LOSSE_DAG}(?:\\s*,|\\s+(?:en|of))$`);
const isRij = (m: RegExpMatchArray, om: Om) => (/^(en|of)\s/.test(om.na) || /,$/.test(m[0]) ? NOG_EEN_DAG.test(om.na) : false) || AL_EEN_DAG.test(om.voor);
const dag = (fn: (m: RegExpMatchArray, om: Om) => string | null) => (m: RegExpMatchArray, om: Om) => (isPeriode(om) || isVan(om) || isRij(m, om) ? null : fn(m, om));

/** "1-1 met Sven", "3-2 gewonnen", "2-3 opties", "24/7", "3/4 van de dozen": cijfers die op een datum lijken. */
function lijktDatum(d: number, mo: number, streep: boolean, om: Om): boolean {
  // "24-12 10:00" is een dag met een tijd; een ander getal erachter hoort bij iets anders.
  if (/^\d/.test(om.na) && !/^\d{1,2}([:.]\d{2}|\s?(u|uur))(\s|$)/.test(om.na)) return false;
  if (streep) {
    if (/^(gewonnen|verloren|gelijk|gelijkspel|winst|verlies|voor|achter|voorsprong|achterstand)(\s|$)/.test(om.na)) return false;
    if (/(^|\s)(stand|score|uitslag)( is| van)?$/.test(om.voor)) return false;
    if (d === 1 && mo === 1 && /^(met|gesprek|gesprekken|overleg|meeting|call|sessie)(\s|$)/.test(om.na)) return false;
    // "2-3 opties": twee of drie. Aan het eind van de regel is het wel een datum.
    if (mo === d + 1 && mo <= 9 && /^\p{L}/u.test(om.na)) return false;
    return true;
  }
  if (d === 24 && mo === 7) return false;
  return !(d < mo && mo <= 4 && /^\p{L}/u.test(om.na));
}

const DAG_REGELS: Regels<string> = [
  [re(`(?:aan\\s+het\\s+)?einde?\\s+(?:van\\s+)?(?:(?:de|deze|vd)\\s+)?week`), (_m, om) => eindVanDeWeek(om.vandaag)],
  [re(`(?:aan\\s+het\\s+)?einde?\\s+(?:van\\s+)?volgende\\s+week`), (_m, om) => addDays(volgendeMaandag(om.vandaag), 4)],
  [re(`(?:aan\\s+het\\s+)?einde?\\s+(?:van\\s+)?(?:(?:de|deze|vd)\\s+)?maand`), (_m, om) => {
    const [y, m] = om.vandaag.split("-").map(Number) as [number, number];
    return `${y}-${pad(m)}-${pad(laatsteVanMaand(y, m))}`;
  }],
  [re(`over\\s+(${GETAL})\\s+(dag|dagen|week|weken|maand|maanden)`), (m, om) => {
    // "Blog over een week vakantie": met een woord erachter is "een" meestal geen termijn.
    if (/^(een|één)$/i.test(m[2]!) && /^\p{L}/u.test(om.na)) return null;
    const n = getal(m[2]!);
    const soort = m[3]!.toLowerCase();
    if (!n) return null;
    return soort.startsWith("d") ? addDays(om.vandaag, n) : soort.startsWith("w") ? addDays(om.vandaag, 7 * n) : plusMaanden(om.vandaag, n);
  }],
  [re(`${VOOR}volgende\\s+week\\s+(${DAGEN})`), dag((m, om) => addDays(volgendeMaandag(om.vandaag), (WEEKDAG[m[2]!.toLowerCase()]! + 6) % 7))],
  [re(`${VOOR}(${DAGEN})\\s+volgende\\s+week`), dag((m, om) => addDays(volgendeMaandag(om.vandaag), (WEEKDAG[m[2]!.toLowerCase()]! + 6) % 7))],
  // "vanmiddag" en "morgenochtend": het dagdeel zegt de dag, een tijd erachter het uur.
  [re(`van(?:ochtend|morgen|middag|avond)`), dag((_m, om) => om.vandaag)],
  [re(`${VOOR}overmorgen(?:ochtend|middag|avond)`), dag((_m, om) => addDays(om.vandaag, 2))],
  [re(`${VOOR}morgen(?:ochtend|middag|avond|vroeg)`), dag((_m, om) => addDays(om.vandaag, 1))],
  [re(`${VOOR}vandaag`), dag((_m, om) => (/^de dag(\s|$)/.test(om.na) ? null : om.vandaag))],
  [re(`${VOOR}overmorgen`), dag((_m, om) => addDays(om.vandaag, 2))],
  [re(`${VOOR}morgen`), dag((_m, om) => (/(^|\s)goede$/.test(om.voor) ? null : addDays(om.vandaag, 1)))],
  [re(`(?:begin\\s+(?:van\\s+)?)?${VOOR}volgende\\s+week`), dag((_m, om) => volgendeMaandag(om.vandaag))],
  // Een weekdag voluit; kort ("vr") alleen na "op", want "do", "ma" en "za" zijn ook gewone woorden ("to do", "bel ma").
  [re(`(?:${VOOR}(?:(?:aanstaande|aankomende|komende|deze)\\s+)?(${DAGEN})(?:ochtend|morgen|middag|avond)?(?:\\s+(?:aanstaande|a\\.s\\.))?|op\\s+(${DAGEN_KORT}))`), dag((m, om) => {
    const woord = (m[2] ?? m[3])!.toLowerCase();
    if (woord === "zo" && /^(een|snel|veel|goed|min|kort|lang|hoog|laag)(\s|$)/.test(om.na)) return null;
    return addDays(om.vandaag, ((WEEKDAG[woord]! - weekdagVan(om.vandaag) + 7) % 7) || 7);
  })],
  [re(`${VOOR}(\\d{1,2})\\s+(${Object.keys(MAAND).sort((a, b) => b.length - a.length).join("|")})\\.?(?:\\s+(20\\d{2}))?`), dag((m, om) =>
    metJaar(om.vandaag, Number(m[2]), MAAND[m[3]!.toLowerCase()]!, m[4]))],
  [re(`${VOOR}(\\d{1,2})([-/])(\\d{1,2})(?:\\3(20\\d{2}))?`), dag((m, om) => {
    const d = Number(m[2]), mo = Number(m[4]);
    if (m[5]) return metJaar(om.vandaag, d, mo, m[5]);
    return lijktDatum(d, mo, m[3] === "-", om) ? dagEnMaand(om.vandaag, d, mo) : null;
  })],
];

type Herhaald = { regel: Repeat; dag: string };
const eersteDag = (vandaag: string, d: number) => addDays(vandaag, (d - weekdagVan(vandaag) + 7) % 7);
const HERHAAL_REGELS: Regels<Herhaald> = [
  [re("(?:elke dag|dagelijks)"), (_m, om) => ({ regel: { freq: "daily", interval: 1 }, dag: om.vandaag })],
  [re("elke werkdag"), (_m, om) => {
    const wd = weekdagVan(om.vandaag);
    return { regel: { freq: "weekly", interval: 1, days: [1, 2, 3, 4, 5] }, dag: wd >= 1 && wd <= 5 ? om.vandaag : volgendeMaandag(om.vandaag) };
  }],
  [re(`elke (?:week|(\\d{1,2}) weken) op (${DAGEN}|${DAGEN_KORT})`), (m, om) => {
    const d = WEEKDAG[m[3]!.toLowerCase()]!;
    return { regel: { freq: "weekly", interval: Math.max(1, Number(m[2] ?? 1)), days: [d] }, dag: eersteDag(om.vandaag, d) };
  }],
  [re("elke (\\d{1,2}) (dagen|weken|maanden)"), (m, om) => {
    const eenheid = m[3]!.toLowerCase();
    const freq: RepeatFreq = eenheid === "dagen" ? "daily" : eenheid === "weken" ? "weekly" : "monthly";
    return { regel: { freq, interval: Math.max(1, Number(m[2])) }, dag: om.vandaag };
  }],
  [re(`elke (${DAGEN}|${DAGEN_KORT})`), (m, om) => {
    const d = WEEKDAG[m[2]!.toLowerCase()]!;
    return { regel: { freq: "weekly", interval: 1, days: [d] }, dag: eersteDag(om.vandaag, d) };
  }],
  [re("(?:elke week|wekelijks)"), (_m, om) => ({ regel: { freq: "weekly", interval: 1 }, dag: om.vandaag })],
  [re("elke maand op de (\\d{1,2})(?:e|ste|de)?"), (m, om) => {
    const d = Number(m[2]);
    if (d < 1 || d > 28) return null;
    const deze = `${om.vandaag.slice(0, 8)}${pad(d)}`;
    return { regel: { freq: "monthly", interval: 1 }, dag: deze >= om.vandaag ? deze : plusMaanden(deze, 1) };
  }],
  [re("(?:elke maand|maandelijks)"), (_m, om) => ({ regel: { freq: "monthly", interval: 1 }, dag: om.vandaag })],
  [re("(?:elk jaar|jaarlijks)"), (_m, om) => ({ regel: { freq: "yearly", interval: 1 }, dag: om.vandaag })],
];

const TIJD_VOOR = "(?:(om|rond|vanaf|tegen|voor|vóór)\\s+)?";
const DAGDEEL = "(?:\\s+(?:'s |’s |s )?(ochtends|morgens|middags|avonds))?";
/** "om 3 uur" is op het werk 's middags; "om 8 uur 's avonds" is 20:00. Een tijd met minuten ("03:00") telt precies. */
function klok(uur: number, minuut: number, deel?: string, los = false): string | null {
  if (uur > 23 || minuut > 59) return null;
  const d = deel?.toLowerCase();
  if ((d === "middags" || d === "avonds") && uur < 12) uur += 12;
  else if (!d && los && uur >= 1 && uur <= 6) uur += 12;
  return `${pad(uur)}:${pad(minuut)}`;
}
/** "10:00 - 11:00" is een periode, "tot 17:00" een einde, "14:30 min" een lengte: die blijven tekst. */
const geenTijdstip = (om: Om) => isPeriode(om) || /\d\s*[-–]$/.test(om.voor) || /^(per|min|minuten|minuut|sec|seconden|lang|werk|werken|gewerkt)(\s|$)/.test(om.na);
const TIJD_REGELS: Regels<string> = [
  [re(`${TIJD_VOOR}(\\d{1,2}):(\\d{2})(?:\\s*(?:uur|u))?${DAGDEEL}`), (m, om) => {
    const zeker = Boolean(m[2]) || om.naastDag;
    // 9:16 is bijna altijd een beeldformaat; "1:30" een lengte.
    if (geenTijdstip(om) || (!zeker && ((m[3] === "9" && m[4] === "16") || Number(m[3]) < 7 && m[3]!.length === 1))) return null;
    return klok(Number(m[3]), Number(m[4]), m[5]);
  }],
  [re(`(?:(om|rond|vanaf)\\s+(\\d{1,2})\\.(\\d{2})(?:\\s*(?:uur|u))?|(\\d{1,2})\\.(\\d{2})\\s*(?:uur|u))${DAGDEEL}`), (m, om) =>
    geenTijdstip(om) ? null : klok(Number(m[3] ?? m[5]), Number(m[4] ?? m[6]), m[7])],
  // "morgen 9.30": achter een dag, en alleen op vijf minuten, want 12.95 is een prijs.
  [re(`(\\d{1,2})\\.(\\d[05])`), (m, om) => (geenTijdstip(om) || !om.naDag ? null : klok(Number(m[2]), Number(m[3])))],
  [re(`(?:om|rond|vanaf|tegen|voor|vóór)\\s+(\\d{1,2})\\s*(?:uur|u)${DAGDEEL}`), (m, om) => (geenTijdstip(om) ? null : klok(Number(m[2]), 0, m[3], true))],
  [re(`om\\s+half\\s+(${GETAL})${DAGDEEL}`), (m, om) => {
    const n = getal(m[2]!);
    return geenTijdstip(om) || n < 1 || n > 12 ? null : klok(n === 1 ? 12 : n - 1, 30, m[3], true);
  }],
  // "14u" en "14u30" los; "9u" en "16 uur" alleen naast een dag, want "3u vergaderen" en "16 uur werk" zijn een duur.
  [re("(\\d{1,2})u(\\d{2})?"), (m, om) => {
    const uur = Number(m[2]);
    if (geenTijdstip(om) || (!om.naastDag && uur < 13)) return null;
    return klok(uur, Number(m[3] ?? 0), undefined, true);
  }],
  [re(`(\\d{1,2})\\s+uur${DAGDEEL}`), (m, om) => (geenTijdstip(om) || !om.naastDag ? null : klok(Number(m[2]), 0, m[3], true))],
];

const PRIORITEIT_REGELS: Regels<Exclude<Priority, 0>> = [
  [re("(?:!(hoog|h|1|middel|m|2|laag|l|3)|!!!?)"), (m) => {
    const k = (m[2] ?? "hoog").toLowerCase();
    return k === "hoog" || k === "h" || k === "1" ? 3 : k === "middel" || k === "m" || k === "2" ? 2 : 1;
  }],
];

/** #woord met letters, cijfers, - of _; niet alleen cijfers ("#1 prio" is geen label). */
const LABEL = /(^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]{0,39})(?=\s|$)/gu;

// ---------------------------------------------------------------------------------------------
// Personen (op een bord)
// ---------------------------------------------------------------------------------------------

const vlak = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * `@naam` van iemand uit de lijst: de hele naam, voornaam en achternaam, of een voornaam (of het begin ervan, vanaf drie
 * letters) die maar bij één persoon past. Is het niet duidelijk wie je bedoelt, dan blijft het tekst.
 */
export function zoekPersonen(personen: Persoon[]): Zoeker {
  const lijst = personen.map((p) => ({ ...p, delen: vlak(p.name).split(/\s+/).filter(Boolean) })).filter((p) => p.delen.length);
  return (tekst, vrij) => {
    const uit: Stuk[] = [];
    for (const m of tekst.matchAll(/(^|\s)@(\S+)/gu)) {
      const begin = m.index! + m[1]!.length;
      // De woorden vanaf @, met waar elk woord eindigt.
      const woorden: { w: string; eind: number }[] = [];
      for (const w of tekst.slice(begin + 1).matchAll(/\S+/g)) {
        if (woorden.length >= 5) break;
        woorden.push({ w: vlak(w[0]), eind: begin + 1 + w.index! + w[0].length });
      }
      const eerste = woorden[0]!.w;
      const pastPrecies = (n: number, delen: string[]) => delen.length === n && delen.every((d, i) => woorden[i]?.w === d);
      const heel = lijst.filter((p) => p.delen.length > 1 && pastPrecies(p.delen.length, p.delen)).sort((a, b) => b.delen.length - a.delen.length)[0];
      const kort = lijst.filter((p) => p.delen.length > 2 && pastPrecies(2, [p.delen[0]!, p.delen.at(-1)!]));
      const voornaam = lijst.filter((p) => p.delen[0] === eerste);
      const deel = voornaam.length ? voornaam : eerste.length >= 3 ? lijst.filter((p) => p.delen[0]!.startsWith(eerste)) : [];
      const [wie, n] = heel ? [heel, heel.delen.length] : kort.length === 1 ? [kort[0]!, 2] : deel.length === 1 ? [deel[0]!, 1] : [null, 0];
      if (!wie) continue;
      const eind = woorden[n - 1]!.eind;
      if (!vrij(begin, eind)) continue;
      uit.push({ soort: "persoon", begin, eind, tekst: tekst.slice(begin, eind), id: wie.id, naam: wie.name });
    }
    return uit;
  };
}

// ---------------------------------------------------------------------------------------------
// Ontleden
// ---------------------------------------------------------------------------------------------

/** De plekken van wat weer tekst is: hetzelfde stuk twee keer weg is het eerste en het tweede dat zo heet. */
function geblokkeerd(tekst: string, weg: Weg[]): [number, number][] {
  const klein = tekst.toLowerCase();
  const vanaf = new Map<string, number>();
  const uit: [number, number][] = [];
  for (const w of weg) {
    const zoek = w.tekst.toLowerCase();
    if (!zoek) continue;
    for (let i = klein.indexOf(zoek, vanaf.get(zoek) ?? 0); i >= 0; i = klein.indexOf(zoek, i + 1)) {
      const eind = i + zoek.length;
      if ((i > 0 && !/\s/.test(klein[i - 1]!)) || (eind < klein.length && !/\s/.test(klein[eind]!))) continue;
      uit.push([i, eind]);
      vanaf.set(zoek, eind);
      break;
    }
  }
  return uit;
}

/** Alleen wat nog in de tekst staat. Haal je het woord weg en typ je het opnieuw, dan telt het weer mee. */
export function nogWeg(tekst: string, weg: Weg[]): Weg[] {
  if (!weg.length) return weg;
  const over = weg.filter((_, i) => geblokkeerd(tekst, weg.slice(0, i + 1)).length > geblokkeerd(tekst, weg.slice(0, i)).length);
  return over.length === weg.length ? weg : over;
}

const zonder = (tekst: string, stukken: Stuk[]) =>
  [...stukken].sort((a, b) => b.begin - a.begin).reduce((s, x) => s.slice(0, x.begin) + s.slice(x.eind), tekst).replace(/\s+/g, " ").trim();

export function parseLine(tekst: string, plek: Plek, opties: Opties = {}): Regel {
  const datum = opties.datum !== false;
  const bezet = geblokkeerd(tekst, opties.weg ?? []);
  const vrij = (begin: number, eind: number) => bezet.every(([b, e]) => eind <= b || begin >= e);
  let stukken: Stuk[] = [];
  const neem = (s: Stuk) => {
    stukken.push(s);
    bezet.push([s.begin, s.eind]);
  };
  const zoek = <T,>(regels: Regels<T>, maak: (x: T) => Omit<Stuk, "begin" | "eind" | "tekst">) => {
    for (const [regel, lees] of regels) {
      for (const m of tekst.matchAll(regel)) {
        const begin = m.index! + m[1]!.length;
        const eind = m.index! + m[0].length;
        if (!vrij(begin, eind)) continue;
        const wanneer = stukken.filter((s) => s.soort === "dag" || s.soort === "herhaling");
        const x = lees(m, {
          vandaag: plek.vandaag,
          voor: tekst.slice(0, begin).trim().toLowerCase(),
          na: tekst.slice(eind).trim().toLowerCase(),
          naDag: wanneer.some((s) => s.eind <= begin && !tekst.slice(s.eind, begin).trim()),
          naastDag: wanneer.some((s) => (s.eind <= begin ? !tekst.slice(s.eind, begin).trim() : !tekst.slice(eind, s.begin).trim())),
        });
        if (x === null) continue;
        neem({ ...maak(x), begin, eind, tekst: tekst.slice(begin, eind) });
        return true;
      }
    }
    return false;
  };

  if (opties.labels) {
    for (const m of tekst.matchAll(LABEL)) {
      const begin = m.index! + m[1]!.length, eind = m.index! + m[0].length;
      if (/^\d+$/.test(m[2]!) || !vrij(begin, eind)) continue;
      neem({ soort: "label", begin, eind, tekst: tekst.slice(begin, eind), label: m[2]! });
    }
  }
  for (const zoeker of opties.zoekers ?? []) for (const s of zoeker(tekst, vrij)) if (vrij(s.begin, s.eind)) neem(s);
  if (opties.prioriteit !== false) zoek(PRIORITEIT_REGELS, (prioriteit) => ({ soort: "prioriteit", prioriteit }));
  if (datum) {
    // Een herhaling heeft zelf een eerste dag; dan lezen we geen losse datum meer.
    const herhaalt = opties.herhaling !== false && zoek(HERHAAL_REGELS, (x) => ({ soort: "herhaling", regel: x.regel, dag: x.dag }));
    const heeftDag = herhaalt || zoek(DAG_REGELS, (d) => ({ soort: "dag", dag: d }));
    const tijd = opties.tijd ?? true;
    if (tijd === true || (tijd === "metDag" && heeftDag)) zoek(TIJD_REGELS, (x) => ({ soort: "tijd", tijd: x }));
  }

  // Zonder titel is er niets om te bewaren: dan blijft het tekst. Eerst de datum en tijd, dan de rest.
  let titel = zonder(tekst, stukken);
  for (const soorten of [["dag", "tijd", "herhaling"], ["prioriteit"], ["label", "persoon", "bord"]] as Soort[][]) {
    if (titel || (opties.zonderTitel && soorten[0] === "label")) break;
    stukken = stukken.filter((s) => !soorten.includes(s.soort));
    titel = zonder(tekst, stukken);
  }
  if (!stukken.length) titel = tekst.trim();
  stukken.sort((a, b) => a.begin - b.begin);

  const van = (soort: Soort) => stukken.find((s) => s.soort === soort);
  const herhaling = van("herhaling")?.regel ?? null;
  const tijd = van("tijd")?.tijd ?? null;
  let dag = van("dag")?.dag ?? van("herhaling")?.dag ?? plek.dag ?? null;
  // Alleen een tijd: vandaag, of morgen als die tijd al voorbij is.
  if (!dag && tijd) dag = plek.nu && tijd < plek.nu ? addDays(plek.vandaag, 1) : plek.vandaag;
  const labels: string[] = [];
  for (const s of stukken) if (s.label && !labels.some((l) => l.toLowerCase() === s.label!.toLowerCase())) labels.push(s.label);
  const prioriteit = van("prioriteit")?.prioriteit;
  return {
    titel,
    dag,
    tijd,
    deadline: dag ? (tijd ? `${dag}T${tijd}` : dag) : null,
    ...(prioriteit ? { prioriteit } : {}),
    herhaling,
    labels,
    personen: [...new Set(stukken.flatMap((s) => (s.soort === "persoon" && s.id ? [s.id] : [])))],
    mijnDag: !dag && Boolean(plek.mijnDag),
    stukken,
  };
}

/** Regels uit het klembord, voor "5 regels: 5 items maken?". Minder dan twee: gewoon plakken (null). */
export function plakRegels(tekst: string): { regels: string[]; kolommen: boolean } | null {
  const rijen = tekst.split(/\r\n?|\n/).filter((r) => r.trim());
  if (rijen.length < 2) return null;
  const kolommen = rijen.some((r) => /\S\t+\s*\S/.test(r));
  // Uit Teams of Word komen opsommingstekens mee; uit Excel kolommen, dan is de eerste kolom de naam.
  const regels = rijen.map((r) => (r.split("\t").find((c) => c.trim()) ?? "").trim().replace(/^(?:[-*•◦▪]|\d{1,2}[.)])\s+/, "").trim().slice(0, 300)).filter(Boolean);
  return regels.length < 2 ? null : { regels, kolommen };
}

// ---------------------------------------------------------------------------------------------
// De oude ingangen, op dezelfde regels
// ---------------------------------------------------------------------------------------------

/**
 * Snel invoeren zonder tijd en herhaling: "Bellen met Box morgen" geeft de titel "Bellen met Box" en de datum van morgen.
 * Voor nieuwe code: `parseLine`.
 */
export function parseQuickAdd(text: string, today: string, opts: { dates?: boolean } = {}): { title: string; day: string | null; priority?: Priority } {
  const r = parseLine(text, { vandaag: today }, { datum: opts.dates !== false, tijd: false, herhaling: false });
  return { title: r.titel, day: r.dag, ...(r.prioriteit ? { priority: r.prioriteit } : {}) };
}

/** Alleen de herhaling, met de eerste deadline; null als er geen in staat. */
export function parseQuickRepeat(text: string, today: string): { title: string; rule: Repeat; day: string } | null {
  const r = parseLine(text, { vandaag: today }, { tijd: false, prioriteit: false });
  return r.herhaling && r.dag ? { title: r.titel, rule: r.herhaling, day: r.dag } : null;
}

/**
 * Labels uit snel toevoegen: "Offerte nakijken #klant #urgent" geeft de titel "Offerte nakijken" en de labels "klant"
 * en "urgent". Zonder titel erbij blijft de tekst zoals hij is.
 */
export function parseQuickLabels(text: string): { title: string; labels: string[] } {
  const r = parseLine(text, { vandaag: "" }, { datum: false, prioriteit: false, labels: true });
  return { title: r.titel, labels: r.labels };
}
