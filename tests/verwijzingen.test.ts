import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { nl as blocknote } from "@blocknote/core/locales";
import { GIDS_HOE, MONDAY_WOORDEN, RONDLEIDING } from "@/lib/teksten";
import { DEFAULT_ONBOARDING } from "@/lib/onboarding";
import { standaardPakket } from "@/lib/startpakket-model";
import { templateBlocks, type TemplateName } from "@/components/editor/templates";

/**
 * Wat de app zegt, klopt (docs/ux-visie.md 3.1, F9; besluit 6, NC-5): de teksten, de gids, de startchecklist en de
 * sjablonen voor nieuwe pagina's verwijzen niet naar schermen die er niet meer zijn, en sturen niemand terug naar het
 * oude werken. De vertalingen "In Monday heette dit…" en de uitleg bij de overstap mogen wel.
 */
const VERBODEN: { patroon: RegExp; waarom: string }[] = [
  { patroon: /\bOverzicht\b/, waarom: "Overzicht ging in 1.53 op in Mijn werk; /overzicht stuurt alleen door" },
  { patroon: /\/overzicht\b/, waarom: "Overzicht ging op in Mijn werk" },
  { patroon: /\bTo Do\b/, waarom: "de losse To Do ging in 1.28 op in Notities & taken; het woord is to-do" },
  { patroon: /Kalender en taken/, waarom: "Kalender en taken ging op in Notities & taken en Mijn werk" },
  { patroon: /Mijn taken/, waarom: "Mijn taken ging in 1.28 op in Notities & taken" },
  { patroon: /Monday: projecten|wachten in Monday|Inloggen in [^".]*Monday/, waarom: "werk met het team staat op borden in Homebase, niet in Monday" },
];

/** Alle tekstwaarden uit een bronbestand, zonder commentaar. */
function bron(file: string): string {
  return readFileSync(path.resolve(import.meta.dirname, "..", file), "utf8")
    .split("\n")
    .filter((r) => !/^\s*(\/\/|\/\*\*|\*)/.test(r))
    .join("\n");
}

const TEMPLATES: TemplateName[] = ["welcome", "werkplek", "tips", "logboek", "notulen", "contentplanning", "idee", "dashboard"];

const BRONNEN: [string, string][] = [
  ["src/lib/teksten.ts", bron("src/lib/teksten.ts")],
  ["desktop/src/teksten.ts", bron("desktop/src/teksten.ts")],
  ["de gids", JSON.stringify([MONDAY_WOORDEN, GIDS_HOE, RONDLEIDING])],
  ["de startchecklist", JSON.stringify(DEFAULT_ONBOARDING)],
  ["de startpakketten", JSON.stringify(["Marketing", "Stagiairs"].map(standaardPakket))],
  ...TEMPLATES.map((n): [string, string] => [`sjabloon ${n}`, JSON.stringify(templateBlocks(n, { notes: "n", tips: "t", projects: "p", logbook: "l" }))]),
];

const wortel = path.resolve(import.meta.dirname, "..", "src");
const bestanden = readdirSync(wortel, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
// Schermen staan in src/app, met of zonder de map (werkplek), en soms onder een deel dat per keer verschilt ([id]).
const map = (dir: string, delen: string[]): boolean => {
  if (!delen.length) return ["page.tsx", "route.ts", "route.tsx"].some((f) => existsSync(path.join(dir, f))) || groepen(dir).some((g) => map(g, []));
  const [eerste, ...rest] = delen;
  const vast = path.join(dir, eerste);
  return (existsSync(vast) && map(vast, rest)) || groepen(dir).some((g) => map(g, delen)) || onder(dir, /^\[/).some((g) => map(g, rest));
};
const onder = (dir: string, patroon: RegExp) => readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && patroon.test(d.name)).map((d) => path.join(dir, d.name));
const groepen = (dir: string) => onder(dir, /^\(/);
const bestaat = (href: string) => map(path.join(wortel, "app"), href.split("/").filter(Boolean));

/** De losse teksten: alles uit teksten.ts op sleutel, de gids, en de sjablonen en startteksten (die staan daar ook). */
const PER_SLEUTEL: [string, string][] = [...bron("src/lib/teksten.ts").matchAll(/^  "([\w.-]+)": "((?:[^"\\]|\\.)*)",?$/gm)].map((m) => [m[1]!, JSON.parse(`"${m[2]}"`) as string]);
const GIDS: [string, string][] = [
  ...MONDAY_WOORDEN.flatMap((w): [string, string][] => [[`gids, ${w.monday}`, w.waar], [`gids, ${w.monday} (touch)`, w.waarTouch ?? ""]]),
  ...GIDS_HOE.flatMap((h): [string, string][] => [[`gids, ${h.vraag}`, h.antwoord], [`gids, ${h.vraag} (touch)`, h.touch ?? ""]]),
  ...RONDLEIDING.flatMap((s): [string, string][] => [[`rondleiding, ${s.titel}`, s.tekst], [`rondleiding, ${s.titel} (touch)`, s.touch ?? ""]]),
];
const TEKSTEN = [...PER_SLEUTEL, ...GIDS];
/** Teksten die uitleggen waar iets zit; een label dat alleen daarin voorkomt, telt niet als knop. */
const LEGT_UIT = /^(gids|tour|rondleiding|sjabloon|startchecklist|startpakket)\./;
// De knoppen van iOS en Android zelf (Zet op beginscherm) staan niet in Homebase.
const UITLEG = [...PER_SLEUTEL.filter(([k]) => LEGT_UIT.test(k) && !["gids.iphone", "gids.android"].includes(k)), ...GIDS];
const VERDER = new Set(["in", "en", "of", "om", "onder", "boven", "bovenaan", "onderaan", "naast", "voor", "via", "op", "bij", "rechts", "links", "er", "met"]);

/** Alles wat als naam op het scherm staat: de korte teksten, en wat er nog los in de schermen staat. */
function labels(): Set<string> {
  const uit = new Set<string>();
  const zet = (x: string) => uit.add(x.replace(/\s+/g, " ").replace(/[:…]$/, "").trim().toLowerCase());
  for (const [k, v] of PER_SLEUTEL) if (!LEGT_UIT.test(k) && v.length < 60) zet(v.replace("{naam}", "item")); // Hoe een item op dit bord heet (itemnaam.*).
  for (const f of bestanden) {
    const code = readFileSync(path.join(wortel, f), "utf8");
    if (f === path.join("lib", "teksten.ts")) continue;
    for (const m of code.matchAll(/>\s*([^<>{}\n]{2,60}?)\s*(?:<|\{)/g)) zet(m[1]!);
    for (const m of code.matchAll(/(?:title|label|aria-label|name|naam|titel|kop)(?:=|: )"([^"\n]{2,60})"/g)) zet(m[1]!);
  }
  return uit;
}

/** Wat je na / kunt typen op een pagina: onze eigen blokken en die van BlockNote zelf. */
function slashOpdrachten(): Set<string> {
  const code = readFileSync(path.join(wortel, "components/editor/PageEditor.tsx"), "utf8");
  const eigen = [...code.matchAll(/aliases: \[([^\]]*)\]/g)].flatMap((m) => [...m[1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!));
  const vast = Object.values(blocknote.slash_menu).flatMap((i) => [...i.aliases, i.title]);
  return new Set([...eigen, ...vast].map((x) => x.toLowerCase()));
}

describe("teksten verwijzen alleen naar schermen die bestaan (F9)", () => {
  for (const [naam, tekst] of BRONNEN) {
    it(naam, () => {
      const fout = VERBODEN.flatMap(({ patroon, waarom }) => {
        const m = patroon.exec(tekst);
        return m ? [`"${m[0]}" in ${naam}: ${waarom}`] : [];
      });
      expect(fout).toEqual([]);
    });
  }

  it("vangt een verouderde verwijzing ook echt", () => {
    expect(VERBODEN.some(({ patroon }) => patroon.test("In de zijbalk, onder Overzicht"))).toBe(true);
    expect(VERBODEN.some(({ patroon }) => patroon.test("In Monday heette dit My Work."))).toBe(false);
  });

  it("elke /opdracht en elk pad in een tekst bestaat: in het /-menu van een pagina, of als scherm", () => {
    const opdrachten = slashOpdrachten();
    const fout = TEKSTEN.flatMap(([waar, tekst]) =>
      [...tekst.matchAll(/(?<![\p{L}\d/.:}])\/([a-z][a-z-]+)(?![\p{L}\d/]|\.[a-z])/gu)].filter((m) => !opdrachten.has(m[1]!) && !bestaat(`/${m[1]}`)).map((m) => `/${m[1]} in ${waar}`),
    );
    expect(fout).toEqual([]);
    expect(opdrachten.has("logboek")).toBe(true);
    expect(opdrachten.has("bestaat-niet")).toBe(false);
  });

  it("elke knop, elk tabblad en elk onderdeel van Instellingen dat de uitleg noemt, staat zo op het scherm", () => {
    const namen = labels();
    const bekend = (genoemd: string) => {
      const woorden = genoemd.split(" ");
      // "Kies Privékolommen in de tabel en …": de naam houdt op waar de zin verder gaat.
      return woorden.some((_, i) => (i + 1 === woorden.length || VERDER.has(woorden[i + 1]!)) && namen.has(woorden.slice(0, i + 1).join(" ").toLowerCase()));
    };
    const fout: string[] = [];
    let aantal = 0;
    for (const [waar, tekst] of UITLEG) {
      for (const m of tekst.matchAll(/(?:\b[Kk]nop|\b[Kk]ies(?: daar| dan)?|\b[Tt]abbladen|\b[Tt]abblad|\b[Kk]lik op|Instellingen,|\b[Zz]oek) ([+\p{Lu}][^,.;:()"]*)/gu)) {
        aantal++;
        if (!bekend(m[1]!.trim())) fout.push(`"${m[1]!.trim()}" in ${waar}`);
      }
    }
    expect(fout).toEqual([]);
    expect(aantal).toBeGreaterThan(20);
    expect(bekend("Overzicht van vroeger")).toBe(false);
  });

  it("de rondleiding wijst bij elke stap iets aan dat in de zijbalk staat", () => {
    const tour = readFileSync(path.join(wortel, "components/Tour.tsx"), "utf8");
    const zijbalk = ["components/Sidebar.tsx", "components/TeamNav.tsx", "components/FeedbackButton.tsx"].map((f) => readFileSync(path.join(wortel, f), "utf8")).join("\n");
    for (const { doel } of RONDLEIDING.filter((s) => s.doel)) {
      const regel = new RegExp(`^  "?${doel}"?: \\[(.*)\\],$`, "m").exec(tour)?.[1];
      expect(regel, doel).toBeTruthy();
      const href = /a\[href="([^"]+)"\]/.exec(regel!)?.[1];
      if (href) expect(zijbalk, doel).toContain(`href="${href}"`);
    }
  });

  it("elke vaste link in de app en in de teksten gaat naar een scherm dat er is (NC-12)", () => {
    const links = new Map<string, string>();
    const ankers = new Map<string, string>();
    const ids = new Set<string>();
    for (const f of bestanden) {
      const tekst = readFileSync(path.join(wortel, f), "utf8");
      for (const m of tekst.matchAll(/href(?:=|: )"(\/[a-z][a-z0-9/-]*)(?:[?#][^"]*)?"/g)) links.set(m[1], f);
      for (const m of tekst.matchAll(/href(?:=|: )"\/[a-z][a-z0-9/-]*#([\w-]+)"/g)) ankers.set(m[1]!, f);
      for (const m of tekst.matchAll(/\bid(?:=|: )"([\w-]+)"/g)) ids.add(m[1]!);
    }
    expect(links.size).toBeGreaterThan(10);
    expect([...links].filter(([href]) => !bestaat(href)).map(([href, f]) => `${href} in ${f}`)).toEqual([]);
    expect(bestaat("/overzicht-van-vroeger")).toBe(false);
    expect([...ankers].filter(([id]) => !ids.has(id)).map(([id, f]) => `#${id} in ${f}`)).toEqual([]);
  });
});
