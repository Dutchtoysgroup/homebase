"use client";

import { useEffect, useState, type ComponentType, type ReactNode } from "react";

/** De editor en live blokken bestaan alleen in de browser. Toon ze direct zodra
 * de import klaar is, zonder een tweede wachttijd van Suspense in de editor. */
export function loadInBrowser<P extends object>(load: () => Promise<ComponentType<P>>, fallback: ReactNode = null) {
  return function View(props: P) {
    const [loaded, setLoaded] = useState<{ Component: ComponentType<P> } | { error: unknown } | null>(null);
    useEffect(() => {
      let active = true;
      load().then(
        (Component) => { if (active) setLoaded({ Component }); },
        (error) => { if (active) setLoaded({ error }); },
      );
      return () => { active = false; };
    }, []);
    if (!loaded) return fallback;
    if ("error" in loaded) throw loaded.error;
    return <loaded.Component {...props} />;
  };
}
