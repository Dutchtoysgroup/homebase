import { bordOpties, waardenUit } from "./bord-invoer";
import type { Opties, Persoon, Regel } from "./invoer-model";
import { t } from "./teksten";

/**
 * Waar iets landt als je op de telefoon op "+" drukt (Labs, mobiel-duim): op de plek die open staat. De schermen melden
 * wat er open is (components/open-plek.ts); hier staat welke keuzes dat geeft, met de standaard vooraan.
 */

/** Wat er open staat. `dag` en `persoon`: de kolommen die een getypte dag en collega vullen, zoals op het bord zelf. */
export interface OpenBord { id: string; naam: string; dag?: string; persoon?: string }
export interface OpenItem { id: string; naam: string }
export interface OpenLijst {
  naam: string;
  /** Een lijst uit je Notities (optie-id). `taken`: het is een takenlijst, dus er komt een to-do in. */
  lijst?: string;
  taken?: boolean;
  /** Een lijst die een collega met je deelt. */
  gedeeld?: string;
  label?: string;
  vastgezet?: boolean;
}
export interface Open { bord?: OpenBord | null; item?: OpenItem | null; lijst?: OpenLijst | null }

export type BladPlek =
  | { soort: "todo"; lijst?: { id: string; naam: string } }
  | { soort: "bij-item"; item: OpenItem }
  | { soort: "update"; item: OpenItem }
  | { soort: "bord"; bord: OpenBord }
  | { soort: "notitie"; lijst?: OpenLijst };

/** De keuzes, met de standaard van dit scherm vooraan. Een to-do en een notitie kunnen altijd. */
export function bladPlekken(pathname: string, { bord, item, lijst }: Open): BladPlek[] {
  const uit: BladPlek[] = [];
  if (item) uit.push({ soort: "bij-item", item }, { soort: "update", item });
  if (bord) uit.push({ soort: "bord", bord });
  const takenlijst = lijst?.taken && lijst.lijst ? { id: lijst.lijst, naam: lijst.naam } : undefined;
  const todo: BladPlek = takenlijst ? { soort: "todo", lijst: takenlijst } : { soort: "todo" };
  const notitie: BladPlek = lijst && !lijst.taken ? { soort: "notitie", lijst } : { soort: "notitie" };
  const eerstNotitie = !lijst?.taken && (pathname === "/notities" || pathname.startsWith("/notities/"));
  uit.push(...(eerstNotitie ? [notitie, todo] : [todo, notitie]));
  return uit;
}

export const plekSleutel = (p: BladPlek) => p.soort;

/** De tekst op de chip. */
export function plekNaam(p: BladPlek): string {
  switch (p.soort) {
    case "todo":
      return p.lijst ? t("blad.todoIn", { naam: p.lijst.naam }) : t("blad.todo");
    case "bij-item":
      return t("blad.todoBij", { naam: p.item.naam });
    case "update":
      return t("blad.updateBij", { naam: p.item.naam });
    case "bord":
      return t("blad.itemOp", { naam: p.bord.naam });
    case "notitie":
      return p.lijst ? t("blad.notitieIn", { naam: p.lijst.naam }) : t("blad.notitie");
  }
}

const LETTERLIJK: Opties = { datum: false, prioriteit: false };
const kolommen = (b: OpenBord) => ({ dag: b.dag ? kolom(b.dag) : undefined, persoon: b.persoon ? kolom(b.persoon) : undefined });
// Alleen het id telt hier.
const kolom = (id: string) => ({ id, name: "", type: "text" }) as NonNullable<Parameters<typeof waardenUit>[1]["dag"]>;

/** Wat er uit de tekst gelezen wordt. Een notitie en een update blijven precies wat je typt. */
export function bladOpties(p: BladPlek, personen: Persoon[]): Opties {
  if (p.soort === "bord") return bordOpties(kolommen(p.bord), personen);
  return p.soort === "notitie" || p.soort === "update" ? LETTERLIJK : {};
}

/** De waarden voor een nieuw item op het bord. */
export const bladWaarden = (regel: Regel, bord: OpenBord) => waardenUit(regel, kolommen(bord));
