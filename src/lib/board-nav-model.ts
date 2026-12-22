/**
 * De bordenlijst in de zijbalk (zoals de werkruimtes in Monday): per ruimte de borden, en borden die op een pagina
 * staan onder die pagina als map. Alleen pagina's waar (ergens onder) een bord hangt, worden een map; de rest van de
 * paginaboom blijft in de gewone zijbalk. Gearchiveerde borden staan er niet in (die staan op Borden).
 * Pure functies, zodat de zijbalk, de bordwissel in de kop en de tests hetzelfde gebruiken.
 */

export interface NavPage {
  id: string;
  title: string;
  icon: string | null;
  parentId: string | null;
  board: boolean;
  /** Pagina die borden verbindt (dashboard): staat in de lijst zoals een bord, met een eigen icoon. */
  dashboard?: boolean;
  archived?: boolean;
}

/** Staat als eigen regel in de bordenlijst: een bord dat niet gearchiveerd is, of een dashboard. */
const isLeaf = (p: NavPage) => (p.board && !p.archived) || !!p.dashboard;
/** Telt niet als map: borden (ook gearchiveerde) en dashboards. */
const notFolder = (p: NavPage) => p.board || !!p.dashboard;

export type BoardNode =
  | { kind: "board"; id: string; title: string; icon: string | null; dashboard?: boolean }
  | { kind: "folder"; id: string; title: string; icon: string | null; children: BoardNode[] };

/** De boom van borden en mappen, in de volgorde van de paginaboom (de invoer is al op positie gesorteerd). */
export function boardTree(pages: NavPage[]): BoardNode[] {
  const byId = new Map(pages.map((p) => [p.id, p]));
  /** Dichtstbijzijnde voorouder die geen bord is (een bord onder een bord schuift op, zoals in de zijbalk). */
  const folderOf = (p: NavPage): string | null => {
    const seen = new Set<string>();
    let parent = p.parentId ? byId.get(p.parentId) : undefined;
    while (parent && notFolder(parent) && !seen.has(parent.id)) {
      seen.add(parent.id);
      parent = parent.parentId ? byId.get(parent.parentId) : undefined;
    }
    return parent ? parent.id : null;
  };

  // Welke pagina's zijn een map: alle pagina's (geen bord) boven een zichtbaar bord.
  const folders = new Set<string>();
  for (const p of pages) {
    if (!isLeaf(p)) continue;
    const seen = new Set<string>();
    for (let f = folderOf(p); f && !folders.has(f) && !seen.has(f); f = folderOf(byId.get(f)!)) {
      seen.add(f);
      folders.add(f);
    }
  }

  const children = new Map<string | null, BoardNode[]>();
  const nodes = new Map<string, BoardNode>();
  for (const p of pages) {
    const isBoard = isLeaf(p);
    if (!isBoard && !folders.has(p.id)) continue;
    const node: BoardNode = isBoard
      ? { kind: "board", id: p.id, title: p.title, icon: p.icon, ...(p.dashboard && !p.board ? { dashboard: true } : {}) }
      : { kind: "folder", id: p.id, title: p.title, icon: p.icon, children: [] };
    nodes.set(p.id, node);
  }
  for (const p of pages) {
    const node = nodes.get(p.id);
    if (!node) continue;
    const parent = folderOf(p);
    const key = parent && nodes.has(parent) ? parent : null;
    if (key) (nodes.get(key) as Extract<BoardNode, { kind: "folder" }>).children.push(node);
    else children.set(null, [...(children.get(null) ?? []), node]);
  }
  return children.get(null) ?? [];
}

export function countBoards(nodes: BoardNode[]): number {
  return nodes.reduce((n, x) => n + (x.kind === "board" ? 1 : countBoards(x.children)), 0);
}

/** Alleen wat bij de zoekterm past: borden op naam, en een map op naam (dan met alles erin). */
export function filterBoardTree(nodes: BoardNode[], query: string): BoardNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;
  const out: BoardNode[] = [];
  for (const n of nodes) {
    const hit = (n.title || "").toLowerCase().includes(q);
    if (n.kind === "board") {
      if (hit) out.push(n);
    } else if (hit) out.push(n);
    else {
      const kids = filterBoardTree(n.children, q);
      if (kids.length) out.push({ ...n, children: kids });
    }
  }
  return out;
}

/** Plat: elk bord met de mappen erboven (voor de bordwissel en Ctrl+K). */
export function flattenBoards(nodes: BoardNode[], path: string[] = []): { id: string; title: string; icon: string | null; path: string[] }[] {
  return nodes.flatMap((n) =>
    n.kind === "board" ? [{ id: n.id, title: n.title, icon: n.icon, path }] : flattenBoards(n.children, [...path, n.title || "Naamloos"]),
  );
}

