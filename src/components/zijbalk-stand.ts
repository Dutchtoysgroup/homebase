"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { writeUiCookie } from "@/lib/ui-prefs";
import { ZIJBALK_COOKIE, leesZijbalk, schrijfZijbalk, staatOpen, uitOudeOpslag, zetOpen, type SoortRegel, type ZijbalkStand } from "@/lib/zijbalk-stand";

/**
 * De browserkant van de zijbalkstand (NAV-9): één opslag voor de bordenlijst, de paginabomen en de teams. De server
 * leest dezelfde cookie en geeft hem mee (`begin`), dus na het laden verspringt er niets.
 */

const luisteraars = new Set<() => void>();
let nu: string | null = null;

function uitCookie(): string | null {
  const deel = document.cookie.split("; ").find((c) => c.startsWith(`${ZIJBALK_COOKIE}=`));
  return deel ? deel.slice(ZIJBALK_COOKIE.length + 1) : null;
}

const lees = () => (nu ??= uitCookie() ?? "");

/** Eerst opnieuw uit de cookie: een ander tabblad kan intussen iets hebben open- of dichtgeklapt. */
export function wijzigZijbalk(wijziging: (s: ZijbalkStand) => ZijbalkStand) {
  nu = schrijfZijbalk(wijziging(leesZijbalk(uitCookie() ?? nu)));
  writeUiCookie(ZIJBALK_COOKIE, nu);
  for (const l of luisteraars) l();
}

function volg(l: () => void) {
  luisteraars.add(l);
  if (luisteraars.size === 1 && uitCookie() === null) {
    try {
      const oud = uitOudeOpslag(localStorage.getItem("homebase:bordenlijst"), localStorage.getItem("homebase:open"));
      if (oud) wijzigZijbalk(() => oud);
    } catch {
      /* geen opslag: de standaard */
    }
  }
  return () => {
    luisteraars.delete(l);
  };
}

export function useZijbalkStand(begin: string): ZijbalkStand {
  const raw = useSyncExternalStore(volg, lees, () => begin);
  return useMemo(() => leesZijbalk(raw), [raw]);
}

/**
 * Open en dicht voor een boom. Wat boven de open pagina ligt (`boven`), staat vanzelf open, ook als je het eerder
 * dichtklapte; op die pagina kun je het daarna gewoon weer dichtdoen. `onthoud`: de mappen boven een bord blijven ook
 * open als je weer weggaat.
 */
export function useOpenDicht(stand: ZijbalkStand, boven: ReadonlySet<string>, actief: string | null, onthoud: (id: string) => boolean) {
  const [weerDicht, setWeerDicht] = useState<{ voor: string | null; ids: string[] }>({ voor: null, ids: [] });
  const isOpen = useCallback(
    (id: string, soort: SoortRegel) => (boven.has(id) && !(weerDicht.voor === actief && weerDicht.ids.includes(id))) || staatOpen(stand, id, soort),
    [boven, weerDicht, actief, stand],
  );
  const zet = useCallback(
    (id: string, soort: SoortRegel, open: boolean) => {
      setWeerDicht((v) => {
        const ids = (v.voor === actief ? v.ids : []).filter((x) => x !== id);
        return { voor: actief, ids: open ? ids : [...ids, id] };
      });
      wijzigZijbalk((s) => zetOpen(s, id, soort, open));
    },
    [actief],
  );
  const vast = [...boven].filter(onthoud).join(" ");
  useEffect(() => {
    const ids = vast.split(" ").filter((id) => id && !staatOpen(leesZijbalk(lees()), id, "map"));
    if (ids.length) wijzigZijbalk((s) => ids.reduce((x, id) => zetOpen(x, id, "map", true), s));
  }, [vast, actief]);
  return { isOpen, zet };
}
