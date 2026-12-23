/** Bord als venster op een pagina (Labs `bord-venster`): de maat, en wat dit apparaat per bord onthoudt. */

/** De kop, de kolomnamen en ongeveer tien rijen. Gelijk aan `.bord-venster-kader.is-klein` in globals.css. */
export const VENSTER_HOOGTE = 560;
/** Scheelt het minder dan dit, dan is een venster alleen maar in de weg. */
const SPELING = 120;

export const isTeHoog = (hoogte: number) => hoogte > VENSTER_HOOGTE + SPELING;

const sleutel = (id: string) => `homebase:bord-venster:${id}`;

/** Staat dit bord helemaal open? Zonder opslag of keuze: nee. */
export function leesVenster(id: string): boolean {
  try {
    return localStorage.getItem(sleutel(id)) === "open";
  } catch {
    return false;
  }
}

export function bewaarVenster(id: string, open: boolean) {
  try {
    if (open) localStorage.setItem(sleutel(id), "open");
    else localStorage.removeItem(sleutel(id));
  } catch {
    /* geen opslag */
  }
}
