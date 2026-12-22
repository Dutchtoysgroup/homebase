/**
 * Ctrl+K zonder wachten (NAV-6): de borden en pagina's uit de zijbalk kent de browser al. Die tonen we meteen,
 * gefilterd op wat je typt; de treffers van de server komen er daarna onder bij, zonder dat wat er al stond
 * verschuift. Puur, zodat het ook te testen is zonder browser.
 */

import { COMMANDOS, type Commando } from "./commandos";
import { t } from "./teksten";

export type KnownTarget = { id: string; title: string; type: "page" | "board" | "database" | "team"; space: string };

type SidebarPage = { id: string; title: string; kind: string; board: boolean; archived: boolean };

/**
 * Wat de zijbalk al heeft: pagina's, borden en databases (geen items), zonder gearchiveerde borden. En je teams (NAV-3):
 * dezelfde als `mentionTargets` in src/lib/search.ts vindt, de teams waar je lid van bent, met het teamoverzicht als doel.
 */
export function knownTargets(sidebar: {
  privateSpace: { pages: SidebarPage[] } | null;
  teamSpaces: { space: { id?: string; name: string }; pages: SidebarPage[] }[];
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
  for (const { space } of sidebar.teamSpaces) if (space.id && !seen.has(space.id)) {
    seen.add(space.id);
    out.push({ id: space.id, title: space.name, type: "team", space: "" });
  }
  return out;
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Staat elk woord van de zoekvraag in de tekst (zonder hoofdletters of accenten)? Een lege vraag past altijd. */
export function bevatWoorden(tekst: string, query: string): boolean {
  const t = fold(tekst);
  return fold(query).split(/\s+/).filter(Boolean).every((w) => t.includes(w));
}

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

/** Waar een bekende treffer heen gaat: een team naar het teamoverzicht, de rest naar de pagina. */
export function knownHref(k: Pick<KnownTarget, "id" | "type">): string {
  return k.type === "team" ? `/ruimte/${k.id}` : `/p/${k.id}`;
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

// --- Acties uit het commandoregister (F4, batch 4P) -------------------------------------------------------------------

/** Deze commando's verplaatsen alleen de keuze in een lijst; in Ctrl+K hebben ze geen zin. */
const NIET_IN_PALET = new Set(["lijst.volgende", "lijst.vorige", "lijst.openen", "hulp.palet"]);

/**
 * De acties van dit scherm (NAV-4): commando's waar het scherm nu een eigen uitvoering voor heeft, in de volgorde van
 * het register. `heeft` is `heeftUitvoering` uit src/components/Toetsen.tsx; hier los meegegeven zodat het puur blijft.
 */
export function actiesHier(heeft: (id: string) => boolean, lijst: readonly Commando[] = COMMANDOS): Commando[] {
  return lijst.filter((c) => !NIET_IN_PALET.has(c.id) && heeft(c.id));
}

/** De commando's die altijd in Ctrl+K staan (`palet: true`), per groep in de volgorde van het register. */
export function paletCommandos(lijst: readonly Commando[] = COMMANDOS, beheerder = false): Commando[] {
  return lijst.filter((c) => c.palet && (!c.beheer || beheerder) && !NIET_IN_PALET.has(c.id));
}

/**
 * Commando's die bij de zoekvraag passen (NAV-3): elk woord staat in het label of in een synoniem, zonder hoofdletters
 * of accenten. Wat met de zoekvraag begint, staat bovenaan; daarna de volgorde van de lijst.
 */
export function zoekCommandos(lijst: readonly Commando[], query: string): Commando[] {
  const q = fold(query.trim());
  const words = q.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  // Eerst een label dat met de vraag begint, dan een synoniem, dan een woord dat ermee begint.
  const rank = (c: Commando) => {
    const label = fold(t(c.label));
    const namen = [label, ...(c.synoniemen ?? []).map(fold)];
    if (label.startsWith(q)) return 0;
    if (namen.some((n) => n.startsWith(q))) return 1;
    if (namen.some((n) => n.split(/[\s&-]+/).some((w) => w.startsWith(words[0])))) return 2;
    return 3;
  };
  return lijst
    .map((c, i) => ({ c, i, tekst: [t(c.label), ...(c.synoniemen ?? [])].map(fold).join(" ") }))
    .filter(({ tekst }) => words.every((w) => tekst.includes(w)))
    .map((x) => ({ ...x, r: rank(x.c) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ c }) => c);
}
