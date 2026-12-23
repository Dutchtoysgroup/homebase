/**
 * De zijbalk per team kort houden, ook met twintig borden en pagina's in een team. Bovenaan staan je favorieten, dan
 * wat je het laatst opende, en de rest zit achter één regel ("Nog 15"). Een klein team staat er gewoon helemaal.
 *
 * De volgorde volgt nooit je gebruik: dat bepaalt alleen wát er staat, niet waar. Pure functies, voor de zijbalk en de
 * tests.
 */

/** Tot en met zoveel regels staat een team er helemaal. */
export const ALLES_TOT = 8;
/** Anders zoveel regels (favorieten tellen mee, maar vallen er nooit uit). */
export const TOON = 7;

interface Regel {
  id: string;
  parentId: string | null;
}

export interface Gebruik {
  /** Je favorieten, in de volgorde waarin je ze koos. */
  favorieten: readonly string[];
  /** Wat je opende, het laatste eerst. */
  bezocht: readonly string[];
  /** Wat er al stond en wat je sinds het laden opende: blijft staan, zodat er niets verdwijnt terwijl je werkt. */
  open: readonly string[];
}

export interface Verdeling<T> {
  /** Wat er staat: favorieten eerst, dan de rest in de volgorde van de boom. Met alles wat eronder hangt. */
  boven: T[];
  /** Wat achter "Nog …" zit, in de volgorde van de boom. */
  rest: T[];
  /** Zoveel regels zitten er achter "Nog …" (zonder wat eronder hangt). */
  aantal: number;
}

/** De bovenste regel waar iets onder hangt. */
function wortels<T extends Regel>(items: readonly T[]) {
  const byId = new Map(items.map((i) => [i.id, i]));
  return (id: string): string | null => {
    let nu = byId.get(id);
    const gezien = new Set<string>();
    while (nu?.parentId && byId.has(nu.parentId) && !gezien.has(nu.id)) {
      gezien.add(nu.id);
      nu = byId.get(nu.parentId);
    }
    return nu?.id ?? null;
  };
}

export function verdeelTeam<T extends Regel>(boom: readonly T[], g: Gebruik): Verdeling<T> {
  const ids = new Set(boom.map((i) => i.id));
  const favorieten = g.favorieten.filter((id) => ids.has(id));
  const fav = new Set(favorieten);
  // Een favoriet staat bovenaan, ook als hij op een andere pagina hoort: zo staat hij er maar één keer.
  const los = boom.map((i) => (fav.has(i.id) && i.parentId ? { ...i, parentId: null } : i));
  const wortel = wortels(los);
  const top = los.filter((i) => wortel(i.id) === i.id);
  const byId = new Map(los.map((i) => [i.id, i]));
  const vooraan = favorieten.map((id) => byId.get(id)!);
  const overig = top.filter((i) => !fav.has(i.id));

  const kies = new Set<string>();
  if (top.length > ALLES_TOT) {
    const plek = TOON - favorieten.length;
    for (const id of [...g.bezocht, ...overig.map((i) => i.id)]) {
      if (kies.size >= plek) break;
      const w = wortel(id);
      if (w && !fav.has(w)) kies.add(w);
    }
    // Erbij, niet in plaats van: wat er stond, blijft staan.
    for (const id of g.open) {
      const w = wortel(id);
      if (w && !fav.has(w)) kies.add(w);
    }
  }
  // "Nog 1" kost evenveel plek als de regel zelf.
  const alles = top.length <= ALLES_TOT || overig.length - kies.size < 2;
  const inBeeld = (id: string) => alles || fav.has(id) || kies.has(id);
  const rest = los.filter((i) => !inBeeld(wortel(i.id)!));
  return {
    boven: [...vooraan, ...los.filter((i) => !fav.has(i.id) && inBeeld(wortel(i.id)!))],
    rest,
    aantal: alles ? 0 : overig.length - kies.size,
  };
}

export interface TeamVerdeling<T> {
  boven: T[];
  rest: T[];
}

/** Vastgezette teams eerst; de andere achter "Nog 4 teams". Zette je niets vast, dan staan ze er allemaal. */
export function verdeelTeams<T extends { id: string }>(teams: readonly T[], vast: readonly string[], open: readonly string[]): TeamVerdeling<T> {
  const byId = new Map(teams.map((s) => [s.id, s]));
  const eerst = vast.flatMap((id) => byId.get(id) ?? []);
  if (!eerst.length) return { boven: [...teams], rest: [] };
  const overig = teams.filter((s) => !vast.includes(s.id));
  const rest = overig.filter((s) => !open.includes(s.id));
  if (rest.length < 2) return { boven: [...eerst, ...overig], rest: [] };
  return { boven: [...eerst, ...overig.filter((s) => open.includes(s.id))], rest };
}
