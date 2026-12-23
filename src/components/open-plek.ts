"use client";

import { useEffect } from "react";
import type { Open } from "@/lib/blad-model";

/**
 * Welk bord, welk item en welke lijst er nu open staan, voor "+" op de telefoon: wat je vastlegt, landt waar je bent.
 * Een scherm meldt zich met `useOpenPlek`; het blad leest de laatste stand als het opengaat.
 */
type Soort = keyof Open;
type Melding = { soort: Soort; plek: NonNullable<Open[Soort]>; ververs?: () => void };
const meldingen: Melding[] = [];

/** `ververs`: het scherm opnieuw laten laden nadat er iets bij kwam, als het niet zelf luistert. */
export function useOpenPlek<S extends Soort>(soort: S, plek: Open[S], ververs?: () => void) {
  const sleutel = plek ? JSON.stringify(plek) : null;
  useEffect(() => {
    if (!sleutel) return;
    const m: Melding = { soort, plek: JSON.parse(sleutel), ververs };
    meldingen.push(m);
    return () => void meldingen.splice(meldingen.indexOf(m), 1);
  }, [soort, sleutel, ververs]);
}

/** Een item op zijn eigen pagina (de pagina zelf komt van de server). */
export function OpenItemPlek({ id, naam }: { id: string; naam: string }) {
  useOpenPlek("item", { id, naam });
  return null;
}

export function openPlek(): { open: Open; ververs: () => void } {
  const open: Open = {};
  for (const m of meldingen) Object.assign(open, { [m.soort]: m.plek });
  return { open, ververs: () => meldingen.forEach((m) => m.ververs?.()) };
}
