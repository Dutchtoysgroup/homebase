"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { desktop } from "@/lib/desktop-client";
import { desktopMenuCommandos, isMenuToets } from "@/lib/desktop-menu";
import { opMac, voerUit } from "./Toetsen";

/**
 * De brug tussen het commandoregister en het menu van de desktop-app (batch 4, besluit 48). Eén keer in de werkplek
 * (layout); tekent niets.
 *
 * - Bij het laden gaat de lijst met commando's voor het menu naar de app (`setCommands`): het Ga-menu en
 *   "Sneltoetsen…" in Help komen dan uit het register, met de namen via t().
 * - Kiest iemand een menu-item, dan vraagt de app de web-app het uit te voeren (`onCommand`), met `voerUit` uit
 *   Toetsen.tsx: navigeren binnen de pagina, of het ?-overzicht openen. Geeft dat false, dan valt de app terug op de
 *   oude navigatie (het venster laadt het pad).
 * - Dubbel-filter (zoals Bewerk › Herstel in batch 3): op Windows en Linux komt een sneltoets van het menu ook als
 *   toetsaanslag bij de pagina aan. Heeft de pagina die aanslag zelf al afgehandeld, dan doet het menu niets meer.
 * - Een oude app zonder `setCommands` of `onCommand`: niets; die houdt zijn eigen menu.
 */

/** Hoe lang na een toetsaanslag een verzoek uit het menu nog dezelfde aanslag is. */
const ECHO_MS = 700;

export function DesktopCommandos() {
  const router = useRouter();

  // The Blood menus and same-origin frame reuse Next navigation and the existing
  // workspace state instead of downloading and hydrating another document.
  useEffect(() => {
    const navigate = (event: Event) => {
      const path: unknown = (event as CustomEvent).detail;
      if (typeof path !== "string" || !/^\/[a-z-]+$/.test(path)) return;
      event.preventDefault();
      router.push(path);
    };
    window.addEventListener("homebase:blood-go", navigate);
    return () => window.removeEventListener("homebase:blood-go", navigate);
  }, [router]);

  useEffect(() => {
    const d = desktop();
    if (!d?.setCommands && !d?.onCommand) return;
    const lijst = desktopMenuCommandos();
    d.setCommands?.(lijst);

    // Eerst (capture) de laatste aanslag met Ctrl, Cmd of Alt onthouden; of de pagina hem afhandelde, lezen we pas
    // als het menu erom vraagt (dan is `defaultPrevented` af).
    let laatste: { at: number; e: KeyboardEvent } | null = null;
    const noteer = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) laatste = { at: Date.now(), e };
    };
    window.addEventListener("keydown", noteer, true);

    const stop = d.onCommand?.((id) => {
      const acc = lijst.find((c) => c.id === id)?.accelerator;
      if (acc && laatste && Date.now() - laatste.at < ECHO_MS && laatste.e.defaultPrevented && isMenuToets(acc, laatste.e, opMac())) return true;
      return voerUit(id, (href) => router.push(href));
    });
    return () => {
      window.removeEventListener("keydown", noteer, true);
      stop?.();
    };
  }, [router]);

  return null;
}
