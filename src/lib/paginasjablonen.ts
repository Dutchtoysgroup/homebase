import { CATEGORIEEN, SJABLONEN, SJABLOON_IDS, type Categorie, type Sectie, type Sjabloon, type SjabloonId } from "./sjablonen-inhoud";
import { t } from "./teksten";

/**
 * Paginasjablonen per team (Labs: sjablonen): van beschrijving naar blokken, zoeken, en welke passen bij deze plek.
 * Puur, dus ook in de browser te gebruiken. De inhoud staat in sjablonen-inhoud.ts.
 */
export { CATEGORIEEN, SJABLOON_IDS, type Categorie, type Sectie, type Sjabloon, type SjabloonId };

export const isSjabloon = (id: unknown): id is SjabloonId => typeof id === "string" && Object.hasOwn(SJABLONEN, id);
export const sjabloon = (id: SjabloonId): Sjabloon => SJABLONEN[id];
export const categorieNaam = (c: Categorie) => t(`sjablonen.team.${c}` as const);

// De server draait in UTC; een datum in een titel is altijd de Nederlandse.
export const datum = (nu: Date, opties: Intl.DateTimeFormatOptions) => nu.toLocaleDateString("nl-NL", { ...opties, timeZone: "Europe/Amsterdam" });

/** De titel, ingevuld. Eindigt hij op een spatie, dan typt de gebruiker er zelf iets achter. */
export const sjabloonTitel = (id: SjabloonId, nu = new Date()) =>
  SJABLONEN[id].titel.replace("{datum}", datum(nu, { day: "numeric", month: "long" })).replace("{maand}", datum(nu, { month: "long", year: "numeric" }));

// --- Blokken --------------------------------------------------------------------------------------------------------

type Blok = Record<string, unknown>;

const regel = { tekst: "paragraph", lijst: "bulletListItem", stappen: "numberedListItem", vink: "checkListItem" } as const;
const tabel = (rijen: readonly (readonly string[])[]): Blok => ({
  type: "table",
  content: { type: "tableContent", headerRows: 1, rows: rijen.map((r) => ({ cells: [...r] })) },
});

/** Wat er op de pagina zelf komt: klaar om in te vullen. */
function leeg(s: Sectie): Blok[] {
  if (s.soort === "tabel") {
    const rijen = s.rijen ?? ["", ""];
    return [tabel([s.kolommen, ...rijen.map((r) => [r, ...s.kolommen.slice(1).map(() => "")])])];
  }
  if ("vast" in s) return s.vast.map((x) => ({ type: regel[s.soort], content: x }));
  return [{ type: regel[s.soort], content: "" }];
}

/** Dezelfde sectie, ingevuld. Vaste regels staan al op de pagina en hoeven niet nog eens in het voorbeeld. */
function ingevuld(s: Sectie): Blok[] {
  if ("vast" in s) return [];
  const kop: Blok = { type: "paragraph", content: [{ type: "text", text: s.kop, styles: { bold: true } }] };
  if (s.soort === "tabel") return [kop, tabel([s.kolommen, ...s.voorbeeld])];
  return [kop, ...s.voorbeeld.map((x) => ({ type: regel[s.soort], content: x }))];
}

/**
 * De pagina: de uitleg, het ingevulde voorbeeld (één inklapbaar blok, dus in één keer weg te halen) en de kopjes.
 */
export function sjabloonBlokken(id: SjabloonId): Blok[] {
  const s: Sjabloon = SJABLONEN[id];
  return [
    { type: "quote", content: s.uitleg },
    { type: "toggleListItem", content: t("sjablonen.voorbeeldBlok"), children: s.secties.flatMap(ingevuld) },
    ...s.secties.flatMap((x) => [{ type: "heading", props: { level: 2 }, content: x.kop }, ...leeg(x)]),
  ];
}

// --- Zoeken en voorstellen -----------------------------------------------------------------------------------------

const vlak = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("nl");
const woorden = (s: string) => vlak(s).split(/[^\p{L}\p{N}/&-]+/u).filter(Boolean);

