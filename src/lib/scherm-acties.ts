import { parseLine, type Persoon } from "./invoer-model";
import { dagTekst } from "./invoer-tekst";
import { bevatWoorden } from "./palette-local";
import { t } from "./teksten";

/**
 * Ctrl+K kent het bord (BO-10, docs/ux-visie.md 2.3 en 2.6): op een bord doe je vanuit het palet wat je anders met de
 * muis doet. Wat er kan, hangt af van waar je op staat: aangevinkte items, een open item, of de regel van de gekozen
 * cel. "status klaar", "deadline vrijdag", "toewijzen nik" en "naar groep deze week" kan in één regel; zonder argument
 * opent dezelfde keuze als lijst.
 *
 * Een scherm meldt zich aan met `useSchermActies`; het palet vraagt pas bij het openen wat er kan. Alles hier behalve
 * die aanmelding is puur en getest (tests/scherm-acties.test.ts).
 */

export interface Keus { id: string; naam: string; kleur?: string }

/** Waar een actie op werkt. Wat je niet mag, staat er niet bij. */
export interface SchermDoel {
  /** De naam van het item, of null bij meer items. */
  titel: string | null;
  n: number;
  status?: { keuzes: Keus[]; zet: (id: string | null) => void };
  /** `tekst`: hoe de keuze heet, voor de melding erna. */
  deadline?: { zet: (dag: string | null, tekst: string) => void };
  /** `haal`: wie er bij dit bord kan; pas opgehaald als je het nodig hebt. */
  personen?: { haal: () => Promise<Persoon[]>; zet: (ids: string[], tekst: string) => void };
  groepen?: { keuzes: Keus[]; zet: (id: string) => void };
  archiveer?: () => void;
}

export interface SchermActies {
  /** Het bord van dit scherm, met de groepen waar je items in mag zetten. */
  bord?: {
    id: string;
    naam: string;
    groepen: Keus[];
    /** Wie er op dit bord staat, om de items van een collega te tonen. */
    personen?: Persoon[];
    toonPersoon?: (id: string) => void;
  };
  doel: SchermDoel | null;
}

/** Vraagt een scherm wat er nu kan; `focus` is waar de cursor stond toen het palet openging. */
type Bron = (focus: HTMLElement | null) => SchermActies | null;
const bronnen: Bron[] = [];
export function meldSchermAan(bron: Bron): () => void {
  bronnen.push(bron);
  return () => void bronnen.splice(bronnen.indexOf(bron), 1);
}
/** Kent het bord het item, dan doet het bord het (alles staat meteen goed); anders het open itempaneel zelf. */
export function schermActies(focus: HTMLElement | null): SchermActies {
  const alle = bronnen.map((b) => b(focus)).filter((x): x is SchermActies => x !== null).reverse();
  const bord = alle.find((x) => x.bord);
  return { bord: bord?.bord, doel: bord?.doel ?? alle.find((x) => x.doel)?.doel ?? null };
}

export const ACTIE_SOORTEN = ["status", "deadline", "persoon", "groep", "archief"] as const;
export type ActieSoort = (typeof ACTIE_SOORTEN)[number];
/** Woorden waarmee je een actie begint. Het langste begin telt, zodat "naar groep" vóór "naar" gaat. */
const WOORDEN: Record<ActieSoort, string[]> = {
  status: ["status", "zet op", "markeer als"],
  deadline: ["deadline", "datum", "verzet naar", "verzetten naar", "verzetten", "due"],
  persoon: ["toewijzen aan", "toewijzen", "wijs toe aan", "wijs toe", "eigenaar", "assign"],
  groep: ["naar groep", "verplaats naar", "verplaatsen naar", "verplaatsen", "groep", "move to"],
  archief: ["archiveren", "archiveer", "archive"],
};
const LEEG = ["geen", "leeg", "weg", "niemand"];
const vlak = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function kanSoorten(doel: SchermDoel): ActieSoort[] {
  return [doel.status?.keuzes.length ? "status" : null, doel.deadline ? "deadline" : null, doel.personen ? "persoon" : null, (doel.groepen?.keuzes.length ?? 0) > 1 ? "groep" : null, doel.archiveer ? "archief" : null].filter((x): x is ActieSoort => x !== null);
}

/** "status klaar" → de actie status met "klaar" erachter. Alleen een heel eerste woord telt. */
export function leesActie(query: string, kan: readonly ActieSoort[]): { soort: ActieSoort; rest: string } | null {
  const q = vlak(query);
  let best: { soort: ActieSoort; rest: string; n: number } | null = null;
  for (const soort of kan) for (const w of WOORDEN[soort]) {
    if (q !== w && !q.startsWith(`${w} `)) continue;
    if (!best || w.length > best.n) best = { soort, rest: query.trim().slice(w.length).trim(), n: w.length };
  }
  return best && { soort: best.soort, rest: best.rest };
}

