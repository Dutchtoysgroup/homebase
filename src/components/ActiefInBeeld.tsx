"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect } from "react";

const useLayout = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Staat de regel van de open pagina buiten beeld, dan schuift alleen de zijbalk ernaartoe (NAV-13). Staat hij al ergens
 * in beeld (als favoriet bijvoorbeeld), dan gebeurt er niets.
 */
export function actiefInBeeld() {
  const balk = document.querySelector<HTMLElement>(".sidebar");
  if (!balk || !balk.offsetParent && getComputedStyle(balk).display === "none") return;
  const vak = balk.getBoundingClientRect();
  const regels = [...balk.querySelectorAll<HTMLElement>('[aria-current="page"]')].map((el) => el.getBoundingClientRect()).filter((r) => r.height > 0);
  if (!regels.length || regels.some((r) => r.top >= vak.top && r.bottom <= vak.bottom)) return;
  const r = regels[0];
  balk.scrollTop += r.top - vak.top - (vak.height - r.height) / 2;
}

export function ActiefInBeeld() {
  const pathname = usePathname();
  useLayout(() => {
    actiefInBeeld();
  }, [pathname]);
  return null;
}
