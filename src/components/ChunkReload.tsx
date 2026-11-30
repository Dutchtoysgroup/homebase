"use client";

import { useEffect } from "react";
import { clientDeploymentId, isNewVersionError, reloadForNewVersion } from "@/lib/new-version";

/**
 * Na een uitrol bestaan de JavaScript-bestanden en serveracties van de vorige versie niet meer. Een tabblad of de
 * desktop-app die nog open stond, loopt daar dan op vast ("This page couldn't load", of klikken doet niets). Dan één
 * keer zelf herladen: de nieuwe versie laadt gewoon.
 *
 * Daarnaast kijkt dit onderdeel af en toe (en zodra het venster weer in beeld komt) of de server een nieuwere versie
 * draait. Zo merkt ook een venster dat lang openstond het, nog vóór de eerste klik die zou mislukken.
 */
function isChunkError(reason: unknown): boolean {
  const e = reason as { name?: string; message?: string } | null;
  return !!e && (e.name === "ChunkLoadError" || /Failed to load chunk|Loading chunk [\w-]+ failed/.test(e.message ?? ""));
}

const CHECK_MS = 5 * 60 * 1000;

export function ChunkReload() {
  useEffect(() => {
    const onReason = (reason: unknown) => {
      if (isChunkError(reason) || isNewVersionError(reason)) reloadForNewVersion();
    };
    const onError = (e: ErrorEvent) => onReason(e.error ?? { message: e.message });
    const onRejection = (e: PromiseRejectionEvent) => onReason(e.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    // Versie van de server vergelijken met die van dit venster.
    const mine = clientDeploymentId();
    let last = 0;
    const check = async () => {
      if (!mine || document.visibilityState !== "visible" || Date.now() - last < 60_000) return;
      last = Date.now();
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const { deploymentId } = (await res.json()) as { deploymentId: string | null };
        if (deploymentId && deploymentId !== mine) reloadForNewVersion();
      } catch {
        /* geen verbinding: later opnieuw */
      }
    };
    const t = setInterval(check, CHECK_MS);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      clearInterval(t);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);
  return null;
}