/** Eén uitvoerbare keuze: de actie met zijn argument. `chip` is het argument, zoals het als chip in de regel staat. */
export interface ActieKeuze { key: string; chip: string; kleur: string; label: string; doe: () => void }

const past = (keuzes: Keus[], zoek: string) => {
  const q = vlak(zoek);
  const rang = (k: Keus) => (vlak(k.naam) === q ? 0 : vlak(k.naam).startsWith(q) ? 1 : 2);
  return keuzes.filter((k) => bevatWoorden(k.naam, zoek)).sort((a, b) => rang(a) - rang(b));
};
const plusDagen = (dag: string, n: number) => new Date(Date.parse(`${dag}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** De keuzes bij een actie, gefilterd op wat je erachter typt. `personen` als ze er al zijn. */
export function actieKeuzes(doel: SchermDoel, soort: ActieSoort, zoek: string, vandaag: string, personen: Persoon[]): ActieKeuze[] {
  const leeg = LEEG.includes(vlak(zoek));
  const label = t(`palet.actie.${soort}`);
  if (soort === "status" && doel.status) {
    const uit = past(doel.status.keuzes, zoek).map((k) => ({ key: `st-${k.id}`, chip: k.naam, kleur: k.kleur ?? "gray", label, doe: () => doel.status!.zet(k.id) }));
    return uit.length || !leeg ? uit : [{ key: "st-geen", chip: t("palet.actie.geen"), kleur: "gray", label, doe: () => doel.status!.zet(null) }];
  }
  if (soort === "deadline" && doel.deadline) {
    if (leeg) return [{ key: "dl-geen", chip: t("palet.actie.geen"), kleur: "gray", label, doe: () => doel.deadline!.zet(null, "") }];
    const maandag = plusDagen(vandaag, 8 - (new Date(`${vandaag}T12:00:00Z`).getUTCDay() || 7));
    // De hele tekst moet een dag zijn: "deadline vrijdag doorgeven aan Kim" is een zin, geen opdracht.
    // Een regel met alleen een dag blijft bij het invoeren tekst, dus lezen we hem achter een woord.
    const regel = zoek.trim() ? parseLine(`x ${zoek.trim()}`, { vandaag }, { tijd: false, herhaling: false, prioriteit: false }) : null;
    const dag = regel?.titel === "x" ? regel.dag : null;
    return (zoek.trim() ? (dag ? [dag] : []) : [vandaag, plusDagen(vandaag, 1), maandag]).filter((d, i, a) => a.indexOf(d) === i)
      .map((d) => ({ key: `dl-${d}`, chip: dagTekst(d, vandaag), kleur: "blue", label, doe: () => doel.deadline!.zet(d, dagTekst(d, vandaag)) }));
  }
  if (soort === "persoon" && doel.personen) {
    if (leeg) return [{ key: "pe-geen", chip: t("palet.actie.niemand"), kleur: "gray", label, doe: () => doel.personen!.zet([], "") }];
    return past(personen.map((p) => ({ id: p.id, naam: p.name })), zoek).slice(0, 8).map((p) => ({ key: `pe-${p.id}`, chip: p.naam, kleur: "blue", label, doe: () => doel.personen!.zet([p.id], p.naam) }));
  }
  if (soort === "groep" && doel.groepen)
    return past(doel.groepen.keuzes, zoek).map((g) => ({ key: `gr-${g.id}`, chip: g.naam || t("item.naamloos"), kleur: g.kleur ?? "gray", label, doe: () => doel.groepen!.zet(g.id) }));
  if (soort === "archief" && doel.archiveer) return zoek.trim() ? [] : [{ key: "archief", chip: "", kleur: "gray", label, doe: doel.archiveer }];
  return [];
}

/** Hoe een actie heet zolang er nog geen argument is: "Status…", of "Status voor 12 items…". */
export function actieLabel(doel: SchermDoel, soort: ActieSoort): string {
  const naam = t(`palet.actie.${soort}`);
  const met = doel.n > 1 ? t("palet.actie.voorItems", { actie: naam, n: doel.n }) : naam;
  return soort === "archief" ? met : `${met}…`;
}

/** Welke acties bij een losse zoekvraag passen ("dead" → Deadline…). */
export const passendeSoorten = (doel: SchermDoel, query: string): ActieSoort[] => {
  const q = vlak(query);
  return kanSoorten(doel).filter((s) => !q || [t(`palet.actie.${s}`), ...WOORDEN[s]].some((w) => vlak(w).startsWith(q)));
};

/** "nieuw item in deze week" → de groepen die erbij passen; zonder groepsnaam alle groepen. */
export function nieuwInGroep(query: string, groepen: Keus[]): Keus[] {
  const m = /^nieuw(?:\s+item)?(?:\s+(?:in|op))?(?:\s+(.*))?$/i.exec(query.trim());
  if (!m || groepen.length < 2) return [];
  return past(groepen, m[1] ?? "").slice(0, 6);
}
