"use client";

import { useEffect, useRef, useState } from "react";

/** Vul het gereserveerde vlak bij naderen of toetsenbordfocus. Eenmaal getoond blijft
 * de inhoud staan, zodat de focus, concepten en versleepte items behouden blijven. */
export function useNearViewport(defer: boolean, rootMargin = "24px 0px") {
  const [ready, setReady] = useState(false);
  const placeholder = useRef<HTMLDivElement>(null);
  const pending = defer && !ready;
  useEffect(() => {
    const el = placeholder.current;
    if (!pending || !el) return;
    if (typeof IntersectionObserver === "undefined") {
      setReady(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setReady(true);
    }, { rootMargin });
    observer.observe(el);
    return () => observer.disconnect();
  }, [pending, rootMargin]);
  return { pending, placeholder, reveal: ready ? undefined : () => setReady(true) };
}
