"use client";

import { useEffect } from "react";
import { isNewVersionError, reloadForNewVersion } from "@/lib/new-version";

/** Laatste vangnet als zelfs de basisopmaak niet laadt. Eigen html en body, dus zonder de stijl van de app. */
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  // Na een uitrol: de nieuwe versie laden in plaats van dit scherm te tonen.
  useEffect(() => {
    if (isNewVersionError(error)) reloadForNewVersion();
  }, [error]);
  return (
    <html lang="nl">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0, background: "#16191a", color: "#eee" }}>
        <div style={{ textAlign: "center", maxWidth: 360, padding: 24 }}>
          <h1 style={{ fontSize: 22 }}>Homebase laadt niet</h1>
          <p style={{ opacity: 0.75 }}>Er ging iets mis. Probeer het opnieuw.</p>
          <button type="button" onClick={reset} style={{ padding: "8px 16px", borderRadius: 8, border: 0, cursor: "pointer" }}>Opnieuw proberen</button>
        </div>
      </body>
    </html>
  );
}
