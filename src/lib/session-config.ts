/**
 * Hoe lang je ingelogd blijft. Gedeeld door src/auth.ts en src/proxy.ts, zodat de cookie die de proxy verlengt
 * precies dezelfde instellingen heeft als die bij het inloggen.
 *
 * Het is een glijdende termijn: src/proxy.ts zet bij elk paginabezoek een verse cookie, dus je wordt pas uitgelogd
 * na 30 dagen zonder Homebase te openen. Een account uitzetten werkt nog steeds direct, want requireUser leest de
 * gebruiker bij elk verzoek vers uit de database.
 */
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

export const sessionConfig = { strategy: "jwt", maxAge: SESSION_MAX_AGE } as const;
