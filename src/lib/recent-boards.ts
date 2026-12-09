/**
 * Recent geopende borden, in deze browser (voor Ctrl+K). Niets op de server: het is alleen een snelkoppeling,
 * en wat je niet meer mag zien, laat de pagina zelf al niet zien.
 */
const KEY = "homebase:recente-borden";
const MAX = 8;

export type RecentBoard = { id: string; title: string };

export function recentBoards(): RecentBoard[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((b): b is RecentBoard => typeof b?.id === "string" && typeof b?.title === "string") : [];
  } catch {
    return [];
  }
}

export function rememberBoard(id: string, title: string) {
  try {
    const list = [{ id, title }, ...recentBoards().filter((b) => b.id !== id)].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* geen opslag (privévenster): dan niet */
  }
}

/** Een bord dat weg is (prullenbak, geen toegang meer) uit de lijst halen. */
export function forgetBoard(id: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify(recentBoards().filter((b) => b.id !== id)));
  } catch {
    /* niets */
  }
}
