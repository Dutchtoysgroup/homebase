import "server-only";
import { pgClient } from "@/db";

/**
 * Live borden (R5). Een trigger op `pages` roept bij elke echte wijziging `pg_notify('homebase_db', <databaseId>)`
 * aan (migratie 0032). Dit proces luistert daar met één verbinding naar en geeft het door aan de open schermen
 * (src/app/api/live/route.ts). Via de database, dus ook als de app op meer servers draait.
 *
 * Er gaat alleen een id mee, geen inhoud: het scherm haalt zelf op wat er veranderde, met de gewone rechtencontrole.
 */
// Een koppeling wijzigt niet de rijen van het doelbord. Houd het seintje daarvoor apart.
export const placementChannel = (boardId: string) => `placements:${boardId}`;
type Listener = (databaseId: string) => void;

interface LiveState {
  listeners: Map<string, Set<Listener>>;
  started: Promise<unknown> | null;
}

// Eén per proces, ook bij hot reload in development.
const g = globalThis as unknown as { homebaseLive?: LiveState };
const state: LiveState = (g.homebaseLive ??= { listeners: new Map(), started: null });

function start() {
  state.started ??= pgClient
    .listen("homebase_db", (databaseId) => {
      for (const fn of state.listeners.get(databaseId) ?? []) {
        try {
          fn(databaseId);
        } catch {
          // Een kapotte verbinding van één scherm mag de rest niet stoppen.
        }
      }
    })
    .catch((e) => {
      state.started = null; // volgende aanmelding probeert het opnieuw
      throw e;
    });
  return state.started;
}

/** Aanmelden voor wijzigingen in deze databases. Geeft een functie terug om je weer af te melden. */
export async function subscribeDatabases(ids: string[], fn: Listener): Promise<() => void> {
  for (const id of ids) {
    let set = state.listeners.get(id);
    if (!set) state.listeners.set(id, (set = new Set()));
    set.add(fn);
  }
  const off = () => {
    for (const id of ids) {
      const set = state.listeners.get(id);
      set?.delete(fn);
      if (set && !set.size) state.listeners.delete(id);
    }
  };
  try {
    await start();
  } catch (e) {
    off();
    throw e;
  }
  return off;
}

/** Hoeveel schermen er nu meeluisteren (voor tests en de systeemstatus). */
export const liveListenerCount = () => [...state.listeners].reduce((n, [id, listeners]) =>
  id.startsWith("placements:") ? n : n + listeners.size, 0);
