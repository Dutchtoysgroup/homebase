/**
 * Het concept van Snel vastleggen (NT-11): sluit je met tekst erin, dan blijft die op dit apparaat staan tot je hem
 * bewaart of weggooit. Alleen tekst, en alleen in deze browser; een update bij een item bewaren we niet, want die hoort
 * bij dat ene item.
 */
export interface Concept { tekst: string; doel: "note" | "todo" }

const SLEUTEL = "homebase:vastleggen-concept";
const MELDEN = "homebase:concept-melden";
/** Een concept van langer geleden is geen concept meer maar een verrassing. */
const MAX_LEEFTIJD = 14 * 24 * 60 * 60 * 1000;

export function bewaarConcept(c: Concept, nu = Date.now()) {
  try { localStorage.setItem(SLEUTEL, JSON.stringify({ ...c, op: nu })); } catch { /* geen opslag */ }
}
export function leesConcept(nu = Date.now()): Concept | null {
  try {
    const c = JSON.parse(localStorage.getItem(SLEUTEL) ?? "null") as (Concept & { op: number }) | null;
    if (!c || typeof c.tekst !== "string" || !c.tekst.trim() || nu - c.op > MAX_LEEFTIJD) return null;
    return { tekst: c.tekst.slice(0, 5000), doel: c.doel === "todo" ? "todo" : "note" };
  } catch { return null; }
}
export function wisConcept() {
  try { localStorage.removeItem(SLEUTEL); } catch { /* geen opslag */ }
}
/** Het scherm waar je naar teruggaat, zegt één keer dat je concept bewaard is. */
export function meldConcept() {
  try { sessionStorage.setItem(MELDEN, "1"); } catch { /* geen opslag */ }
}
export function moetConceptMelden(): boolean {
  try {
    const ja = sessionStorage.getItem(MELDEN) === "1";
    sessionStorage.removeItem(MELDEN);
    return ja && leesConcept() !== null;
  } catch { return false; }
}
