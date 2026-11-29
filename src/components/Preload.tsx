"use client";

import { useEffect } from "react";

/**
 * Laadt de editor alvast als de browser niets te doen heeft, zodat de volgende pagina zonder wachten opent.
 * Niet bij een trage of databesparende verbinding.
 */
export function PreloadEditor() {
  useEffect(() => {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (conn?.saveData || conn?.effectiveType === "2g" || conn?.effectiveType === "slow-2g") return;
    const load = () => void import("@/components/editor/PageEditor");
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(load, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const t = setTimeout(load, 2500);
    return () => clearTimeout(t);
  }, []);
  return null;
}
