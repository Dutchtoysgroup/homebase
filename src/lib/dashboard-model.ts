/**
 * Dashboards (1.59), zoals in Monday: een pagina met live blokken (kalenders, werkblokken, grafieken, borden) die
 * andere borden verbindt. Een dashboard staat bij Borden en in de bordenlijst van de zijbalk, met de opgetelde
 * getallen van zijn verbonden borden. Het blijft gewoon een pagina: de blokken en de filterbalk werken als altijd.
 *
 * Wat een pagina tot dashboard maakt, staat in `pages.content.dashboard`. Daarin houdt de server ook bij welke borden
 * de blokken gebruiken (bij elke opslag opnieuw uitgerekend), zodat Borden de pagina niet hoeft te openen.
 * Puur: geen database, geen Yjs.
 */

export interface DashboardMarker {
  /** De borden die de blokken op de pagina gebruiken, in volgorde van de pagina. */
  boards: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Het dashboardkenmerk uit `pages.content`, of null als de pagina geen dashboard is. */
export function dashboardOf(content: unknown): DashboardMarker | null {
  if (!content || typeof content !== "object") return null;
  const d = (content as { dashboard?: unknown }).dashboard;
  if (!d || typeof d !== "object") return null;
  const boards = (d as { boards?: unknown }).boards;
  return { boards: Array.isArray(boards) ? boards.filter((b): b is string => typeof b === "string" && UUID.test(b)) : [] };
}

/** `pages.content` met (of zonder) dashboardkenmerk; andere kenmerken (zoals een sjabloon) blijven staan. */
export function withDashboard(content: unknown, marker: DashboardMarker | null): Record<string, unknown> | null {
  const base = content && typeof content === "object" && !Array.isArray(content) ? { ...(content as Record<string, unknown>) } : {};
  if (marker) base.dashboard = { boards: marker.boards };
  else delete base.dashboard;
  return Object.keys(base).length ? base : null;
}

function jsonList(text: unknown): unknown[] {
  if (typeof text !== "string" || !text.trim()) return [];
  try {
    const v = JSON.parse(text) as unknown;
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** De live bloktypes en hoe je hun borden vindt (de props staan als tekst in het blok, zoals de editor ze bewaart). */
export const LIVE_BLOCKS = ["calendar", "work", "chart", "database"] as const;

/** De borden van één blok, uit zijn props. */
export function boardsOfBlock(type: string, props: Record<string, unknown>): string[] {
  const out: unknown[] = [];
  switch (type.toLowerCase()) {
    case "calendar":
      for (const s of jsonList(props.sources)) if (s && typeof s === "object") out.push((s as { databaseId?: unknown }).databaseId);
      break;
    case "work":
      out.push(...jsonList(props.boards));
      break;
    case "chart":
      out.push(props.databaseId, ...jsonList(props.boards));
      break;
    case "database":
      out.push(props.databaseId);
      break;
  }
  return out.filter((id): id is string => typeof id === "string" && UUID.test(id));
}

/** Zonder dubbele, in volgorde van eerste keer. */
export function uniqueBoards(ids: string[]): string[] {
  return [...new Set(ids.map((i) => i.toLowerCase()))];
}

/** Opgetelde getallen van de verbonden borden die jij kunt zien. */
export interface DashboardTotals {
  items: number;
  open: number;
  late: number;
  mine: number;
}

export function sumStats(list: DashboardTotals[]): DashboardTotals {
  return list.reduce((a, b) => ({ items: a.items + b.items, open: a.open + b.open, late: a.late + b.late, mine: a.mine + b.mine }), { items: 0, open: 0, late: 0, mine: 0 });
}

export const MAX_DASHBOARD_BOARDS = 10;

/**
 * De startinhoud van een nieuw dashboard: één kalender met de deadlines van alle gekozen borden (en hun subitems),
 * gekleurd per persoon met de eigenaar erachter, zoals *Werkoverzicht intern* in Monday. Meer blokken voeg je toe met /.
 */
export function starterBlocks(boardIds: string[], texts: { intro: string; calendar: string }): unknown[] {
  const sources = boardIds.slice(0, MAX_DASHBOARD_BOARDS).map((databaseId) => ({ databaseId, groups: "all" }));
  return [
    { type: "paragraph", content: [{ type: "text", text: texts.intro, styles: { italic: true } }] },
    {
      type: "calendar",
      props: { title: texts.calendar, sources: JSON.stringify(sources), colorBy: "person", label: "owner", range: "month", weekends: true, times: true, hideNames: false, lowest: false },
    },
  ];
}
