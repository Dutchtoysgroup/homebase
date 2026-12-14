/**
 * De melding over de oude inlogroute (regel 6 van de overstap naar inloggen met Microsoft, december 2026).
 *
 * Wie via de eigen SSO van admin is ingelogd (of via de desktop-app met een browser die zo was ingelogd), ziet bovenin
 * een rustige balk met de knop "Inloggen met Microsoft"; op de inlogpagina staat hij ook. Wie al met Microsoft is
 * ingelogd, ziet hem niet. Tot de datum in OUDE_LOGIN_TOT (ISO, standaard 2026-12-17); vanaf die dag, 00:00 Nederlandse
 * tijd, is de oude route dicht (oudeRouteOpen): geen nieuwe logins en lopende sessies tellen niet meer.
 * Werkt op de server en in de browser (geen server-only).
 */

export const OUDE_LOGIN_STANDAARD = "2026-12-17";
export const ENTRA_PROVIDER = "microsoft-entra-id";

/** De einddatum uit OUDE_LOGIN_TOT, of de standaard als die leeg of ongeldig is. */
export function oudeLoginTot(waarde: string | undefined = process.env.OUDE_LOGIN_TOT): string {
  const v = waarde?.trim() ?? "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`))) return v;
  return OUDE_LOGIN_STANDAARD;
}

/** Vandaag in Nederland, als JJJJ-MM-DD. */
export function vandaagInNederland(nu: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" }).format(nu);
}

/** Staat de melding nog aan? Tot de einddatum (Nederlandse tijd). */
export function oudeLoginActief(nu: Date = new Date(), tot: string = oudeLoginTot()): boolean {
  return vandaagInNederland(nu) < tot;
}

/** Werkt de oude route nog? Zonder Microsoft-login (lokaal) blijft hij open, anders kan er niemand meer in. */
export function oudeRouteOpen(microsoftAan: boolean, nu: Date = new Date(), tot: string = oudeLoginTot()): boolean {
  return !microsoftAan || oudeLoginActief(nu, tot);
}

/** Telt deze sessie nog? Na de einddatum alleen via Microsoft (en lokaal de testlogin). */
export function sessieTelt(loginVia: string | null | undefined, microsoftAan: boolean, nu: Date = new Date(), tot: string = oudeLoginTot()): boolean {
  return !isOudeRoute(loginVia) || loginVia === "dev" || oudeRouteOpen(microsoftAan, nu, tot);
}

/** Is deze sessie via de oude route ingelogd? Alles behalve Microsoft, ook sessies van vóór 1.49.0 (zonder route). */
export function isOudeRoute(loginVia: string | null | undefined): boolean {
  return loginVia !== ENTRA_PROVIDER;
}

/** "donderdag" en "17-12" voor in de tekst van de melding. */
export function oudeLoginDatum(tot: string = oudeLoginTot()): { dag: string; datum: string } {
  const d = new Date(`${tot}T12:00:00Z`);
  const dag = d.toLocaleDateString("nl-NL", { weekday: "long", timeZone: "UTC" });
  const datum = `${tot.slice(8, 10)}-${tot.slice(5, 7)}`;
  return { dag, datum };
}
