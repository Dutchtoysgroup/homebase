/**
 * Wat dit apparaat onthoudt over de hoogte van een pagina of een bord op een pagina (PB-1; docs/ux-visie.md 2.4). Zolang
 * de editor of het bord laadt, houden we die ruimte vrij: dan valt de inhoud op zijn plek en verspringt er niets.
 */

const SLEUTEL = "homebase:hoogten";
/** Zoveel plekken onthouden we; de oudste valt af. */
export const MAX_HOOGTEN = 200;
/** Op een veel smaller of breder scherm lopen de regels anders: dan zegt de oude hoogte niets. */
const SPELING = 0.1;

/** Per plek de hoogte en de breedte waarbij die gold; laatst gebruikt achteraan. */
export type Hoogten = Record<string, [hoogte: number, breedte: number]>;

export function metHoogte(kaart: Hoogten, id: string, hoogte: number, breedte: number): Hoogten {
  const { [id]: _oud, ...rest } = kaart;
  const over = Object.entries(rest).slice(-(MAX_HOOGTEN - 1));
  return { ...Object.fromEntries(over), [id]: [Math.round(hoogte), Math.round(breedte)] };
}

export function hoogteUit(kaart: Hoogten, id: string, breedte: number): number | null {
  const x = kaart[id];
  if (!Array.isArray(x) || !(x[0] > 0) || !(x[1] > 0) || Math.abs(x[1] - breedte) > x[1] * SPELING) return null;
  return x[0];
}

function lees(): Hoogten {
  try {
    const v = JSON.parse(localStorage.getItem(SLEUTEL) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Hoogten) : {};
  } catch {
    return {};
  }
}

export const leesHoogte = (id: string, breedte: number) => hoogteUit(lees(), id, breedte);

export function bewaarHoogte(id: string, hoogte: number, breedte: number) {
  if (!(hoogte > 0) || !(breedte > 0)) return;
  try {
    localStorage.setItem(SLEUTEL, JSON.stringify(metHoogte(lees(), id, hoogte, breedte)));
  } catch {
    /* geen opslag */
  }
}
