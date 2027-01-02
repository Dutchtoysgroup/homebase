import type { Persoon } from "./invoer-model";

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
