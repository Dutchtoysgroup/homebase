/**
 * Wat er in de zijbalk open- of dichtgeklapt is (NAV-9, besluit 12), per apparaat in een cookie, zodat de server de
 * zijbalk meteen goed tekent. Pure functies; de browserkant staat in src/components/zijbalk-stand.ts.
 *
 * Een id wordt ingekort tot de eerste acht tekens: genoeg om een pagina in je eigen zijbalk te herkennen, en zo passen
 * er ruim honderd in één cookie. Botsen er toch twee, dan klapt er hooguit een map te veel open.
 */

export const ZIJBALK_COOKIE = "hb-zijbalk";

export interface ZijbalkStand {
  /** De bordenlijst onder Borden (de zijbalk zonder "per team"). */
  borden: boolean;
  /** Wat er verder met je gedeeld is, onder "Gedeeld met mij" (de zijbalk per team). */
  gedeeld: boolean;
  /** Teams en mappen met borden staan open, behalve deze. */
  dicht: string[];
  /** Pagina's staan dicht, behalve deze. */
  open: string[];
}

export const STANDAARD: ZijbalkStand = { borden: true, gedeeld: false, dicht: [], open: [] };

/** Meer dan dit onthouden we niet; het oudste valt weg. Samen blijft de cookie onder de 2,5 kB. */
const MAX = 120;
const SLEUTEL = /^[a-z0-9]{1,8}$/;

export const kort = (id: string) => id.toLowerCase().slice(0, 8);

const schoon = (ids: string[]) => [...new Set(ids.filter((i) => SLEUTEL.test(i)))].slice(-MAX);

/** "b0~g1~d.1a2b3c4d~o.5e6f7a8b.9c0d1e2f" → de stand. Rommel valt weg; zonder cookie de standaard. */
export function leesZijbalk(value: string | null | undefined): ZijbalkStand {
  const out: ZijbalkStand = { ...STANDAARD };
  for (const deel of (value ?? "").slice(0, 4000).split("~")) {
    const [kop, ...ids] = deel.split(".");
    if (kop === "b0") out.borden = false;
    else if (kop === "g1") out.gedeeld = true;
    else if (kop === "d") out.dicht = schoon(ids);
    else if (kop === "o") out.open = schoon(ids);
  }
  return out;
}

export function schrijfZijbalk(s: ZijbalkStand): string {
  const dicht = schoon(s.dicht);
  const open = schoon(s.open);
  return [
    ...(s.borden ? [] : ["b0"]),
    ...(s.gedeeld ? ["g1"] : []),
    ...(dicht.length ? [["d", ...dicht].join(".")] : []),
    ...(open.length ? [["o", ...open].join(".")] : []),
  ].join("~") || "x"; // Nooit leeg: een lege cookie is er geen, en dan zou de oude opslag weer meedoen.
}

/** Teams en mappen: open tenzij dichtgeklapt. Pagina's: dicht tenzij opengeklapt. */
export type SoortRegel = "map" | "pagina";

export const staatOpen = (s: ZijbalkStand, id: string, soort: SoortRegel) =>
  soort === "map" ? !s.dicht.includes(kort(id)) : s.open.includes(kort(id));

export function zetOpen(s: ZijbalkStand, id: string, soort: SoortRegel, open: boolean): ZijbalkStand {
  const k = kort(id);
  const lijst = soort === "map" ? "dicht" : "open";
  const rest = s[lijst].filter((x) => x !== k);
  return { ...s, [lijst]: open === (soort === "map") ? rest : [...rest, k] };
}

/** Wat deze browser van vóór de cookie onthield (localStorage), één keer overnemen. */
export function uitOudeOpslag(borden: string | null, paginas: string | null): ZijbalkStand | null {
  if (!borden && !paginas) return null;
  const out: ZijbalkStand = { ...STANDAARD };
  try {
    const b = JSON.parse(borden ?? "{}") as { open?: unknown; closed?: unknown };
    out.borden = b.open !== false;
    if (Array.isArray(b.closed)) out.dicht = schoon(b.closed.filter((x): x is string => typeof x === "string").map(kort));
  } catch {
    /* rommel: de standaard */
  }
  try {
    const p = JSON.parse(paginas ?? "[]") as unknown;
    if (Array.isArray(p)) out.open = schoon(p.filter((x): x is string => typeof x === "string").map(kort));
  } catch {
    /* rommel: de standaard */
  }
  return out;
}
