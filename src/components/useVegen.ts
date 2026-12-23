"use client";

import { useEffect, useRef, type RefObject } from "react";
import { veegOmgedraaid } from "@/lib/ui-prefs";
import { betekenis, gebaar, langeVeeg, magBeginnen, OPEN, uitkomst, type Richting } from "@/lib/vegen-model";

export type Veegactie = { label: string; run: () => void };
const LANG_DRUKKEN = 500;

/** Het menu van een regel: een knop in de regel, of met "contextmenu" hetzelfde menu als de rechtermuisknop. */
function openMenu(rij: HTMLElement, menu: string, x: number, y: number) {
  if (menu === "contextmenu") (rij.querySelector("[data-note]") ?? rij).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y }));
  else rij.querySelector<HTMLElement>(menu)?.click();
}

/**
 * Alleen lang drukken, voor bordtabellen (besluit 32): daar blijft vegen van de tabel zelf. Het menu van de regel gaat
 * open, zodat de knop ⋯ op een smal scherm de naam niet hoeft in te korten.
 */
export function useLangDrukken(lijst: RefObject<HTMLElement | null>, rij: string, menu: string, /** Staat de lijst er al (na het laden)? */ klaar = true) {
  useEffect(() => {
    const el = lijst.current;
    if (!el || !window.matchMedia("(pointer: coarse)").matches) return;
    let druk: ReturnType<typeof setTimeout> | undefined;
    let x0 = 0, y0 = 0, open = false;
    const stop = () => clearTimeout(druk);
    const start = (e: TouchEvent) => {
      stop();
      open = false;
      const doel = e.target as HTMLElement;
      const r = doel.closest<HTMLElement>(rij);
      if (!r || e.touches.length !== 1 || doel.closest("input, textarea, select")) return;
      [x0, y0] = [e.touches[0]!.clientX, e.touches[0]!.clientY];
      druk = setTimeout(() => {
        if (!r.isConnected || !r.querySelector(menu)) return;
        open = true;
        navigator.vibrate?.(10);
        openMenu(r, menu, x0, y0);
      }, LANG_DRUKKEN);
    };
    const beweeg = (e: TouchEvent) => {
      const p = e.touches[0]!;
      if (Math.hypot(p.clientX - x0, p.clientY - y0) > 10) stop();
    };
    // De tik die de browser na het loslaten nabootst, zou het menu meteen weer sluiten.
    const los = (e: TouchEvent) => {
      stop();
      if (open && e.cancelable) e.preventDefault();
    };
    const context = (e: Event) => {
      if ((e.target as HTMLElement).closest(rij)) e.preventDefault();
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", beweeg, { passive: true });
    el.addEventListener("touchend", los);
    el.addEventListener("touchcancel", stop);
    el.addEventListener("contextmenu", context);
    return () => {
      stop();
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", beweeg);
      el.removeEventListener("touchend", los);
      el.removeEventListener("touchcancel", stop);
      el.removeEventListener("contextmenu", context);
    };
  }, [lijst, rij, menu, klaar]);
}

/**
 * Eén veegtaal voor alle lijsten (Labs, `mobiel-duim`): rechts afhandelen, links later. Zet hem op de lijst; de regels
 * herkent hij aan `rij` (een selector) en `actie` zegt per regel wat er kan (niets: dan veert hij terug). Lang drukken
 * opent het menu van de regel (`menu`, een selector in de regel).
 *
 * Vegen is een snelle route naast de knoppen: het vinkje en het menu ⋯ blijven, ook voor schermlezers. Het rekenwerk
 * staat in src/lib/vegen-model.ts, het uiterlijk bij `[data-veeg]` in globals.css. Er komen geen elementen bij: de
 * tekst staat in een pseudo-element, zodat React de regels gewoon kan blijven tekenen.
 */
export function useVegen(lijst: RefObject<HTMLElement | null>, opts: {
  aan: boolean;
  rij: string;
  menu?: string;
  actie: (rij: HTMLElement, richting: Richting) => Veegactie | null;
}) {
  const nu = useRef(opts);
  nu.current = opts;
  const { aan } = opts;
  useEffect(() => {
    const el = lijst.current;
    if (!aan || !el) return;
    let rij: HTMLElement | null = null;
    let x0 = 0, y0 = 0, dx = 0, bezig = false;
    let druk: ReturnType<typeof setTimeout> | undefined;
    let slikKlik = false;
    let naDruk = false;
    let open: { rij: HTMLElement; richting: Richting } | null = null;

    let om = false;
    const actieVan = (r: HTMLElement, richting: Richting) => nu.current.actie(r, betekenis(richting, om));
    const zet = (r: HTMLElement, d: number) => r.style.setProperty("--veeg", `${d}px`);
    const sluit = (r: HTMLElement) => {
      r.dataset.veegLos = "";
      zet(r, 0);
      window.setTimeout(() => {
        if (open?.rij === r || (rij === r && bezig)) return;
        delete r.dataset.veeg;
        delete r.dataset.veegSoort;
        delete r.dataset.veegLos;
        delete r.dataset.veegVer;
        delete r.dataset.veegLabel;
        r.style.removeProperty("--veeg");
      }, 220);
    };
    const sluitOpen = () => {
      if (!open) return;
      const r = open.rij;
      open = null;
      sluit(r);
    };
    const start = (e: TouchEvent) => {
      const doel = e.target as HTMLElement;
      const r = doel.closest<HTMLElement>(nu.current.rij);
      slikKlik = naDruk = false;
      if (open && open.rij !== r) {
        // Tikken naast een open regel sluit hem, en doet verder niets.
        sluitOpen();
        slikKlik = true;
        return;
      }
      if (!r || e.touches.length !== 1 || doel.closest("input, textarea, select")) return;
      const p = e.touches[0]!;
      if (!magBeginnen(p.clientX, window.innerWidth)) return;
      rij = r;
      om = veegOmgedraaid();
      [x0, y0, dx, bezig] = [p.clientX, p.clientY, 0, false];
      clearTimeout(druk);
      const { menu } = nu.current;
      if (menu && !open) druk = setTimeout(() => {
        if (rij !== r || bezig) return;
        rij = null;
        naDruk = true;
        navigator.vibrate?.(10);
        openMenu(r, menu, x0, y0);
      }, LANG_DRUKKEN);
    };
    const beweeg = (e: TouchEvent) => {
      if (!rij) return;
      const p = e.touches[0]!;
      const [ex, ey] = [p.clientX - x0, p.clientY - y0];
      if (!bezig) {
        const g = gebaar(ex, ey);
        if (g) clearTimeout(druk);
        if (g === "scrollen") rij = null;
        if (g !== "vegen" || !rij) return;
        bezig = true;
        delete rij.dataset.veegLos;
      }
      e.preventDefault();
      dx = ex + (open ? (open.richting === "rechts" ? OPEN : -OPEN) : 0);
      const richting: Richting = dx > 0 ? "rechts" : "links";
      const actie = actieVan(rij, richting);
      rij.dataset.veeg = richting;
      rij.dataset.veegSoort = betekenis(richting, om) === "rechts" ? "af" : "later";
      rij.dataset.veegLabel = actie?.label ?? "";
      rij.toggleAttribute("data-veeg-ver", Boolean(actie) && Math.abs(dx) >= langeVeeg(rij.offsetWidth));
      // Kan het hier niet, dan geeft de regel een klein beetje mee.
      zet(rij, actie ? dx : Math.sign(dx) * Math.min(18, Math.abs(dx) / 6));
    };
    const los = (e: TouchEvent) => {
      clearTimeout(druk);
      // Het menu staat net open: de tik die de browser hierna nabootst, zou het meteen weer sluiten.
      if (naDruk && e.cancelable) e.preventDefault();
      const r = rij;
      rij = null;
      if (!r || !bezig) return;
      bezig = false;
      slikKlik = true;
      const richting: Richting = dx > 0 ? "rechts" : "links";
      const actie = e.type === "touchcancel" ? null : actieVan(r, richting);
      const wat = actie ? uitkomst(dx, r.offsetWidth) : "niets";
      open = wat === "tonen" ? { rij: r, richting } : null;
      if (open) {
        r.dataset.veegLos = "";
        zet(r, richting === "rechts" ? OPEN : -OPEN);
        return;
      }
      sluit(r);
      if (wat === "uitvoeren") actie!.run();
    };
    const klik = (e: MouseEvent) => {
      if (slikKlik) {
        // De tik na een veeg is geen klik op de regel; een klik uit code (het menu openen) wel.
        if (!e.isTrusted) return;
        slikKlik = false;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (!open || !open.rij.contains(e.target as Node)) return;
      e.preventDefault();
      e.stopPropagation();
      const { rij: r, richting } = open;
      const kader = el.getBoundingClientRect();
      const opActie = richting === "rechts" ? e.clientX < kader.left + OPEN : e.clientX > kader.right - OPEN;
      const actie = actieVan(r, richting);
      sluitOpen();
      if (opActie) actie?.run();
    };
    // Lang drukken op een link opent anders het menu van de browser.
    const context = (e: Event) => {
      if (!nu.current.menu || !(e.target as HTMLElement).closest(nu.current.rij)) return;
      e.preventDefault();
      // Android meldt lang drukken ook zelf; dan staat het menu er al.
      if (e.isTrusted) e.stopPropagation();
    };
    const scroll = () => sluitOpen();
    const touch = window.matchMedia("(pointer: coarse)").matches;
    if (!touch) return;
    el.dataset.vegen = "";
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", beweeg, { passive: false });
    el.addEventListener("touchend", los);
    el.addEventListener("touchcancel", los);
    el.addEventListener("click", klik, true);
    el.addEventListener("contextmenu", context);
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      clearTimeout(druk);
      delete el.dataset.vegen;
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", beweeg);
      el.removeEventListener("touchend", los);
      el.removeEventListener("touchcancel", los);
      el.removeEventListener("click", klik, true);
      el.removeEventListener("contextmenu", context);
      window.removeEventListener("scroll", scroll);
    };
  }, [aan, lijst]);
}
