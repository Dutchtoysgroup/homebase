"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { bewaarHoogte, leesHoogte } from "@/lib/hoogte";

/** Zo lang na het laden houden we de ruimte nog vast: de blokken erin vullen zich dan pas. */
const NA_KLAAR = 2500;
const BEWAAR_NA = 500;

/**
 * Houd de hoogte van de vorige keer vrij tot de inhoud er staat, en onthoud de nieuwe. `kader` krijgt de ruimte, aan
 * `inhoud` meten we. De maat gaat rechtstreeks op het element: zo staat hij er vóór de eerste keer tekenen.
 */
export function useHoogte(id: string, klaar: boolean) {
  const kader = useRef<HTMLDivElement>(null);
  const inhoud = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = kader.current;
    if (!el || !id) return;
    const hoogte = leesHoogte(id, el.clientWidth);
    el.style.minHeight = hoogte ? `${hoogte}px` : "";
  }, [id]);
  useEffect(() => {
    if (!klaar || !id) return;
    let bewaar: ReturnType<typeof setTimeout> | undefined;
    let maten: ResizeObserver | undefined;
    const vrij = setTimeout(() => {
      const el = inhoud.current;
      if (kader.current) kader.current.style.minHeight = "";
      if (!el) return;
      maten = new ResizeObserver(() => {
        clearTimeout(bewaar);
        bewaar = setTimeout(() => bewaarHoogte(id, el.offsetHeight, el.offsetWidth), BEWAAR_NA);
      });
      maten.observe(el);
    }, NA_KLAAR);
    return () => {
      clearTimeout(vrij);
      clearTimeout(bewaar);
      maten?.disconnect();
    };
  }, [id, klaar]);
  return { kader, inhoud };
}
