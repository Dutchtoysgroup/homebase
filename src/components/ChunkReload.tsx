"use client";

import { useEffect } from "react";

/**
 * Na een uitrol bestaan de JavaScript-bestanden van de vorige versie niet meer. Een tabblad dat nog open stond,
 * vraagt ze toch op en loopt vast op "This page couldn't load". Dan één keer zelf herladen: de nieuwe versie
 * laadt gewoon. De vlag in sessionStorage voorkomt een herlaadlus als er echt iets stuk is.
 */
const KEY = "hb-chunk-reload";

function isChunkError(reason: unknown): boolean {
  const e = reason as { name?: string; message?: string } | null;
  return !!e && (e.name === "ChunkLoadError" || /Failed to load chunk|Loading chunk [\w-]+ failed/.test(e.message ?? ""));
}

export function ChunkReload() {
  useEffect(() => {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    const reload = (reason: unknown) => {
      if (!isChunkError(reason)) return;
      if (Date.now() - last < 30_000) return; // net al herladen: niet nog eens
      sessionStorage.setItem(KEY, String(Date.now()));
      window.location.reload();
    };
    const onError = (e: ErrorEvent) => reload(e.error ?? { message: e.message });
    const onRejection = (e: PromiseRejectionEvent) => reload(e.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
