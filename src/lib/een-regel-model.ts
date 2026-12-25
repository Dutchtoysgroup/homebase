import { bordOpties } from "./bord-invoer";
import { parseLine, zoekPersonen, type Opties, type Persoon, type Plek, type Regel, type Stuk, type Weg, type Zoeker } from "./invoer-model";
import { chipTekst, dagTekst } from "./invoer-tekst";
import { t } from "./teksten";

/**
 * Eén regel, juiste plek (vlaggenschip 3, docs/ux-visie.md 4.3; Labs-flag een-regel). "Banner checken #Campagneplanning
 * @Nikita vrijdag" wordt een item op dat bord. Zonder `#` en `@` verandert er niets: dan blijft het een to-do voor jou.
 *
 * Alles hier is puur: het scherm en de tests gebruiken hetzelfde. Wat er wél en niet mag, controleert de server opnieuw.
 */

/** Een bord waar jij items op mag zetten. */
export interface RegelBord {
  id: string;
  title: string;
  spaceName: string;
  /** De groep waar een nieuw item in komt. */
  groep: string | null;
  /** Het id van die groep, als je er zelf een koos. Zonder: de eerste die je mag aanpassen. */
  groepId?: string | null;
  /** De groepen waar jij items in mag zetten, in de volgorde van het bord. */
  groepen?: { id: string; name: string }[];
  /** Jij mag dit bord met een collega delen. */
  delen?: boolean;
  /** Er is een datumkolom die jij mag invullen. Anders blijft "morgen" tekst. */
  dag: boolean;
  /** Er is een persoonskolom die jij mag invullen. */
  persoon: boolean;
  favorite: boolean;
  updatedAt: string;
}

export interface RegelBron {
  ik: string;
  borden: RegelBord[];
  personen: (Persoon & { awayUntil?: string | null })[];
}

const vlak = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const woordenVan = (x: string) => vlak(x).split(/\s+/).map((w) => w.replace(/[,.;:!?]+$/, "")).filter(Boolean);
const aaneen = (x: string) => vlak(x).replace(/[\s\-–_]+/g, "");

/**
 * `#bord`: de hele naam, de naam aan elkaar, of het eerste woord als dat maar bij één bord past. Een begin van een woord
 * telt niet: een bord is gedeeld werk, dus daar landt niets op een vermoeden. Heten twee borden hetzelfde, dan telt
 * `voorkeur` (het bord dat je uit de lijst koos). Alleen het eerste bord telt; onbekend blijft tekst.
 */
