"use client";

import { useEffect } from "react";

/** Haalt de Homebase-app naar voren via homebase://open. Daar gaat niets geheims doorheen: de app toont alleen zijn venster. */
export function NaarDeApp({ automatisch }: { automatisch: boolean }) {
  useEffect(() => {
    if (automatisch) window.location.href = "homebase://open";
  }, [automatisch]);
  return (
    <a className="btn primary" href="homebase://open" style={{ width: "100%" }}>
      Naar de Homebase-app
    </a>
  );
}
