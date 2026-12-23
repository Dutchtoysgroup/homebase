"use client";

import { useRef, type ReactNode } from "react";
import { useCommando, useToetsScope } from "./Toetsen";
import { inVenster, opRegelZelf, useLijstFocus } from "./useLijstFocus";

const rijId = (el: HTMLElement) => el.dataset.rij;
const RIJ = "[data-rij]";

/**
 * Dezelfde lijsttoetsen als in Mijn werk en de Inbox (j/k, pijltjes, Enter en /), voor schermen die verder op de
 * server getekend worden: Zoeken, Archief en Prullenbak. Een regel herken je aan `data-rij`; Enter volgt de regel zelf
 * als dat een link is, en anders de link met `data-open` erin. Heeft een regel geen link (een team in de prullenbak),
 * dan gaat de focus naar zijn knop: Enter doet dus nooit ongevraagd iets anders dan openen.
 */
export function LijstToetsen({ zoek, children }: { /** Selector van het zoekveld van dit scherm. */ zoek?: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const lijst = useLijstFocus({ root, rij: RIJ, id: rijId });
  const veld = () => (zoek ? root.current?.querySelector<HTMLInputElement>(zoek) ?? null : null);
  useToetsScope("lijst");
  useCommando("lijst.volgende", (e) => !inVenster(e) && lijst.stap(1));
  useCommando("lijst.vorige", (e) => !inVenster(e) && lijst.stap(-1));
  useCommando(
    "lijst.openen",
    (e) => {
      const rij = lijst.rijMetFocus();
      if (!rij || inVenster(e) || !opRegelZelf(e, rij)) return false;
      const link = rij.matches("a[href]") ? rij : rij.querySelector<HTMLElement>("[data-open]");
      if (link) link.click();
      else rij.querySelector<HTMLElement>("button")?.focus();
    },
    { kan: () => Boolean(lijst.rijMetFocus()) },
  );
  useCommando(
    "lijst.zoeken",
    (e) => {
      const v = veld();
      if (!v || inVenster(e)) return false;
      v.focus();
      v.select();
    },
    { enabled: Boolean(zoek) },
  );
  return (
    <div
      ref={root}
      className="lijst-toetsen"
      onKeyDown={(e) => {
        // Vanuit het zoekveld met pijltje omlaag naar de resultaten; daar werken j en k.
        if (e.key !== "ArrowDown" || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (e.target === veld() && lijst.naarLijst()) e.preventDefault();
      }}
    >
      {children}
    </div>
  );
}
