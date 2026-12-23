import { bordOpties } from "./bord-invoer";
import { bordVan, keuzes, zoekBorden, type Keuze, type RegelBron, type Token } from "./een-regel-model";
import { parseLine, zoekPersonen, type Opties, type Weg, type Zoeker } from "./invoer-model";

/**
 * `#` in de invoer van Notities (besluit 44; Labs-flag een-regel). In Notities is `#woord` een label; met de flag kan het
 * ook een bord zijn, en dan wordt de regel een item op dat bord. De keuzelijst heeft daarom twee kopjes: Borden en Labels.
 *
 * Een bord is gedeeld werk, dus daar landt niets op een vermoeden: alleen de hele naam telt, of het bord dat je in de
 * lijst koos. Heb je zelf al een label met die naam, dan blijft het een label, tenzij je het bord koos. Een onbekend
 * #woord blijft altijd een label. Alles hier is puur; het veld staat in components/database/notes/NotitieRegel.tsx.
 */

export interface LabelKeuze {
  soort: "label";
  id: string;
  naam: string;
  kleur?: string;
  /** Nog geen label met deze naam: het wordt er een. */
  nieuw?: boolean;
}
export type NotitieKeuze = Keuze | LabelKeuze;
export interface BekendLabel {
  id: string;
  name: string;
  color?: string;
}

const vlak = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const aaneen = (x: string) => vlak(x).replace(/[\s\-–_]+/g, "");
const WOORD = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,39}(?=\s|$)/u;

/** Borden en labels in één keer, want ze delen het teken. Staat er een bord in, dan zijn er geen labels: die horen bij notities. */
export function zoekBordOfLabel(borden: { id: string; title: string }[], labels: BekendLabel[], gekozen: string | null, metLabels: boolean): Zoeker {
  const bordZoeker = zoekBorden(borden, gekozen);
  const labelNamen = new Set(labels.map((l) => vlak(l.name)));
  // Een label van twee woorden herkennen we alleen als het al bestaat; de langste naam eerst.
  const lang = labels.map((l) => l.name.trim()).filter((n) => n && !/^[\p{L}\p{N}_-]+$/u.test(n)).sort((a, b) => b.length - a.length);
  return (tekst, vrij) => {
    const plekken = [...tekst.matchAll(/(^|\s)#(?=\S)/g)].map((m) => m.index! + m[1]!.length);
    for (const begin of plekken) {
      const [s] = bordZoeker(tekst.slice(begin), (b, e) => vrij(begin + b, begin + e));
      if (!s || s.begin !== 0) continue;
      const getypt = s.tekst.slice(1).replace(/[,;]$/, "");
      if (s.id !== gekozen && (aaneen(getypt) !== aaneen(s.naam!) || (metLabels && labelNamen.has(vlak(getypt))))) continue;
      return [{ ...s, begin, eind: begin + s.eind }];
    }
    if (!metLabels) return [];
    return plekken.flatMap((begin) => {
      const rest = tekst.slice(begin + 1);
      const naam = lang.find((n) => vlak(rest.slice(0, n.length)) === vlak(n) && !/^\S/.test(rest.slice(n.length))) ?? WOORD.exec(rest)?.[0];
      if (!naam || /^\d+$/.test(naam)) return [];
      const eind = begin + 1 + naam.length;
      return vrij(begin, eind) ? [{ soort: "label" as const, begin, eind, tekst: tekst.slice(begin, eind), label: naam }] : [];
    });
  };
}

// Alleen "is er zo'n kolom" telt hier.
const KOLOM = { id: "dag", name: "", type: "date" } as NonNullable<Parameters<typeof bordOpties>[0]["dag"]>;

/** Wat de regel leest: zonder bord precies wat de lijst altijd leest (`basis`), met een bord wat dat bord kan invullen. */
export function notitieRegelOpties(bron: RegelBron | null, labels: BekendLabel[], gekozen: string | null, basis: Opties): (tekst: string, weg: Weg[]) => Opties {
  if (!bron) return () => basis;
  const zoeker = zoekBordOfLabel(bron.borden, labels, gekozen, Boolean(basis.labels));
  const mensen = zoekPersonen(bron.personen);
  return (tekst, weg) => {
    if (!/(^|\s)#\S/.test(tekst)) return basis;
    const bord = bordVan(parseLine(tekst, { vandaag: "2000-01-01" }, { datum: false, prioriteit: false, zoekers: [zoeker], weg, zonderTitel: true }), bron);
    if (!bord) return { ...basis, labels: false, zoekers: [zoeker] };
    return { ...bordOpties({ dag: bord.dag ? KOLOM : undefined }, []), labels: false, zoekers: [zoeker, mensen], zonderTitel: true };
  };
}

function past(naam: string, zoek: string): number {
  const n = vlak(naam), z = vlak(zoek);
  if (!z || n.startsWith(z)) return 0;
  if (n.split(/[\s\-–/(]+/).some((w) => w.startsWith(z))) return 1;
  return z.length > 1 && n.includes(z) ? 2 : -1;
}

/** De labels bij wat je na # typte, en onderaan "nieuw label" als er nog geen met die naam is. */
export function labelKeuzes(token: Token, labels: BekendLabel[], max = 6): LabelKeuze[] {
  const uit: LabelKeuze[] = labels
    .map((l) => ({ l, r: past(l.name, token.zoek) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.l.name.localeCompare(b.l.name, "nl"))
    .slice(0, max)
    .map(({ l }) => ({ soort: "label", id: l.id, naam: l.name, kleur: l.color }));
  const woord = token.zoek.trim();
  if (WOORD.exec(woord)?.[0] === woord && !/^\d+$/.test(woord) && !labels.some((l) => vlak(l.name) === vlak(woord))) uit.push({ soort: "label", id: "nieuw", naam: woord, nieuw: true });
  return uit;
}

/** De keuzelijst onder het veld, in groepjes: Borden en Labels bij #, en collega's bij @ als er al een bord staat. */
export function notitieKeuzes(token: Token, bron: RegelBron, labels: BekendLabel[], opties: { metLabels: boolean; heeftBord: boolean; recent?: string[]; erbij?: ReadonlySet<string> | null }): { kop: "borden" | "labels" | "collegas"; rijen: NotitieKeuze[] }[] {
  const { metLabels, heeftBord, recent, erbij } = opties;
  const groepen =
    token.soort === "persoon"
      ? [{ kop: "collegas" as const, rijen: heeftBord ? keuzes(token, bron, { erbij }) : [] }]
      : [
          { kop: "borden" as const, rijen: keuzes(token, bron, { recent, max: 5 }) },
          { kop: "labels" as const, rijen: metLabels && !heeftBord ? labelKeuzes(token, labels) : [] },
        ];
  return groepen.filter((g) => g.rijen.length > 0);
}
