/** Slim verwijzen (Labs): wat het menu achter @ en [[ en de kaart bij een verwijzing laten zien. Puur. */

export interface VerwijsDoel {
  id: string;
  title: string;
  spaceName: string;
  /** Bij een item: het bord waar het op staat, als je dat mag zien. */
  boardTitle?: string | null;
  kind: string;
}

export interface VerwijsMenu {
  /** Alleen als je nog niets typte: wat het laatst veranderde. */
  recent: VerwijsDoel[];
  /** Alleen als je nog niets typte: de andere pagina's en borden uit de ruimte van deze pagina. */
  ruimte: VerwijsDoel[];
  pages: VerwijsDoel[];
  people: { id: string; name: string }[];
  /** Jouw teams met iemand die deze pagina kan openen. Bij een actiepunt leeg: een to-do hoort bij iemand. */
  teams: { id: string; name: string; members: number }[];
  /** Waar een nieuwe pagina met deze naam komt, of null als dat hier niet kan (of hij er al is). */
  nieuw: { titel: string; plek: string } | null;
}

export interface VerwijzingKaart {
  id: string;
  soort: "item" | "pagina" | "bord";
  titel: string;
  icon: string | null;
  /** "Marketing › Campagnes 2027", of het bord waar het item op staat. */
  plek: string;
  status: { name: string; color: string } | null;
  klaar: boolean;
  due: string | null;
  eigenaren: string[];
  /** Alleen bij pagina's: wanneer en door wie het laatst bijgewerkt. */
  bijgewerkt: string | null;
  door: string | null;
}

/** Tot en met zoveel verwijzingen staan ze open, met de zin erbij; daarboven één dichte regel. */
export const OPEN_VERWIJZINGEN = 3;

const ZIN_MAX = 160;

/** Een lange regel inkorten rond de verwijzing, zodat die er altijd in staat. */
export function kortZin(tekst: string, plek: number): string {
  const schoon = tekst.replace(/\s+/g, " ").trim();
  if (schoon.length <= ZIN_MAX) return schoon;
  const van = Math.max(0, Math.min(plek - 60, schoon.length - ZIN_MAX));
  const stuk = schoon.slice(van, van + ZIN_MAX);
  // Niet midden in een woord beginnen of eindigen.
  const begin = van > 0 ? stuk.indexOf(" ") + 1 : 0;
  const eind = van + ZIN_MAX < schoon.length ? stuk.lastIndexOf(" ") : stuk.length;
  return (van > 0 ? "… " : "") + stuk.slice(begin, eind > begin ? eind : undefined).trim() + (van + ZIN_MAX < schoon.length ? " …" : "");
}

/** Bestaat er al iets met precies deze naam, dan is "nieuw maken" niet de bedoeling. */
export const bestaatAl = (titel: string, doelen: { title: string }[]) => {
  const q = titel.trim().toLocaleLowerCase("nl");
  return doelen.some((d) => d.title.trim().toLocaleLowerCase("nl") === q);
};
