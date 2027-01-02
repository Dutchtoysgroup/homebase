"use client";

import { useEffect } from "react";
import { desktopVersionFromUA } from "@/lib/desktop-client";

/**
 * In de desktop-app: markeert de pagina (html[data-desktop="darwin"|"win32"]), zodat de opmaak ruimte maakt voor de
 * vensterknoppen op macOS en het bovenste stuk als sleepbalk werkt. In de browser doet dit niets.
 */
export function DesktopShell() {
  useEffect(() => {
    const v = desktopVersionFromUA();
    if (!v) return;
    const platform = navigator.userAgent.match(/Homebase(?:Desktop|Blood)\/[\d.]+ \((\w+)\)/)?.[1] ?? "";
    document.documentElement.dataset.desktop = platform || "app";
  }, []);
  return null;
}