/** De mappen boven een bord (om ze open te klappen als je dat bord open hebt). */
export function foldersAbove(nodes: BoardNode[], boardId: string): string[] | null {
  for (const n of nodes) {
    if (n.kind === "board") {
      if (n.id === boardId) return [];
    } else {
      const below = foldersAbove(n.children, boardId);
      if (below) return [n.id, ...below];
    }
  }
  return null;
}

/** Een groep in de bordenlijst: een ruimte, of Gedeeld met mij. */
export interface BoardNavGroup {
  key: string;
  name: string;
  icon: string | null;
  nodes: BoardNode[];
}

/** De groepen voor de zijbalk: gedeelde ruimtes, dan Privé, dan wat los met je gedeeld is (zoals op Borden). */
export function boardNavGroups(input: {
  privateSpace: { id: string; pages: NavPage[] } | null;
  teamSpaces: { id: string; name: string; icon: string | null; pages: NavPage[] }[];
  shared: NavPage[];
}): BoardNavGroup[] {
  const groups: BoardNavGroup[] = [
    ...input.teamSpaces.map((s) => ({ key: s.id, name: s.name, icon: s.icon, nodes: boardTree(s.pages) })),
    ...(input.privateSpace ? [{ key: input.privateSpace.id, name: "Privé", icon: null, nodes: boardTree(input.privateSpace.pages) }] : []),
    {
      key: "gedeeld",
      name: "Gedeeld met mij",
      icon: null,
      nodes: input.shared.filter(isLeaf).map((p) => ({ kind: "board" as const, id: p.id, title: p.title, icon: p.icon, ...(p.dashboard && !p.board ? { dashboard: true } : {}) })),
    },
  ];
  return groups.filter((g) => g.nodes.length > 0);
}

/** Hetzelfde, rechtstreeks uit de gegevens van de zijbalk (getSidebar). */
export function boardNavFromSidebar(data: {
  privateSpace: { space: { id: string }; pages: NavPage[] } | null;
  teamSpaces: { space: { id: string; name: string; icon: string | null }; pages: NavPage[] }[];
  sharedWithMe: NavPage[];
}): BoardNavGroup[] {
  return boardNavGroups({
    privateSpace: data.privateSpace ? { id: data.privateSpace.space.id, pages: data.privateSpace.pages } : null,
    teamSpaces: data.teamSpaces.map((s) => ({ id: s.space.id, name: s.space.name, icon: s.space.icon, pages: s.pages })),
    shared: data.sharedWithMe,
  });
}

/**
 * De boom van één team in de zijbalk per team (besluit 33): eerst de borden in hun mappen, dan de pagina's. Volgorde en
 * mappen blijven die van de paginaboom. Een pagina met borden erop is de map: die staat er dus één keer, met de borden
 * bovenaan en zijn subpagina's eronder. Gearchiveerde borden staan er niet in (die staan op Borden), en wat onder een
 * bord hangt, schuift op naar de pagina erboven.
 */
export function teamBoom<T extends NavPage>(pages: T[]): (T & { map?: boolean })[] {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const ouder = (p: NavPage): string | null => {
    const seen = new Set<string>();
    let parent = p.parentId ? byId.get(p.parentId) : undefined;
    while (parent && notFolder(parent) && !seen.has(parent.id)) {
      seen.add(parent.id);
      parent = parent.parentId ? byId.get(parent.parentId) : undefined;
    }
    return parent && !notFolder(parent) ? parent.id : null;
  };
  const mappen = new Set<string>();
  for (const p of pages) {
    if (!isLeaf(p)) continue;
    for (let m = ouder(p); m && !mappen.has(m); m = ouder(byId.get(m)!)) mappen.add(m);
  }
  const over = pages.filter((p) => isLeaf(p) || !notFolder(p)).map((p) => ({ ...p, parentId: ouder(p), ...(mappen.has(p.id) ? { map: true } : {}) }));
  const eerst = (p: { id: string }) => isLeaf(byId.get(p.id)!) || mappen.has(p.id);
  return [...over.filter(eerst), ...over.filter((p) => !eerst(p))];
}

/** Alleen de borden die bij de zoekterm passen, met de mappen erboven; past een map, dan alles wat erin zit. */
export function zoekInTeamBoom<T extends NavPage & { map?: boolean }>(boom: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return boom;
  const byId = new Map(boom.map((p) => [p.id, p]));
  const boven = (p: T) => {
    const uit: T[] = [];
    for (let m = p.parentId ? byId.get(p.parentId) : undefined; m && !uit.includes(m); m = m.parentId ? byId.get(m.parentId) : undefined) uit.push(m);
    return uit;
  };
  const past = (p: T) => (p.title || "").toLowerCase().includes(q);
  const houd = new Set<string>();
  for (const p of boom) {
    if (!isLeaf(p) || !(past(p) || boven(p).some(past))) continue;
    houd.add(p.id);
    for (const m of boven(p)) houd.add(m.id);
  }
  return boom.filter((p) => houd.has(p.id));
}
