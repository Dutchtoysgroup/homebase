import type { UndoTarget } from "@/lib/undo-stack";
import type { Persoon } from "@/lib/invoer-model";
import type { invoerKolommen } from "@/lib/bord-invoer";
import type { Property, Props } from "@/lib/db-model";

/**
 * Een nieuw item met de naam meteen in bewerkstand (besluit 28). De rij wordt pas getekend nadat hij is toegevoegd; hier
 * staat welke rij dan in bewerkstand opent (op `stableKey`, dus ook nog als het echte id er is) en bij welke stap in
 * Ongedaan maken de naam hoort: item en naam zijn samen één stap.
 */
const teBenoemen = new Map<string, () => UndoTarget | undefined>();
export const zetTeBenoemen = (key: string, stap: () => UndoTarget | undefined) => void teBenoemen.set(key, stap);
export const isTeBenoemen = (key: string) => teBenoemen.has(key);
/** De bewerkstand is klaar; geeft de stap waar de naam bij hoort. */
export function benoemd(key: string): UndoTarget | undefined {
  const stap = teBenoemen.get(key)?.();
  teBenoemen.delete(key);
  return stap;
}

/** Een item dat je net toevoegde: het blijft staan tot je ergens anders klikt, ook buiten je filter (besluit 29). */
export interface VastItem {
  key: string;
  /** Wanneer; een klik die het item zelf toevoegde (het veld verlaten) haalt hem niet meteen weg. */
  sinds: number;
  /** Bovenaan zijn groep ("+ Nieuw item"), ook als de weergave sorteert. */
  boven: boolean;
  /** De toevoeging waar hij bij hoort: samen één melding en één stap. */
  toevoeging: { stap: string | null; aantal: number; gemeld: boolean };
}

/** Wat een groep nodig heeft om een item toe te voegen; `BoardView` vult de standaard uit je filter aan. */
export interface Toevoegen {
  /** Eén of meer items onderaan deze groep, als één stap. */
  voeg: (groep: { prop: Property; id: string }, items: { titel: string; props?: Props }[]) => void;
  /** De waarden die elk nieuw item in deze groep krijgt: de groep zelf, en zijn plek op het bord bij groeperen op iets anders. */
  standaard: (groep: { prop: Property; id: string }) => Props;
  kolommen: ReturnType<typeof invoerKolommen>;
  /** Hetzelfde voor de subitems. */
  subKolommen: ReturnType<typeof invoerKolommen>;
  /** Wie bij dit bord kan, voor @naam; null zolang niemand een @ typte. */
  personen: Persoon[] | null;
  haalPersonen: () => Promise<Persoon[]>;
}