/** Zoeken in naam, uitleg, zoekwoorden en kopjes. Een treffer in de naam gaat voor. */
export function zoekSjablonen(vraag: string, ids: readonly SjabloonId[] = SJABLOON_IDS): SjabloonId[] {
  const q = woorden(vraag);
  if (!q.length) return [...ids];
  const score = (id: SjabloonId) => {
    const s: Sjabloon = SJABLONEN[id];
    const velden: [string, number][] = [
      [s.naam, 4],
      [s.woorden.join(" "), 3],
      [`${s.kort} ${categorieNaam(s.categorie)}`, 2],
      [s.secties.map((x) => x.kop).join(" "), 1],
    ];
    let som = 0;
    for (const w of q) {
      // Elk woord moet ergens voorkomen, aan het begin van een woord.
      const beste = Math.max(0, ...velden.map(([tekst, punten]) => (woorden(tekst).some((x) => x.startsWith(w)) ? punten : 0)));
      if (!beste) return 0;
      som += beste;
    }
    return som;
  };
  return ids
    .map((id) => ({ id, n: score(id) }))
    .filter((x) => x.n)
    .sort((a, b) => b.n - a.n)
    .map((x) => x.id);
}

/** Bij welk soort werk een naam hoort ("B2C Marketplaces Ads" → verkoop). De eerste regel die past, telt. */
const HERKEN: [RegExp, Categorie][] = [
  [/klant(?!data)|\bservice|support|helpdesk/, "klantenservice"],
  [/financ|boekhoud|administratie|controll|inkoop/, "finance"],
  [/automat|\bit\b|\bdata\b|\bcdp\b|systeem|software|\bai\b/, "automatisering"],
  [/webshop|marketplace|verkoop|\bsales\b|e-?commerce|\bads\b|advertentie|\bshop/, "verkoop"],
  [/marketing|social|content|campagne|influencer|\bmerk|brand|foto|video/, "marketing"],
  [/product|r&d|kwaliteit|quality|ontwerp|\bqa\b/, "product"],
  [/\bhr\b|personeel|stagiair|onboarding|inwerk/, "mensen"],
];
export function categorieVan(naam: string): Categorie | null {
  const n = vlak(naam);
  return HERKEN.find(([r]) => r.test(n))?.[1] ?? null;
}

/** Het werk dat bij een plek hoort: de dichtstbijzijnde naam die iets zegt. */
export const teamVan = (plek: readonly string[]) => plek.map(categorieVan).find((c) => c !== null) ?? null;

/** Sjablonen die bij de titel passen: "Weekstart marketing" → Notulen. */
function bijTitel(titel: string): SjabloonId[] {
  const q = woorden(titel).filter((w) => w.length >= 3);
  if (!q.length) return [];
  const past = (term: string) => {
    const w = woorden(term);
    // Een zoekterm van meer woorden telt alleen als ze allemaal in de titel staan.
    return w.length > 0 && w.every((x) => q.some((y) => y === x || (y.length >= 4 && x.startsWith(y)) || (x.length >= 5 && y.startsWith(x))));
  };
  return SJABLOON_IDS.map((id) => {
    const s: Sjabloon = SJABLONEN[id];
    return { id, n: (past(s.naam) ? 2 : 0) + s.woorden.filter(past).length };
  })
    .filter((x) => x.n)
    .sort((a, b) => b.n - a.n)
    .map((x) => x.id);
}

/** Wat past er op deze lege pagina? Eerst wat bij de titel past, dan bij de plek (dichtstbij eerst), dan voor iedereen. */
export function voorgesteld({ titel = "", plek = [] }: { titel?: string; plek?: readonly string[] }, aantal = 4): SjabloonId[] {
  const team = teamVan(plek);
  const vanTeam = team ? SJABLOON_IDS.filter((id) => SJABLONEN[id].categorie === team).slice(0, 3) : [];
  return [...new Set<SjabloonId>([...bijTitel(titel).slice(0, 3), ...vanTeam, "notulen", "projectplan", "werkinstructie", "idee"])].slice(0, aantal);
}
