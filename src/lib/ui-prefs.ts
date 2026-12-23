/**
 * UI-voorkeuren in een cookie (besluit 12, bouwsteen F2): wat je zelf open- of dichtklapt of kiest, onthoudt Homebase
 * per apparaat. Een cookie, geen localStorage, zodat de server het scherm meteen goed tekent en er na het laden niets
 * verspringt (zoals de zijbalkbreedte al via `hb-sidebar-w` gaat). Alleen weergave, nooit gegevens: wie de cookie
 * wist, ziet de standaard terug en verliest niets.
 *
 * Pure functies (lezen en schrijven van de waarde) plus één schrijfhulp voor de browser; de server leest met
 * `cookies()` uit `next/headers` en geeft het resultaat door aan het scherm.
 */

import { MY_WORK_ORDER, type MyWorkKey } from "./my-work-model";

const YEAR = 60 * 60 * 24 * 365;

/** Zet een cookie voor een jaar, voor de hele werkplek. Alleen in de browser; stil als het niet kan. */
export function writeUiCookie(name: string, value: string | null) {
  if (typeof document === "undefined") return;
  try {
    document.cookie = value === null || value === ""
      ? `${name}=; path=/; max-age=0; samesite=lax`
      : `${name}=${value}; path=/; max-age=${YEAR}; samesite=lax`;
  } catch {
    /* cookies uit: dan blijft het bij de standaard */
  }
}

// --- Mijn werk: welke vakken je zelf open- of dichtklapte (MW-16) ------------------------------------------------

export const MY_WORK_OPEN_COOKIE = "hb-mw-open";

/** Te laat klapt nooit dicht (MW-11); een oude keuze daarvoor in de cookie telt niet meer. */
const kanDicht = (key: string) => key !== "overdue" && (MY_WORK_ORDER as string[]).includes(key);

/** Alleen wat je zelf koos; een vak zonder keuze volgt de standaard (Later en Zonder datum dicht, de rest open). */
export type MyWorkOpen = Partial<Record<MyWorkKey, boolean>>;

/** "later.1~none.0" → { later: true, none: false }. Onbekende vakken en rommel vallen weg. */
export function parseMyWorkOpen(value: string | null | undefined): MyWorkOpen {
  const out: MyWorkOpen = {};
  if (!value) return out;
  let text: string;
  try {
    text = decodeURIComponent(value);
  } catch {
    return out;
  }
  for (const part of text.split("~")) {
    const [key, flag] = part.split(".");
    if (kanDicht(key) && (flag === "1" || flag === "0")) out[key as MyWorkKey] = flag === "1";
  }
  return out;
}

export function serializeMyWorkOpen(open: MyWorkOpen): string {
  return MY_WORK_ORDER.filter((k) => kanDicht(k) && typeof open[k] === "boolean").map((k) => `${k}.${open[k] ? 1 : 0}`).join("~");
}

// --- Vegen op de telefoon: de richting (besluit 46) ----------------------------------------------------------------

/** "om" = links handelt af en rechts is later. Per apparaat, want het gaat om je duim. */
export const VEEG_COOKIE = "hb-veeg";

/** Voor het vegen zelf: leest de keuze op het moment dat je je vinger neerzet. */
export const veegOmgedraaid = () => typeof document !== "undefined" && /(?:^|; )hb-veeg=om(?:;|$)/.test(document.cookie);

// --- Dagstart: de kaart "Voorstel voor vandaag" (docs/ux-visie.md 4.2) ----------------------------------------------

export const DAY_START_COOKIE = "hb-dagstart";

/** "klein" = ingeklapt tot je hem weer opent; een dag = die dag niet meer (of al overgenomen). */
export function dayStartState(value: string | null | undefined, today: string): "open" | "klein" | "weg" {
  return value === "klein" ? "klein" : value === today ? "weg" : "open";
}

// --- Notities & taken: gekozen lijst, zijbalk, weergave en ingeklapte groepen (NT-16) --------------------------------

export const NOTES_COOKIE = "hb-notities";

interface NotesKeuzes {
  list?: string;
  views?: Record<string, "list" | "board" | "calendar">;
  closed?: string[];
  sorts?: Record<string, string>;
}
/** Wat het scherm Notities onthoudt, voor één notitiedatabase (de laatst gebruikte). */
export interface NotesPrefs extends NotesKeuzes {
  db: string;
  side?: boolean;
  /** Dezelfde keuzes voor Notities zonder to-do's (flag `alleen-notities`), apart, zodat geen van beide de ander stoort. */
  nieuw?: NotesKeuzes;
}

const KEYISH = /^[A-Za-z0-9:_-]{1,90}$/;
const VIEWS = new Set(["list", "board", "calendar"]);
/** Ruim onder de 4 kB die een browser per cookie bewaart. */
const MAX_COOKIE = 3000;

/** Leest de cookie; alleen waarden in de goede vorm komen erdoor. Hoort de cookie bij een andere database: niets. */
export function parseNotesPrefs(value: string | null | undefined, databaseId?: string): NotesPrefs | null {
  if (!value) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(decodeURIComponent(value));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.db !== "string" || !/^[0-9a-f-]{36}$/i.test(r.db)) return null;
  if (databaseId && r.db !== databaseId) return null;
  const out: NotesPrefs = { db: r.db, ...keuzes(r) };
  if (typeof r.side === "boolean") out.side = r.side;
  if (r.nieuw && typeof r.nieuw === "object") out.nieuw = keuzes(r.nieuw as Record<string, unknown>);
  return out;
}

function keuzes(r: Record<string, unknown>): NotesKeuzes {
  const out: NotesKeuzes = {};
  if (typeof r.list === "string" && KEYISH.test(r.list)) out.list = r.list;
  if (r.views && typeof r.views === "object") {
    const views = Object.entries(r.views as Record<string, unknown>).filter(([k, v]) => KEYISH.test(k) && typeof v === "string" && VIEWS.has(v));
    if (views.length) out.views = Object.fromEntries(views) as NotesPrefs["views"];
  }
  if (Array.isArray(r.closed)) out.closed = r.closed.filter((k): k is string => typeof k === "string" && KEYISH.test(k)).slice(0, 40);
  if (r.sorts && typeof r.sorts === "object") {
    const sorts = Object.entries(r.sorts as Record<string, unknown>).filter(([k, v]) => KEYISH.test(k) && typeof v === "string" && KEYISH.test(v));
    if (sorts.length) out.sorts = Object.fromEntries(sorts) as Record<string, string>;
  }
  return out;
}

/** Schrijft de voorkeuren; wordt het te groot (heel veel lijsten), dan vallen sortering en weergaven per lijst weg. */
export function serializeNotesPrefs(prefs: NotesPrefs): string {
  const encode = (p: NotesPrefs) => encodeURIComponent(JSON.stringify(p));
  let value = encode(prefs);
  const kort = (metGroepen: boolean): NotesPrefs => {
    const deel = (k: NotesKeuzes) => ({ list: k.list, ...(metGroepen ? { closed: k.closed?.slice(0, 10) } : {}) });
    return { db: prefs.db, side: prefs.side, ...deel(prefs), ...(prefs.nieuw ? { nieuw: deel(prefs.nieuw) } : {}) };
  };
  if (value.length > MAX_COOKIE) value = encode(kort(true));
  return value.length > MAX_COOKIE ? encode(kort(false)) : value;
}
