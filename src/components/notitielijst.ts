"use client";

import { useSyncExternalStore } from "react";

/**
 * Welke lijst er in Notities open staat, voor de zijbalk (besluit 34): zo is "Gedeeld met mij" gemarkeerd als je daar
 * echt bent, en wisselt een klik erop meteen van lijst als Notities al open staat.
 */

/** Terug naar de lijst waar Notities mee begint. */
export const BEGIN_LIJST = "begin";

let lijst: string | null = null;
let kies: ((key: string) => void) | null = null;
const luisteraars = new Set<() => void>();
const meld = () => {
  for (const l of luisteraars) l();
};

/** Vanuit Notities: dit staat open, en zo wissel je. Geeft de opruimfunctie terug. */
export function meldNotitielijst(key: string, wissel: (key: string) => void): () => void {
  lijst = key;
  kies = wissel;
  meld();
  return () => {
    if (kies !== wissel) return;
    lijst = null;
    kies = null;
    meld();
  };
}

/** Staat Notities open, wissel dan daar van lijst. Zo niet: false, en de link doet zijn werk. */
export function kiesNotitielijst(key: string): boolean {
  if (!kies) return false;
  kies(key);
  return true;
}

export function useNotitielijst(): string | null {
  return useSyncExternalStore(
    (l) => {
      luisteraars.add(l);
      return () => {
        luisteraars.delete(l);
      };
    },
    () => lijst,
    () => null,
  );
}
