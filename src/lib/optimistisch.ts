/**
 * Snelheid zonder spinners (F6, docs/ux-visie.md 3.1): één patroon voor optimistisch maken, wijzigen en weghalen.
 *
 * Het scherm toont meteen het resultaat (`apply`), de server volgt (`send`). Iets nieuws krijgt zolang een tijdelijk
 * id; na het antwoord vervangt het echte id dat tijdelijke, ook in wat er al naar verwijst: een geopend paneel, een
 * wijziging die al klaarstaat voor dat id, een subitem onder een nieuw item. Mislukt het, dan springt het scherm terug
 * (`revert`) en meldt de aanroeper "Niet opgeslagen · Opnieuw"; Opnieuw doet precies dezelfde actie nog een keer.
 *
 * Valt de verbinding weg, dan gaat de actie (met `queue`) in de wachtrij van `sync-queue.ts` en blijft het resultaat
 * staan tot de verbinding terug is. Alleen een weigering van de server zet iets terug.
 *
 * Los van React en zonder meldingen, zodat het te testen is; de melding zit in `src/components/opslaan.ts`.
 */

import { attempt, isNetworkError, renameKeys } from "./sync-queue";

/** Tijdelijke id's zijn geen uuid: de server weigert ze, en niets verwart ze met een echt id. */
export const TEMP_PREFIX = "tijdelijk-";
const TEMP_PATTERN = /tijdelijk-[a-z0-9]+-\d+/g;

let seq = 0;
const session = Date.now().toString(36);

export function tempId(): string {
  return `${TEMP_PREFIX}${session}-${++seq}`;
}

export const isTempId = (id: unknown): id is string => typeof id === "string" && id.startsWith(TEMP_PREFIX);

type Slot = {
  /** Het echte id; `null` als het maken mislukte; `undefined` zolang we wachten. */
  real?: string | null;
  waiters: ((real: string | null) => void)[];
  /** Wat er voor dit id klaarstaat, in volgorde. */
  chain: Promise<unknown>;
};
const slots = new Map<string, Slot>();
/** Echt id → het tijdelijke id waarmee het begon (voor een vaste React-sleutel). */
const origins = new Map<string, string>();
const listeners = new Set<(temp: string, real: string | null) => void>();

function slot(temp: string): Slot {
  let s = slots.get(temp);
  if (!s) slots.set(temp, (s = { waiters: [], chain: Promise.resolve() }));
  return s;
}

/** Het echte id bij een tijdelijk id, zodra dat er is; anders het id zelf. */
export function realId(id: string): string {
  return (isTempId(id) && slots.get(id)?.real) || id;
}

/**
 * Een vaste sleutel voor React: na het vervangen houdt een nieuw item de sleutel van zijn tijdelijke id, zodat de rij
 * niet opnieuw opbouwt (en een veld waarin je al typt de focus houdt).
 */
export function stableKey(id: string): string {
  return origins.get(id) ?? id;
}

/** Wacht op het echte id. Een gewoon id komt meteen terug; `null` als het maken mislukte. */
export function whenReal(id: string): Promise<string | null> {
  if (!isTempId(id)) return Promise.resolve(id);
  const s = slot(id);
  if (s.real !== undefined) return Promise.resolve(s.real);
  return new Promise((resolve) => s.waiters.push(resolve));
}

/**
 * Iets doen met het echte id zodra dat er is, in de volgorde waarin het werd gevraagd. Mislukte het maken, dan gebeurt
 * er niets (het ding bestaat niet) en geeft dit `undefined`.
 */
export function withRealId<T>(id: string, fn: (real: string) => T | Promise<T>): Promise<T | undefined> {
  if (!isTempId(id)) return Promise.resolve(fn(id));
  const s = slot(id);
  const next = s.chain.then(
    () => whenReal(id),
    () => whenReal(id),
  ).then((real) => (real === null ? undefined : fn(real)));
  s.chain = next.catch(() => undefined);
  return next;
}

/** Alle tijdelijke id's in een waarde (een string, of iets dat als JSON kan). */
export function tempIdsIn(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return [...new Set(text?.match(TEMP_PATTERN) ?? [])];
}

/** In een tekst: een tijdelijk id ook midden in de tekst (`/p/tijdelijk-…`), een gewoon id alleen als hele waarde. */
function swapText(text: string, from: string, to: string): string {
  if (text === from) return to;
  if (!isTempId(from) || !text.includes(from)) return text;
  return text.replace(TEMP_PATTERN, (m) => (m === from ? to : m));
}

/** Een id vervangen door een ander, overal in een waarde (strings, lijsten, objecten en hun sleutels). */
export function swapId<T>(value: T, from: string, to: string): T {
  if (typeof value === "string") return swapText(value, from, to) as T;
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((v) => {
      const n = swapId(v, from, to);
      if (n !== v) changed = true;
      return n;
    });
    return (changed ? out : value) as T;
  }
  if (value && typeof value === "object") {
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const key = swapText(k, from, to);
      const n = swapId(v, from, to);
      if (n !== v || key !== k) changed = true;
      out[key] = n;
    }
    return (changed ? out : value) as T;
  }
  return value;
}

/**
 * Wacht tot alle tijdelijke id's in `value` een echt id hebben en vervang ze. `null` als er één bij zit waarvan het
 * maken mislukte (dan heeft versturen geen zin).
 */
