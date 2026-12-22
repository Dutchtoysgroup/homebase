/**
 * Vegen in lijsten op een telefoon (docs/ux-visie.md 2.7, besluit 46): rechts is afhandelen, links is later. Een korte
 * veeg toont de actie, een lange voert hem uit. Puur: alleen het rekenwerk, voor src/components/useVegen.ts.
 */
export type Richting = "rechts" | "links";

/** Wat een richting doet: rechts handelt af en links is later, of andersom voor wie dat in Instellingen koos. */
export const betekenis = (richting: Richting, omgedraaid: boolean): Richting => (omgedraaid ? (richting === "rechts" ? "links" : "rechts") : richting);

/** Zo ver van de schermrand begint een veeg pas: daarbinnen is het gebaar van de telefoon zelf (terug). */
export const RAND = 24;
/** Vanaf hier is het een veeg en geen tik of scroll. */
const BEGIN = 10;
/** Zo ver blijft een regel openstaan na een korte veeg, en vanaf hier telt die. */
export const OPEN = 104;
const KORT = 48;

export const magBeginnen = (x: number, breedte: number) => x >= RAND && x <= breedte - RAND;

/** Wat is dit gebaar? `null` zolang het nog niet te zeggen is. Schuin is scrollen: dat mag nooit per ongeluk vegen. */
export function gebaar(dx: number, dy: number): "vegen" | "scrollen" | null {
  if (Math.abs(dy) > BEGIN && Math.abs(dy) >= Math.abs(dx) / 1.5) return "scrollen";
  return Math.abs(dx) > BEGIN && Math.abs(dx) > 1.5 * Math.abs(dy) ? "vegen" : null;
}

/** Vanaf hier voert loslaten de actie uit: iets minder dan de halve regel, en altijd voorbij de korte veeg. */
export const langeVeeg = (breedte: number) => Math.max(OPEN + 40, breedte * 0.45);

export function uitkomst(dx: number, breedte: number): "uitvoeren" | "tonen" | "niets" {
  const d = Math.abs(dx);
  return d >= langeVeeg(breedte) ? "uitvoeren" : d >= KORT ? "tonen" : "niets";
}
