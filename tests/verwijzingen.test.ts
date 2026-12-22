import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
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

  it("elke vaste link in de app en in de teksten gaat naar een scherm dat er is (NC-12)", () => {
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

    const links = new Map<string, string>();
    for (const f of bestanden) {
      const tekst = readFileSync(path.join(wortel, f), "utf8");
      for (const m of tekst.matchAll(/href(?:=|: )"(\/[a-z][a-z0-9/-]*)(?:[?#][^"]*)?"/g)) links.set(m[1], f);
    }
    expect(links.size).toBeGreaterThan(10);
    expect([...links].filter(([href]) => !bestaat(href)).map(([href, f]) => `${href} in ${f}`)).toEqual([]);
    expect(bestaat("/overzicht-van-vroeger")).toBe(false);
  });
});
