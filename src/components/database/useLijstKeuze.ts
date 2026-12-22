"use client";

import { useState, type KeyboardEvent } from "react";
import { lijstStap } from "@/lib/raster-toetsen";

/**
 * Pijltjes en Enter in een zoekveld boven een keuzelijst (BO-6), naar het voorbeeld van `RelationPicker`: de focus
 * blijft in het zoekveld (typen zoekt), ↑ en ↓ markeren een regel (`aria-activedescendant`), Enter kiest hem.
 *
 * De markering verschijnt pas na een pijltje, zodat het venster er met de muis precies zo uitziet als altijd. Enter
 * zonder pijltje kiest de eerste regel, maar alleen als je iets zocht: een tweede Enter op een net geopend venster mag
 * niemand toewijzen.
 */
export function useLijstKeuze(lengte: number, idVan: (i: number) => string) {
  const [actief, setActief] = useState(0);
  const [metPijl, setMetPijl] = useState(false);
  const nu = Math.max(0, Math.min(actief, lengte - 1));
  return {
    /** Opnieuw bovenaan beginnen (na typen in het zoekveld); `ookMarkering` bij sluiten, zodat de muis niets ziet. */
    reset: (ookMarkering = false) => {
      setActief(0);
      if (ookMarkering) setMetPijl(false);
    },
    /** Is regel `i` gemarkeerd? (Alleen na een pijltje.) */
    gemarkeerd: (i: number) => metPijl && i === nu,
    /** De muis boven een regel: na een pijltje gaat de markering mee, zodat er nooit twee regels oplichten. */
    hover: (i: number) => metPijl && setActief(i),
    /** Voor het zoekveld. */
    veld: {
      "aria-activedescendant": metPijl && lengte > 0 ? idVan(nu) : undefined,
    },
    /** Voor onKeyDown van het zoekveld; `kies` krijgt de gekozen regel. Geeft true als de toets is afgehandeld. */
    onKeyDown: (e: KeyboardEvent, kies: (i: number) => void, gezocht = true): boolean => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const volgende = lijstStap(metPijl ? nu : -1, lengte, e.key);
        if (volgende !== null) setActief(volgende);
        setMetPijl(true);
        return true;
      }
      if (e.key === "Enter" && lengte > 0) {
        e.preventDefault();
        if (!metPijl && !gezocht) return true;
        kies(nu);
        return true;
      }
      return false;
    },
  };
}
