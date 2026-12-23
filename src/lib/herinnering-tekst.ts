import { formatDay, leesDag, plusDagen } from "./datum";
import { t } from "./teksten";

/**
 * Teksten bij je eigen herinnering, op één plek: Mijn werk, Doorlopen, Even afhandelen, het itempaneel en Notities
 * zeggen zo overal hetzelfde. Een herinnering is een lokaal moment (JJJJ-MM-DDTuu:mm).
 */

/** Het moment waarop "Later voor mij" en Parkeren je herinneren. */
export const LATER_TIJD = "09:00";
export const laterOp = (dag: string) => `${dag}T${LATER_TIJD}`;

/** Dit moment als lokale tekst, om met een herinnering te vergelijken. */
const nuLokaal = (nu: Date) => {
  const l = leesDag(nu)!;
  return `${l.day}T${l.time ?? "00:00"}`;
};

/**
 * Je krijgt er één per taak: stond er nog een, dan vervalt die (docs/ux-visie.md 4.2). Deze zin zegt dat erbij; leeg als
 * er niets vervalt (er stond er geen, hij was al geweest, of het is dezelfde).
 */
export function vervangtTekst(vorige: (string | null | undefined)[], nieuw: string | null, today: string, nu = new Date()): string {
  const grens = nuLokaal(nu);
  const weg = vorige.filter((v): v is string => Boolean(v) && v !== nieuw && v! > grens);
  if (!nieuw || !weg.length) return "";
  return weg.length === 1 ? t("dagstart.vervangt", { wanneer: formatDay(weg[0]!, { today, inZin: true }) }) : t("dagstart.vervangtMeer", { n: weg.length });
}

/** De melding met die zin erachter. */
export function metVervangt(tekst: string, vorige: (string | null | undefined)[], nieuw: string | null, today: string, nu?: Date): string {
  const zin = vervangtTekst(vorige, nieuw, today, nu);
  return zin ? `${tekst}${/[.!?]$/.test(tekst) ? "" : "."} ${zin}` : tekst;
}

/** Kort, voor in een rij: "vandaag 14:00", "morgen", "ma" (binnen een week) of "ma 28 dec". 9:00 is de standaard en staat er niet bij. */
export function herinneringKort(value: string | null | undefined, today: string): string {
  const l = leesDag(value);
  if (!l) return "";
  const dichtbij = l.day > plusDagen(today, 1) && l.day < plusDagen(today, 7);
  const dag = formatDay(l.day, { today, inZin: true });
  const tijd = l.time && (l.time !== LATER_TIJD || l.day === today) ? ` ${l.time}` : "";
  return (dichtbij ? dag.split(" ")[0]! : dag) + tijd;
}
