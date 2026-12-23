import { addWork, toWorkday, type WorkCalendar } from "./schedule-model";
import { t } from "./teksten";

/**
 * Het startpakket van een team (besluit 11, 23, 41) en de startstappen met een dag: het pure deel. Opslaan en
 * toepassen staan in src/lib/startpakket.ts en src/lib/onboarding.ts.
 */

export const MAX_DAG = 60;

export interface Startpakket {
  /** Uit: nieuwe leden krijgen niets, de inhoud blijft bewaard. */
  aan: boolean;
  lijsten: { naam: string; soort: "notities" | "todo" }[];
  /** Een pagina in de privé-ruimte van de nieuwe collega, of null. */
  welkom: { titel: string; tekst: string } | null;
  /** To-do's op een werkdag vanaf de start: dag 1 is de dag waarop iemand lid wordt. */
  stappen: { tekst: string; dag: number }[];
}
export type Stap = Startpakket["stappen"][number];

export const LEEG_PAKKET: Startpakket = { aan: true, lijsten: [], welkom: null, stappen: [] };

/**
 * Waar een team mee begint zolang niemand iets instelde, afgeleid van de naam en niet van een id: een marketingteam
 * krijgt de kanalen als lijst, stagiairs krijgen school en stagedoelen. Elk ander team begint leeg.
 */
export function standaardPakket(teamnaam: string): Startpakket {
  const naam = teamnaam.toLowerCase();
  const lijsten: Startpakket["lijsten"] = [];
  const stappen: Stap[] = [];
  if (naam.includes("marketing")) for (const l of [t("startpakket.lijst.instagram"), t("startpakket.lijst.tiktok"), t("startpakket.lijst.fotoshoots")]) lijsten.push({ naam: l, soort: "notities" });
  if (/\b(stagiair|stagiaire|stage)/.test(naam)) {
    for (const l of [t("startpakket.lijst.school"), t("startpakket.lijst.stagedoelen")]) lijsten.push({ naam: l, soort: "notities" });
    stappen.push({ tekst: t("startpakket.stap.stagedoelen"), dag: 3 });
  }
  return { ...LEEG_PAKKET, lijsten, stappen };
}

export const isLeeg = (p: Startpakket) => !p.lijsten.length && !p.welkom && !p.stappen.length;

const DAG = /^\s*dag\s*(\d{1,2})\s*[:.)–-]\s*(.*)$/i;

/** "Dag 3: Rondleiding" → de dag en de tekst. Zonder dag ervoor (of met een dag die niet kan): alleen de tekst. */
export function leesRegel(regel: string): { dag: number | null; tekst: string } {
  const m = DAG.exec(regel);
  const dag = m ? Number(m[1]) : 0;
  return m && dag >= 1 && dag <= MAX_DAG && m[2].trim() ? { dag, tekst: m[2].trim() } : { dag: null, tekst: regel.trim() };
}

/** Regels zonder dag verdelen we in volgorde over de eerste werkweek, zodat niet alles op dag 1 staat. */
export function verdeelStappen(regels: string[], dagen = 5): Stap[] {
  const schoon = regels.map((r) => r.replace(/\s+/g, " ").trim()).filter(Boolean);
  return schoon.map((r, i) => {
    const { dag, tekst } = leesRegel(r);
    return { tekst: tekst.slice(0, 200), dag: dag ?? Math.floor((i * dagen) / schoon.length) + 1 };
  });
}

export const regelVan = (s: Stap) => `Dag ${s.dag}: ${s.tekst}`;

/** De datum van "dag n" vanaf de start: werkdagen, zonder weekend en sluitingsdagen. Dag 1 in het weekend is maandag. */
export const datumVan = (start: string, dag: number, cal: WorkCalendar) => addWork(toWorkday(start, cal), dag - 1, cal);

// --- De velden op het scherm: gewone regels tekst ------------------------------------------------------------------

export interface PakketTekst {
  aan: boolean;
  lijsten: string;
  stappen: string;
  welkomTitel: string;
  welkomTekst: string;
}

const TODO_LIJST = /\s*\(to-?do'?s?\)\s*$/i;

export function pakketUitTekst(i: PakketTekst): Startpakket {
  const gezien = new Set<string>();
  const lijsten: Startpakket["lijsten"] = [];
  for (const regel of i.lijsten.split("\n")) {
    const naam = regel.replace(TODO_LIJST, "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!naam || gezien.has(naam.toLowerCase())) continue;
    gezien.add(naam.toLowerCase());
    lijsten.push({ naam, soort: TODO_LIJST.test(regel) ? "todo" : "notities" });
  }
  const tekst = i.welkomTekst.trim();
  const titel = i.welkomTitel.trim();
  return { aan: i.aan, lijsten, stappen: verdeelStappen(i.stappen.split("\n")), welkom: titel || tekst ? { titel: titel || t("startpakket.welkom"), tekst } : null };
}

export const tekstVanPakket = (p: Startpakket): PakketTekst => ({
  aan: p.aan,
  lijsten: p.lijsten.map((l) => l.naam + (l.soort === "todo" ? " (to-do)" : "")).join("\n"),
  stappen: p.stappen.map(regelVan).join("\n"),
  welkomTitel: p.welkom?.titel ?? "",
  welkomTekst: p.welkom?.tekst ?? "",
});
