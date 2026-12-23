/** Het bord waar je vanuit een tekst het laatst een item op zette, op dit apparaat (besluit 43). */
const SLEUTEL = "homebase:actie-bord";

export function leesLaatsteBord(): string | null {
  try {
    const id = localStorage.getItem(SLEUTEL);
    return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function bewaarLaatsteBord(id: string) {
  try {
    localStorage.setItem(SLEUTEL, id);
  } catch {
    /* geen opslag */
  }
}
