import type { Property, Row } from "./db-model";
import { stableKey } from "./optimistisch";

/**
 * De regels van het bordraster (BO-11): de items van een groep, de subitems van wat openstaat en de geplaatste items
 * van een ander bord, van boven naar beneden zoals ze op het scherm staan. Puur, zodat het zonder browser te testen is;
 * de toetsen en het klembord staan in src/components/board/grid.ts.
 *
 * Pijltjes lopen door alle regels. Selecteren, plakken, doortrekken en kopiëren blijven binnen één blok: de items, of
 * de subitems van één item. Plakken over items schrijft dus nooit in de subitems die er toevallig tussen openstaan.
 */
export interface Lijn {
  soort: "item" | "sub" | "geplaatst";
  /** Regels met hetzelfde blok horen bij elkaar en hebben dezelfde kolommen. */
  blok: string;
  row: Pick<Row, "id" | "title" | "props">;
  /** Bij een subitem: het item erboven. */
  ouder?: Row;
  /** Bij een item: de plek in de lijst van de groep. */
  item?: number;
  /** Kolom 1 en verder (kolom 0 is de naam). */
  kolommen: Property[];
}

export interface GeplaatsteRegel {
  row: Lijn["row"];
  kolommen: Property[];
}

export function rasterLijnen({ rows, columns, subColumns, prive = [], open, subitems, geplaatst }: {
  rows: Row[];
  columns: Property[];
  subColumns: Property[];
  /** Je eigen privékolommen, achter de gewone kolommen. */
  prive?: Property[];
  /** Welke items zijn uitgeklapt? */
  open: ReadonlySet<string>;
  subitems: ReadonlyMap<string, Row[]>;
  /** Geplaatste items: vóór welk item (of achteraan) ze staan. */
  geplaatst?: ReadonlyMap<number, GeplaatsteRegel[]>;
}): { lijnen: Lijn[]; vanItem: number[]; vanGeplaatst: Map<string, number> } {
  const lijnen: Lijn[] = [];
  const vanItem: number[] = [];
  const vanGeplaatst = new Map<string, number>();
  const itemKolommen = prive.length ? [...columns, ...prive] : columns;
  const subKolommen = prive.length ? [...subColumns, ...prive] : subColumns;
  const plaats = (i: number) => {
    for (const g of geplaatst?.get(i) ?? []) {
      vanGeplaatst.set(g.row.id, lijnen.length);
      lijnen.push({ soort: "geplaatst", blok: "geplaatst", row: g.row, kolommen: g.kolommen });
    }
  };
  rows.forEach((row, i) => {
    plaats(i);
    vanItem.push(lijnen.length);
    lijnen.push({ soort: "item", blok: "item", row, item: i, kolommen: itemKolommen });
    if (!open.has(row.id)) return;
    for (const sub of subitems.get(row.id) ?? []) lijnen.push({ soort: "sub", blok: `sub:${row.id}`, row: sub, ouder: row, kolommen: subKolommen });
  });
  plaats(rows.length);
  return { lijnen, vanItem, vanGeplaatst };
}

/** De volgende (stap 1) of vorige (stap -1) regel in hetzelfde blok; dezelfde regel als er geen is. */
export function buurInBlok(lijnen: readonly Lijn[], r: number, stap: 1 | -1): number {
  const blok = lijnen[r]?.blok;
  for (let i = r + stap; i >= 0 && i < lijnen.length; i += stap) if (lijnen[i]!.blok === blok) return i;
  return r;
}

/** De regels van `r1` tot en met `r2` die bij hetzelfde blok horen als `r1`. */
export function regelsInBlok(lijnen: readonly Lijn[], r1: number, r2: number): number[] {
  const blok = lijnen[r1]?.blok;
  const uit: number[] = [];
  for (let i = r1; i <= Math.min(r2, lijnen.length - 1); i++) if (lijnen[i]!.blok === blok) uit.push(i);
  return uit;
}

const sleutel = (l: Lijn) => `${l.blok}|${stableKey(l.row.id)}`;

/** Waar regel `r` van de oude lijst nu staat (na uitklappen, sorteren of toevoegen); weg: dezelfde plek, begrensd. */
export function verschoven(oud: readonly Lijn[], nieuw: readonly Lijn[], r: number): number {
  const was = oud[r];
  if (was) {
    const key = sleutel(was);
    if (nieuw[r] && sleutel(nieuw[r]!) === key) return r;
    const nu = nieuw.findIndex((l) => sleutel(l) === key);
    if (nu >= 0) return nu;
  }
  return Math.max(0, Math.min(nieuw.length - 1, r));
}
