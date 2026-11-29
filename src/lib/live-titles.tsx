"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * Titels die je nu aan het typen bent, voor alles wat dezelfde pagina toont (zijbalk, kruimelpad, favorieten,
 * tabtitel). Zo verandert de naam overal terwijl je typt, niet pas na het opslaan en verversen.
 */
const titles = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;

export function publishTitle(id: string, title: string) {
  titles.set(id, title);
  version++;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Geeft een functie die de actuele titel van een pagina teruggeeft (of de meegegeven titel). */
export function useLiveTitles() {
  useSyncExternalStore(subscribe, () => version, () => 0);
  return (id: string, fallback: string) => titles.get(id) ?? fallback;
}

/** Eén titel als tekst, live. */
export function LiveTitle({ id, initial }: { id: string; initial: string }) {
  const get = useLiveTitles();
  return <>{get(id, initial) || "Naamloos"}</>;
}

/** Houdt de tabtitel gelijk met de paginatitel terwijl je typt. */
export function useDocumentTitle(id: string, initial: string) {
  const [, force] = useState(0);
  useEffect(() => subscribe(() => force((n) => n + 1)), []);
  const t = titles.get(id) ?? initial;
  useEffect(() => {
    document.title = `${t || "Naamloos"} · Homebase`;
  }, [t]);
}
