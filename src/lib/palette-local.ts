/**
 * Ctrl+K zonder wachten (NAV-6): de borden en pagina's uit de zijbalk kent de browser al. Die tonen we meteen,
 * gefilterd op wat je typt; de treffers van de server komen er daarna onder bij, zonder dat wat er al stond
 * verschuift. Puur, zodat het ook te testen is zonder browser.
 */

export type KnownTarget = { id: string; title: string; type: "page" | "board" | "database"; space: string };

type SidebarPage = { id: string; title: string; kind: string; board: boolean; archived: boolean };

/** Wat de zijbalk al heeft: pagina's, borden en databases (geen items), zonder gearchiveerde borden. */
export function knownTargets(sidebar: {
  privateSpace: { pages: SidebarPage[] } | null;
  teamSpaces: { space: { name: string }; pages: SidebarPage[] }[];
  sharedWithMe: (SidebarPage & { spaceName?: string })[];
}, sharedLabel = "Gedeeld met mij"): KnownTarget[] {
  const out: KnownTarget[] = [];
  const seen = new Set<string>();
  const add = (p: SidebarPage, space: string) => {
    if (p.kind === "row" || p.archived || seen.has(p.id)) return;
    seen.add(p.id);
    out.push({ id: p.id, title: p.title || "Naamloos", type: p.board ? "board" : p.kind === "database" ? "database" : "page", space });
  };
  for (const p of sidebar.privateSpace?.pages ?? []) add(p, "Privé");
  for (const s of sidebar.teamSpaces) for (const p of s.pages) add(p, s.space.name);
  for (const p of sidebar.sharedWithMe) add(p, sharedLabel);
  return out;
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * De bekende borden en pagina's waarvan de titel elk woord van de zoekvraag bevat. Wat met de zoekvraag begint, staat
 * bovenaan; daarna borden, dan de rest in de volgorde van de zijbalk.
 */
export function matchKnown(list: KnownTarget[], query: string, limit = 5): KnownTarget[] {
  const q = fold(query.trim());
  const words = q.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const rank = (k: KnownTarget) => {
    const title = fold(k.title);
    return (title.startsWith(q) ? 0 : title.split(/\s+/).some((w) => w.startsWith(words[0])) ? 1 : 2) * 2 + (k.type === "board" ? 0 : 1);
  };
  return list
    .map((k, i) => ({ k, i, title: fold(k.title) }))
    .filter(({ title }) => words.every((w) => title.includes(w)))
    .sort((a, b) => rank(a.k) - rank(b.k) || a.i - b.i)
    .slice(0, limit)
    .map(({ k }) => k);
}

/**
 * Eerst wat er lokaal al stond, op dezelfde plek; een serverresultaat voor hetzelfde vervangt het (met status en
 * soort), en de rest van de server komt eronder. Zo springt niets weg als de server antwoordt.
 */
export function mergeHits<T extends { key: string }>(local: T[], server: T[]): T[] {
  const fromServer = new Map(server.map((s) => [s.key, s]));
  const head = local.map((l) => fromServer.get(l.key) ?? l);
  const shown = new Set(head.map((h) => h.key));
  return [...head, ...server.filter((s) => !shown.has(s.key))];
}
