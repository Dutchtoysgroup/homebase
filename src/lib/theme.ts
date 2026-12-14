/**
 * Uiterlijk (#49): licht of donker, en een kleurschema. De keuze staat bij je account (users.theme en
 * users.color_scheme) en als cookie in de browser, zodat de server de pagina meteen in de goede kleuren stuurt en er
 * niets verspringt. Op <html> staan ze als data-thema en data-kleur; de kleuren zelf staan in globals.css.
 */
export const THEMES = ["systeem", "licht", "donker"] as const;
export type Theme = (typeof THEMES)[number];

/** "groen" is de standaard en de kleuren van altijd: daar hoort geen data-kleur bij. */
export const COLOR_SCHEMES = ["groen", "blauw", "paars", "roze", "oranje", "grijs"] as const;
export type ColorScheme = (typeof COLOR_SCHEMES)[number];

export interface Appearance {
  theme: Theme;
  colorScheme: ColorScheme;
}
export const DEFAULT_APPEARANCE: Appearance = { theme: "systeem", colorScheme: "groen" };

export const THEME_COOKIE = "hb-uiterlijk";

export const parseTheme = (v: unknown): Theme => ((THEMES as readonly unknown[]).includes(v) ? (v as Theme) : DEFAULT_APPEARANCE.theme);
export const parseColorScheme = (v: unknown): ColorScheme => ((COLOR_SCHEMES as readonly unknown[]).includes(v) ? (v as ColorScheme) : DEFAULT_APPEARANCE.colorScheme);

/** De cookiewaarde: "donker.blauw". Onbekend of leeg wordt de standaard. */
export function parseAppearance(cookie: string | null | undefined): Appearance {
  const [theme, colorScheme] = (cookie ?? "").split(".");
  return { theme: parseTheme(theme), colorScheme: parseColorScheme(colorScheme) };
}
export const appearanceCookie = (a: Appearance) => `${a.theme}.${a.colorScheme}`;

/** De attributen voor <html>; de standaard heeft er geen. */
export function appearanceAttributes(a: Appearance): { "data-thema"?: string; "data-kleur"?: string } {
  return {
    ...(a.theme === "systeem" ? {} : { "data-thema": a.theme }),
    ...(a.colorScheme === "groen" ? {} : { "data-kleur": a.colorScheme }),
  };
}

/** Kleur van de browserbalk (telefoon) bij licht en donker. */
export const CHROME_COLORS = { light: "#f6f8f2", dark: "#16191a" };
