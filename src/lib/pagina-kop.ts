"use client";

/**
 * De titel en het icoon boven een pagina bijwerken vanuit de editor (een sjabloon). Die drie staan los van elkaar op de
 * pagina, dus het gaat via een event, net als in editor-focus.ts. Opslaan doet wie het event stuurt.
 */
const EVENT = "homebase:pagina-kop";

export interface Kop {
  pageId: string;
  titel?: string;
  icoon?: string | null;
  /** Zet de cursor achter de titel, om verder te typen. */
  cursor?: boolean;
}

export const toonKop = (kop: Kop) => void window.dispatchEvent(new CustomEvent<Kop>(EVENT, { detail: kop }));

export function onKop(pageId: string, doe: (kop: Kop) => void) {
  const luister = (e: Event) => {
    const kop = (e as CustomEvent<Kop>).detail;
    if (kop.pageId === pageId) doe(kop);
  };
  window.addEventListener(EVENT, luister);
  return () => window.removeEventListener(EVENT, luister);
}
