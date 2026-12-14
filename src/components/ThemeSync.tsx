"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import { appearanceAttributes, appearanceCookie, THEME_COOKIE, type Appearance, type ColorScheme, type Theme } from "@/lib/theme";
import { desktop } from "@/lib/desktop-client";

/** Het uiterlijk op deze pagina zetten en onthouden voor de volgende keer laden. */
export function applyAppearance(a: Appearance) {
  const root = document.documentElement;
  const want = appearanceAttributes(a);
  for (const name of ["data-thema", "data-kleur"] as const) {
    const v = want[name];
    if (v) root.setAttribute(name, v);
    else root.removeAttribute(name);
  }
  document.cookie = `${THEME_COOKIE}=${appearanceCookie(a)}; path=/; max-age=31536000; samesite=lax`;
  // De desktop-app (vanaf 1.63.0) kleurt ook zijn venster, menu's en het scherm "geen verbinding" mee.
  desktop()?.setTheme?.(a.theme);
}

/** De instelling van je account geldt overal: op een nieuw apparaat of na wisselen van account zet dit hem goed. */
export function ThemeSync({ theme, colorScheme }: { theme: Theme; colorScheme: ColorScheme }) {
  useLayoutEffect(() => applyAppearance({ theme, colorScheme }), [theme, colorScheme]);
  return null;
}

const DARK = "(prefers-color-scheme: dark)";
function subscribe(onChange: () => void) {
  const media = window.matchMedia(DARK);
  const observer = new MutationObserver(onChange);
  media.addEventListener("change", onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-thema"] });
  return () => {
    media.removeEventListener("change", onChange);
    observer.disconnect();
  };
}
function isDark() {
  const chosen = document.documentElement.dataset.thema;
  return chosen ? chosen === "donker" : window.matchMedia(DARK).matches;
}

/** Is het scherm nu donker? Voor onderdelen met een eigen thema, zoals de editor. */
export function useIsDark(): boolean {
  return useSyncExternalStore(subscribe, isDark, () => false);
}
