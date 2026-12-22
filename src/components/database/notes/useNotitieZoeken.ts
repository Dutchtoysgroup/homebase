"use client";

import { useCallback, useEffect, useState } from "react";
import { searchNotesAction } from "@/app/actions";

const LEEG: Record<string, string> = {};

/**
 * Het zoekveld van Notities: na een korte pauze de hele tekst op de server doorzoeken. Tot het antwoord er is toont het
 * scherm wat het zelf al vindt (titels en voorbeelden) en zegt het nooit "niets gevonden". `hits`: per notitie de zin
 * waarin het staat. De treffers van de vorige vraag blijven niet staan: die horen bij andere woorden.
 */
export function useNotitieZoeken(query: string, aan: boolean) {
  const q = aan ? query.trim() : "";
  const [antwoord, setAntwoord] = useState<{ q: string; hits: Record<string, string>; fout: boolean } | null>(null);
  const [poging, setPoging] = useState(0);
  useEffect(() => {
    if (!q) return;
    let weg = false;
    const timer = setTimeout(() => {
      searchNotesAction(q).then(
        (hits) => !weg && setAntwoord({ q, hits, fout: false }),
        () => !weg && setAntwoord({ q, hits: LEEG, fout: true }),
      );
    }, 180);
    return () => {
      weg = true;
      clearTimeout(timer);
    };
  }, [q, poging]);
  const klaar = antwoord?.q === q;
  const opnieuw = useCallback(() => {
    setAntwoord(null);
    setPoging((n) => n + 1);
  }, []);
  return { q, hits: q && klaar ? antwoord.hits : LEEG, status: !q ? ("leeg" as const) : !klaar ? ("bezig" as const) : antwoord.fout ? ("fout" as const) : ("klaar" as const), opnieuw };
}
