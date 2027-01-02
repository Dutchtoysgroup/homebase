"use client";

/**
 * Eén live verbinding per tabblad (R5) voor alle databases die nu open staan (bord, blokken op een pagina, Notities).
 * Komt er een database bij of gaat er een weg, dan wordt de verbinding opnieuw geopend met de nieuwe lijst.
 *
 * Werkt de verbinding niet (geen toegang, server zonder live, een proxy die het blokkeert), dan merkt `useDatabase`
 * dat via `liveConnected(id)` en vraagt het zelf af en toe naar wijzigingen.
 */
type Fn = () => void;

const subs = new Map<string, Set<Fn>>();
const placementSubs = new Map<string, Set<Fn>>();
let source: EventSource | null = null;
let openKey = "";
let reopenTimer: ReturnType<typeof setTimeout> | null = null;
const connected = new Set<string>();
let seenReady = false;
let catchUp = false;
let pauseTimer: ReturnType<typeof setTimeout> | null = null;

// Laat korte wisselingen tussen vensters met rust. Na 15 seconden in de
// achtergrond zijn ook de serverabonnementen en heartbeats niet meer nodig.
function visibility() {
  if (pauseTimer) clearTimeout(pauseTimer);
  pauseTimer = null;
  if (reopenTimer) clearTimeout(reopenTimer);
  reopenTimer = null;
  if (document.visibilityState === "hidden") {
    pauseTimer = setTimeout(() => {
      pauseTimer = null;
      disconnect();
      catchUp = true;
    }, 15_000);
  } else {
    if (source && catchUp && seenReady) {
      catchUp = false;
      notifyAll();
    }
    scheduleOpen();
  }
}

function disconnect() {
  const old = source;
  source = null;
  old?.close();
  connected.clear();
  openKey = "";
  seenReady = false;
}

export const liveConnected = (databaseId: string) => connected.has(databaseId);

function notifyAll() {
  for (const listeners of [subs, placementSubs]) {
    for (const set of listeners.values()) for (const fn of set) fn();
  }
}

function open() {
  reopenTimer = null;
  const ids = [...subs.keys()].sort();
  const key = ids.join(",");
  if (key === openKey && source && source.readyState !== EventSource.CLOSED) return;
  disconnect();
  openKey = key;
  if (!ids.length || typeof EventSource === "undefined") return;
  const es = new EventSource(`/api/live?${ids.map((id) => `db=${id}`).join("&")}`);
  source = es;
  es.addEventListener("ready", (event) => {
    if (source !== es) return;
    // De server kan databases overslaan (rechten of limiet). Houd daarvoor de terugval op pollen aan.
    connected.clear();
    for (const id of (event as MessageEvent<string>).data.split(",")) connected.add(id);
    // Na een onderbreking kan er iets gemist zijn: iedereen haalt even de wijzigingen op.
    if (seenReady || catchUp) {
      catchUp = document.visibilityState === "hidden";
      if (!catchUp) notifyAll();
    }
    seenReady = true;
  });
  for (const [event, listeners] of [["change", subs], ["placements", placementSubs]] as const) {
    es.addEventListener(event, (e) => {
      if (source !== es) return;
      if (document.visibilityState === "hidden") { catchUp = true; return; }
      for (const fn of listeners.get((e as MessageEvent<string>).data) ?? []) fn();
    });
  }
  es.onerror = () => {
    if (source !== es) return;
    connected.clear();
    // Dicht (bijvoorbeeld 401 of 404): de browser probeert het niet zelf opnieuw. Over een minuut nog eens.
    if (es.readyState === EventSource.CLOSED && document.visibilityState !== "hidden") {
      openKey = "";
      reopenTimer ??= setTimeout(open, 60_000);
    }
  };
}

function scheduleOpen() {
  if (reopenTimer) clearTimeout(reopenTimer);
  reopenTimer = null;
  if (!subs.size) {
    document.removeEventListener("visibilitychange", visibility);
    if (pauseTimer) clearTimeout(pauseTimer);
    pauseTimer = null;
    catchUp = false;
    disconnect();
  } else if (document.visibilityState !== "hidden") {
    reopenTimer = setTimeout(open, 50);
  }
}

/** Seintje bij elke wijziging in deze database. Geeft een functie terug om te stoppen. */
export function watchDatabase(databaseId: string, fn: Fn): () => void {
  let set = subs.get(databaseId);
  const isNew = !set;
  if (!set) subs.set(databaseId, (set = new Set()));
  set.add(fn);
  if (isNew) {
    if (subs.size === 1) document.addEventListener("visibilitychange", visibility);
    scheduleOpen();
  }
  return () => {
    const s = subs.get(databaseId);
    s?.delete(fn);
    if (s && !s.size) {
      subs.delete(databaseId);
      scheduleOpen();
    }
  };
}

/** Lift mee op de bestaande verbinding van het bord. */
export function watchPlacements(boardId: string, fn: Fn): () => void {
  let set = placementSubs.get(boardId);
  if (!set) placementSubs.set(boardId, (set = new Set()));
  set.add(fn);
  return () => {
    set.delete(fn);
    if (!set.size) placementSubs.delete(boardId);
  };
}
