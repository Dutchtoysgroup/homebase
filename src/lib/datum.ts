import { t } from "./teksten";

/**
 * Eén datumnotatie voor alle lijsten (docs/ux-visie.md 3.1, bouwsteen F1; audit FU-1 en FU-8): "Vandaag",
 * "Morgen", "Gisteren", anders "vr 25 dec" (met het jaar erbij als het een ander jaar is), met de tijd als die er is.
 * Altijd in Europe/Amsterdam, ook als de server of de browser in een andere tijdzone staat. Werkt op de server en in
 * de browser, zonder `Date`-rekenwerk in de lokale tijdzone.
 */

export const TIJDZONE = "Europe/Amsterdam";

/**
 * Wat je kunt meegeven:
 * - een dag "2026-12-25" (zonder tijdzone; een deadline is een dag, geen moment);
 * - een dag met tijd "2026-12-25T15:00" (wandklok in Amsterdam, zoals een deadline met tijd in Notities);
 * - een moment: een `Date`, milliseconden, of een ISO-tekst met Z of een verschuiving ("2026-12-24T23:30:00Z").
 */
export type DagWaarde = string | Date | number | null | undefined;

export interface DagOpties {
  /** Vandaag als "jjjj-mm-dd" in Amsterdam. Geef hem mee waar server en browser hetzelfde moeten tonen. */
  today?: string;
  /** Een tijd "uu:mm" bij een dag zonder tijd (zoals `Task.time` in Mijn werk). */
  time?: string | null;
  /** De tijd tonen: ja (standaard, als er een is), nee, of alleen bij vandaag (voor "bewerkt om"). */
  tijd?: boolean | "vandaag";
  /** Midden in een zin: "vandaag" en "morgen" met een kleine letter. */
  inZin?: boolean;
}

export interface DagInfo {
  /** De tekst, zoals "Vandaag 15:00" of "vr 25 dec". */
  text: string;
  /** "jjjj-mm-dd" in Amsterdam. */
  day: string;
  /** "uu:mm" in Amsterdam, of null. */
  time: string | null;
  /** De dag is voorbij. Alleen betekenisvol voor een deadline van iets wat nog open staat. */
  late: boolean;
  /** "Vandaag" en zo, of null voor een gewone datum. */
  rel: "gisteren" | "vandaag" | "morgen" | null;
}

const DAG = /^(\d{4})-(\d{2})-(\d{2})$/;
const WANDKLOK = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/;

let parts: Intl.DateTimeFormat | null = null;
/** Dag en tijd van een moment in Amsterdam. */
export function amsterdam(moment: Date | number): { day: string; time: string } {
  parts ??= new Intl.DateTimeFormat("en-GB", { timeZone: TIJDZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(parts.formatToParts(typeof moment === "number" ? new Date(moment) : moment).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Vandaag in Amsterdam, als "jjjj-mm-dd". */
export const vandaag = (nu: Date | number = Date.now()) => amsterdam(nu).day;

/** Een dag verder of terug, zonder lokale tijdzone (dus ook goed rond de wisseling van zomer- naar wintertijd). */
export function plusDagen(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}

/** De snelkeuzes van een datumvenster: vandaag, morgen en volgende week (de eerstvolgende maandag na vandaag). */
export function snelDagen(today: string = vandaag()): { key: "vandaag" | "morgen" | "volgendeWeek"; day: string }[] {
  const weekdag = new Date(`${today}T12:00:00Z`).getUTCDay();
  return [
    { key: "vandaag", day: today },
    { key: "morgen", day: plusDagen(today, 1) },
    { key: "volgendeWeek", day: plusDagen(today, ((8 - weekdag) % 7) || 7) },
  ];
}

/** Dag en tijd uit wat je meegeeft, of null als het geen datum is. */
export function leesDag(value: DagWaarde): { day: string; time: string | null } | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") {
    const ms = typeof value === "number" ? value : value.getTime();
    return Number.isFinite(ms) ? amsterdam(ms) : null;
  }
  if (DAG.test(value)) return { day: value, time: null };
  const klok = WANDKLOK.exec(value);
  if (klok) return { day: klok[1]!, time: `${klok[2]}:${klok[3]}` };
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? amsterdam(ms) : null;
}

const lijst = (key: "datum.dagenKort" | "datum.maandenKort") => t(key).split(",");

/** "25 dec", met het jaar erbij als `jaar` waar is. */
export function kort(day: string, jaar: boolean): string {
  const maand = lijst("datum.maandenKort")[Number(day.slice(5, 7)) - 1];
  return `${Number(day.slice(8, 10))} ${maand}${jaar ? ` ${day.slice(0, 4)}` : ""}`;
}

/** Alles over een datum in één keer: de tekst, en of hij voorbij is. Null als er geen datum is. */
export function dagInfo(value: DagWaarde, opties: DagOpties = {}): DagInfo | null {
  const gelezen = leesDag(value);
  if (!gelezen) return null;
  const { day } = gelezen;
  const today = opties.today ?? vandaag();
  const rel = day === today ? "vandaag" : day === plusDagen(today, 1) ? "morgen" : day === plusDagen(today, -1) ? "gisteren" : null;
  const time = gelezen.time ?? opties.time ?? null;
  const toonTijd = opties.tijd === "vandaag" ? rel === "vandaag" : opties.tijd !== false;
  let text: string;
  if (rel) {
    text = t(`datum.${rel}`);
    if (opties.inZin) text = text.toLowerCase();
  } else {
    const weekdag = lijst("datum.dagenKort")[new Date(`${day}T12:00:00Z`).getUTCDay()];
    text = `${weekdag} ${kort(day, day.slice(0, 4) !== today.slice(0, 4))}`;
  }
  if (toonTijd && time) text += ` ${time}`;
  return { text, day, time, late: day < today, rel };
}

/**
 * De datum als tekst: "Vandaag", "Morgen 09:00", "Gisteren", "vr 25 dec", "ma 4 jan 2027". Leeg als er geen datum is.
 * Geef `today` mee in alles wat op de server en in de browser getekend wordt, zodat die hetzelfde tonen.
 */
export function formatDay(value: DagWaarde, opties: DagOpties = {}): string {
  return dagInfo(value, opties)?.text ?? "";
}

/**
 * De klassen voor een datum in een rij: `rij-datum`, met `is-late` (rood) als een open deadline voorbij is en
 * `is-today` voor vandaag. Geef `deadline: false` mee bij een tijdstempel (bewerkt, gearchiveerd): die is nooit te laat.
 */
export function dayClass(info: DagInfo | null, { deadline = true, open = true }: { deadline?: boolean; open?: boolean } = {}): string {
  if (!info) return "rij-datum";
  return "rij-datum" + (deadline && open && info.late ? " is-late" : "") + (deadline && open && info.rel === "vandaag" ? " is-today" : "");
}