export async function withRealIds<T>(value: T): Promise<T | null> {
  let out = value;
  for (const temp of tempIdsIn(value)) {
    const real = await whenReal(temp);
    if (real === null) return null;
    out = swapId(out, temp, real);
  }
  return out;
}

/** Hoor wanneer een tijdelijk id zijn echte id krijgt (`real`) of het maken mislukte (`null`). */
export function onTempSettled(fn: (temp: string, real: string | null) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Het echte id is er: wie wachtte, gaat verder. */
export function settleTemp(temp: string, real: string) {
  const s = slot(temp);
  if (s.real !== undefined) return;
  s.real = real;
  origins.set(real, temp);
  renameKeys(temp, real);
  for (const w of s.waiters.splice(0)) w(real);
  for (const l of [...listeners]) l(temp, real);
}

/** Het maken mislukte: wat wachtte, vervalt. */
export function failTemp(temp: string) {
  const s = slot(temp);
  if (s.real !== undefined) return;
  s.real = null;
  for (const w of s.waiters.splice(0)) w(null);
  for (const l of [...listeners]) l(temp, null);
}

export interface OptimisticAction<T> {
  /** Iets nieuws maken: elke poging (ook Opnieuw) krijgt een eigen tijdelijk id, dat de functies hieronder meekrijgen. */
  create?: boolean;
  /**
   * Hetzelfde ding (bijvoorbeeld `row:<id>:archive`): mislukt een oudere poging terwijl er al een nieuwere loopt, dan
   * zet die oudere niets terug en meldt hij niets; de nieuwste beslist.
   */
  key?: string;
  /** Zonder verbinding in de wachtrij (R49) in plaats van terugzetten. `label` is voor de verbindingsbalk. */
  queue?: { key: string; label: string };
  /** Meteen tonen. */
  apply(temp: string): void;
  /** Naar de server. Tijdelijke id's in wat je verstuurt, vervang je met `withRealIds`. */
  send(temp: string): Promise<T>;
  /** Een antwoord dat toch een fout is, zoals `{ ok: false, error }`: geef de tekst (of `""` zonder uitleg). */
  failure?(result: T): string | null | undefined | false;
  /** Bij `create`: het echte id uit het antwoord. */
  idOf?(result: T): string;
  /** Gelukt: het tijdelijke vervangen door wat de server teruggaf. */
  commit?(result: T, temp: string): void;
  /** Mislukt: terug naar hoe het was. */
  revert(temp: string): void;
}

export type Outcome<T> =
  | { ok: true; result: T; id: string | null }
  | { ok: false; error: string | null; stale?: boolean };

/** Wat de aanroeper bij een mislukte poging toont; `retry` doet precies dezelfde actie opnieuw. */
export type Notify = (error: string | null, retry: () => void) => void;

const latest = new Map<string, number>();
let attemptSeq = 0;

/**
 * Wat een serveractie gooit, is geen tekst voor de gebruiker (in productie verbergt Next de melding, in ontwikkeling
 * is hij technisch). Alleen een antwoord als `{ ok: false, error }` heeft een uitleg; anders alleen "Niet opgeslagen".
 */
const messageOf = (_e: unknown): string | null => null;

/**
 * Een actie optimistisch uitvoeren: `apply` meteen, dan `send`. Geeft de uitkomst als de server antwoordde (staat de
 * actie in de wachtrij, dan pas als die is verstuurd).
 */
export function runOptimistic<T>(action: OptimisticAction<T>, notify: Notify): Promise<Outcome<T>> {
  const temp = action.create ? tempId() : "";
  const mine = ++attemptSeq;
  if (action.key) latest.set(action.key, mine);
  const stale = () => Boolean(action.key) && latest.get(action.key!) !== mine;

  action.apply(temp);

  return new Promise<Outcome<T>>((resolve) => {
    const fail = (error: string | null) => {
      if (temp) failTemp(temp);
      if (stale()) return resolve({ ok: false, error, stale: true });
      action.revert(temp);
      // Opnieuw doet niets als hetzelfde intussen weer gewijzigd is: die nieuwere wijziging beslist.
      notify(error, () => void (stale() || runOptimistic(action, notify)));
      resolve({ ok: false, error });
    };
    const succeed = (result: T) => {
      const bad = action.failure?.(result);
      if (bad !== undefined && bad !== null && bad !== false) return fail(bad || null);
      const id = action.create && action.idOf ? action.idOf(result) : null;
      // Eerst het scherm bijwerken, dan wie wachtte: die verwijzen daarna naar het echte id.
      action.commit?.(result, temp);
      if (temp && id) settleTemp(temp, id);
      resolve({ ok: true, result, id });
    };

    if (!action.queue) {
      action.send(temp).then(succeed, (e) => fail(messageOf(e)));
      return;
    }
    // Met wachtrij: een verbindingsfout gooien we door (de wachtrij probeert het later opnieuw), de rest handelen we
    // hier af, zodat de wachtrij die niet ook nog als "mislukt" toont.
    const run = async () => {
      let result: T;
      try {
        result = await action.send(temp);
      } catch (e) {
        if (isNetworkError(e)) throw e;
        fail(messageOf(e));
        return;
      }
      succeed(result);
    };
    attempt({ ...action.queue, run }).catch((e) => fail(messageOf(e)));
  });
}

/** Alleen voor tests: alles vergeten. */
export function resetOptimisticForTests() {
  slots.clear();
  origins.clear();
  listeners.clear();
  latest.clear();
}