export function zoekBorden(borden: { id: string; title: string }[], voorkeur?: string | null): Zoeker {
  const lijst = borden.map((b) => ({ ...b, delen: woordenVan(b.title), vast: aaneen(b.title) })).filter((b) => b.delen.length);
  const een = <T extends { id: string }>(xs: T[]) => (xs.length === 1 ? xs[0]! : (xs.find((b) => b.id === voorkeur) ?? null));
  return (tekst, vrij) => {
    for (const m of tekst.matchAll(/(^|\s)#(?=\S)/g)) {
      const begin = m.index! + m[1]!.length;
      const woorden: { w: string; eind: number }[] = [];
      for (const w of tekst.slice(begin + 1).matchAll(/\S+/g)) {
        if (woorden.length >= 10) break;
        const kaal = w[0].replace(/[,.;:!?]+$/, "") || w[0];
        // Een komma achter de naam hoort bij de chip, anders blijft hij los in de titel staan.
        const komma = /^[,;]$/.test(w[0].slice(kaal.length)) ? 1 : 0;
        woorden.push({ w: vlak(kaal), eind: begin + 1 + w.index! + kaal.length + komma });
      }
      const heel = lijst.filter((b) => b.delen.every((d, i) => woorden[i]?.w === d));
      const langst = Math.max(0, ...heel.map((b) => b.delen.length));
      let bord = een(heel.filter((b) => b.delen.length === langst));
      let n = langst;
      if (!heel.length) {
        n = 1;
        bord = een(lijst.filter((b) => b.vast === aaneen(woorden[0]!.w))) ?? een(lijst.filter((b) => b.delen[0] === woorden[0]!.w));
      }
      if (!bord) continue;
      const eind = woorden[n - 1]!.eind;
      if (!vrij(begin, eind)) continue;
      return [{ soort: "bord", begin, eind, tekst: tekst.slice(begin, eind), id: bord.id, naam: bord.title }];
    }
    return [];
  };
}

/** Wat de regel leest hangt af van het bord dat erin staat: op een bord alleen wat daar een kolom voor heeft. */
export function eenRegelOpties(bron: RegelBron | null, voorkeur?: string | null, zonder: Opties = {}, plek?: RegelBord | null): (tekst: string, weg: Weg[]) => Opties {
  if (!bron) return () => zonder;
  const zoekers = [zoekBorden(bron.borden, voorkeur), zoekPersonen(bron.personen)];
  return (tekst, weg) => {
    if (!plek && !/(^|\s)[#@]\S/.test(tekst)) return zonder;
    const bord = bordVan(parseLine(tekst, { vandaag: "2000-01-01" }, { datum: false, prioriteit: false, zoekers, weg, zonderTitel: true }), bron) ?? plek;
    return { ...zonder, ...(bord ? bordOpties({ dag: bord.dag ? KOLOM : undefined }, []) : {}), zoekers, zonderTitel: true };
  };
}
// Alleen "is er zo'n kolom" telt hier.
const KOLOM = { id: "dag", name: "", type: "date" } as NonNullable<Parameters<typeof bordOpties>[0]["dag"]>;

/** Wat een regel op dit ene bord leest: een dag als er een datumkolom is, en @naam van wie erbij kan. */
export const bordLeest = (bord: Pick<RegelBord, "dag" | "persoon">, personen: Persoon[]): Opties =>
  bordOpties({ dag: bord.dag ? KOLOM : undefined, persoon: bord.persoon ? KOLOM : undefined }, personen);

export const bordVan = (regel: Regel, bron: RegelBron | null): RegelBord | null => {
  const id = regel.stukken.find((s) => s.soort === "bord")?.id;
  return (id && bron?.borden.find((b) => b.id === id)) || null;
};

/** Hetzelfde bord met de groep die je koos; past die er niet (meer) bij, dan de eigen eerste groep. */
export function metGroep(bord: RegelBord, groepId?: string | null): RegelBord {
  const g = groepId ? bord.groepen?.find((x) => x.id === groepId) : undefined;
  return g ? { ...bord, groep: g.name, groepId: g.id } : bord;
}

/** Is dit een regel voor een bord, of voor iemand anders? Zonder een van beide blijft het gewoon een to-do. */
export const isEenRegel = (regel: Regel) => regel.stukken.some((s) => s.soort === "bord" || s.soort === "persoon");

/** Wie bij het bord kan (bekend zodra er een persoon en een bord in staan). */
export type Toegang = ReadonlyMap<string, ReadonlySet<string>>;

export interface Bestemming {
  /** Eén gewone zin: waar het komt, wanneer en voor wie. */
  zin: string;
  /** Wat er nog ontbreekt of niet kan; dan bewaart Enter niet. */
  mist: null | "titel" | "bord" | "kolom" | "toegang";
  /** Bij "toegang": wie er niet bij kan. */
  geenToegang: string[];
}

/** De zin vóór Enter (nooit een verrassing achteraf), of wat er nog mist. */
/** `gekozen`: het bord met de groep die je koos, of het bord waar je op staat. Zonder: wat er met `#` in de regel staat. */
export function bestemming(regel: Regel, bron: RegelBron, vandaag: string, toegang?: Toegang, gekozen?: RegelBord | null): Bestemming {
  const bord = gekozen ?? bordVan(regel, bron);
  const wie = regel.personen.map((id) => ({ id, naam: bron.personen.find((p) => p.id === id)?.name ?? "" }));
  const ander = wie.filter((p) => p.id !== bron.ik);
  const mis = (mist: Bestemming["mist"], zin: string, geenToegang: string[] = []): Bestemming => ({ zin, mist, geenToegang });
  if (!bord) {
    // Een to-do is alleen voor jezelf (nooit stilletjes bij een ander).
    if (ander.length) return mis("bord", t("eenRegel.welkBord", { naam: namen(ander.map((p) => p.naam)) }));
    if (!regel.titel) return mis("titel", t("eenRegel.nogTitel"));
    return { zin: [t("eenRegel.todo"), regel.deadline ? dagTekst(regel.deadline, vandaag) : regel.mijnDag ? t("eenRegel.mijnDag") : ""].filter(Boolean).join(" · "), mist: null, geenToegang: [] };
  }
  if (wie.length && !bord.persoon) return mis("kolom", t("eenRegel.geenKolom", { bord: bord.title }));
  const kan = toegang?.get(bord.id);
  const buiten = kan ? ander.filter((p) => !kan.has(p.id)) : [];
  if (buiten.length) return mis("toegang", t("eenRegel.geenToegang", { naam: namen(buiten.map((p) => p.naam)), bord: bord.title }), buiten.map((p) => p.id));
  const zin = [
    t("eenRegel.item", { bord: bord.title }) + (bord.groep ? ` › ${bord.groep}` : ""),
    regel.deadline ? dagTekst(regel.deadline, vandaag) : "",
    wie.length ? wie.map((p) => (p.id === bron.ik ? t("eenRegel.jij") : t("eenRegel.krijgtMelding", { naam: p.naam }))).join(", ") : t("eenRegel.niemand"),
  ].filter(Boolean).join(" · ");
  return regel.titel ? { zin, mist: null, geenToegang: [] } : mis("titel", `${zin}. ${t("eenRegel.nogTitel")}`);
}

const namen = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} en ${xs.at(-1)}`);

// ---------------------------------------------------------------------------------------------
// De keuzelijst bij # en @
// ---------------------------------------------------------------------------------------------

export interface Token {
  soort: "bord" | "persoon";
  begin: number;
  eind: number;
  zoek: string;
}

/**
 * Het `#…` of `@…` waar de cursor in staat, of null. Een spatie direct na het teken: dan is het gewoon een teken
 * ("maat # 38"). Is het stuk al een chip en staat de cursor erachter, of maakte je er weer tekst van, dan ook niet.
 */
export function tokenBij(tekst: string, cursor: number, stukken: Stuk[], weg: Weg[]): Token | null {
  const voor = tekst.slice(0, cursor);
  const i = Math.max(voor.lastIndexOf("#"), voor.lastIndexOf("@"));
  if (i < 0 || (i > 0 && !/\s/.test(voor[i - 1]!))) return null;
  const zoek = voor.slice(i + 1);
  if (/^\s/.test(zoek) || zoek.includes("\n") || zoek.length > 60) return null;
  if (stukken.some((s) => s.begin === i && cursor > s.eind)) return null;
  const rest = vlak(tekst.slice(i));
  if (weg.some((w) => /^[#@]/.test(w.tekst) && rest.startsWith(vlak(w.tekst)))) return null;
  return { soort: voor[i] === "#" ? "bord" : "persoon", begin: i, eind: cursor, zoek: zoek.trimEnd() };
}

export interface Keuze {
  soort: "bord" | "persoon";
  id: string;
  naam: string;
  hint?: string;
}

/** Past de zoektekst: aan het begin (0), aan het begin van een woord (1), of ergens erin (2). Anders -1. */
function past(naam: string, zoek: string): number {
  const n = vlak(naam), z = vlak(zoek);
  if (!z || n.startsWith(z)) return 0;
  if (n.split(/[\s\-–/(]+/).some((w) => w.startsWith(z))) return 1;
  return z.length > 1 && n.includes(z) ? 2 : -1;
}

/**
 * De keuzes bij een token. Borden: eerst wat het best past, dan wat je kort geleden opende, je favorieten en het laatst
 * bijgewerkte. `met`: borden waar de genoemde collega bij kan; `erbij`: collega's die bij het gekozen bord kunnen. De
 * rest staat onderaan en zegt waarom.
 */
export function keuzes(token: Token, bron: RegelBron, opties: { recent?: string[]; met?: { ids: ReadonlySet<string>; naam: string } | null; erbij?: ReadonlySet<string> | null; max?: number } = {}): Keuze[] {
  const { recent = [], met, erbij, max = 8 } = opties;
  const kan = (id: string) => !erbij || id === bron.ik || erbij.has(id);
  if (token.soort === "persoon")
    return bron.personen
      .map((p) => ({ p, r: past(p.name, token.zoek) }))
      .filter((x) => x.r >= 0)
      .sort((a, b) => Number(kan(b.p.id)) - Number(kan(a.p.id)) || a.r - b.r || Number(b.p.id === bron.ik) - Number(a.p.id === bron.ik) || a.p.name.localeCompare(b.p.name, "nl"))
      .slice(0, max)
      .map(({ p }) => ({ soort: "persoon", id: p.id, naam: p.name, hint: !kan(p.id) ? t("eenRegel.kanNietBijBord") : p.id === bron.ik ? t("eenRegel.ditBenJij") : p.awayUntil ? t("eenRegel.afwezig") : undefined }));
  const plek = (id: string) => (recent.includes(id) ? recent.indexOf(id) : recent.length);
  const buiten = (id: string) => (met && !met.ids.has(id) ? 1 : 0);
  return bron.borden
    .map((b) => ({ b, r: past(b.title, token.zoek) }))
    .filter((x) => x.r >= 0)
    .sort((x, y) => buiten(x.b.id) - buiten(y.b.id) || x.r - y.r || plek(x.b.id) - plek(y.b.id) || Number(y.b.favorite) - Number(x.b.favorite) || y.b.updatedAt.localeCompare(x.b.updatedAt))
    .slice(0, max)
    .map(({ b }) => ({ soort: "bord", id: b.id, naam: b.title, hint: buiten(b.id) ? t("eenRegel.kanErNietBij", { naam: met!.naam }) : b.spaceName }));
}

/** De keuze in de tekst zetten, met een spatie erachter om door te typen. */
export function metKeuze(tekst: string, token: Token, keuze: Keuze): { tekst: string; cursor: number } {
  const teken = keuze.soort === "bord" ? "#" : "@";
  const voor = tekst.slice(0, token.begin) + teken + keuze.naam.replace(/\s+/g, " ").trim() + " ";
  return { tekst: voor + tekst.slice(token.eind).replace(/^\s+/, ""), cursor: voor.length };
}

/** Een # of @ achteraan zetten (de knoppen "Op een bord" en "Voor een collega"): daarna opent de keuzelijst. */
export function metTeken(tekst: string, teken: "#" | "@"): { tekst: string; cursor: number } {
  const uit = tekst.trimEnd() + (tekst.trim() ? " " : "") + teken;
  return { tekst: uit, cursor: uit.length };
}

/** De tekst zonder de bord- en persoonchips, voor een ingang die de rest op de server leest (Snel vastleggen). */
export const zonderPlek = (tekst: string, stukken: Stuk[]) =>
  stukken.filter((s) => s.soort === "bord" || s.soort === "persoon").sort((a, b) => b.begin - a.begin).reduce((s, x) => s.slice(0, x.begin) + s.slice(x.eind), tekst).replace(/[^\S\n]+/g, " ").trim();

/** Voor schermlezers: wat er herkend is. */
export const chipsZin = (regel: Regel, vandaag: string) => regel.stukken.map((s) => chipTekst(s, vandaag)).join(", ");

export type { Plek };
