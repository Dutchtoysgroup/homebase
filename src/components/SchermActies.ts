"use client";

import { useEffect, useRef } from "react";
import { meldSchermAan, type SchermActies } from "@/lib/scherm-context";

/** Een scherm vertelt Ctrl+K wat er hier kan (src/lib/scherm-context.ts). Pas uitgerekend als het palet opengaat. */
export function useSchermActies(maak: (focus: HTMLElement | null) => SchermActies | null, aan = true) {
  const laatste = useRef(maak);
  useEffect(() => { laatste.current = maak; });
  useEffect(() => (aan ? meldSchermAan((focus) => laatste.current(focus)) : undefined), [aan]);
}
