import { describe, expect, it } from "vitest";
import { teamBoom, zoekInTeamBoom, type NavPage } from "@/lib/board-nav-model";
import { STANDAARD, kort, leesZijbalk, schrijfZijbalk, staatOpen, uitOudeOpslag, zetOpen } from "@/lib/zijbalk-stand";

const p = (id: string, parentId: string | null, extra: Partial<NavPage> = {}): NavPage => ({ id, title: id, icon: null, parentId, board: false, ...extra });
const bord = { board: true };

const marketing: NavPage[] = [
  p("Notulen", null),
  p("Planning", null, bord),
  p("CRO", null),
  p("CRO uitleg", "CRO"),
  p("LP's", "CRO", bord),
  p("Merk", null),
  p("Tone of voice", "Merk"),
  p("Oud", null, { board: true, archived: true }),
  p("Onder oud", "Oud"),
  p("Campagnes", null, bord),
  p("Bij campagnes", "Campagnes"),
  p("Cijfers", null, { dashboard: true }),
];

describe("team als container (besluit 33)", () => {
  const boom = teamBoom(marketing);
  const onder = (id: string | null) => boom.filter((i) => i.parentId === id).map((i) => i.id);

  it("eerst de borden in hun mappen, dan de pagina's, elk in de volgorde van de boom", () => {
    expect(onder(null)).toEqual(["Planning", "CRO", "Campagnes", "Cijfers", "Notulen", "Merk", "Onder oud", "Bij campagnes"]);
  });

  it("een pagina met borden is de map: één keer, met de borden boven de subpagina's", () => {
    expect(boom.filter((i) => i.map).map((i) => i.id)).toEqual(["CRO"]);
    expect(onder("CRO")).toEqual(["LP's", "CRO uitleg"]);
    expect(new Set(boom.map((i) => i.id)).size).toBe(boom.length);
  });

  it("raakt niets kwijt behalve gearchiveerde borden", () => {
    expect(new Set(boom.map((i) => i.id))).toEqual(new Set(marketing.filter((i) => !i.archived).map((i) => i.id)));
    expect(onder("Merk")).toEqual(["Tone of voice"]);
  });

  it("zoeken vindt borden en pagina's, met wat erboven hangt", () => {
    expect(zoekInTeamBoom(boom, "lp").map((i) => i.id)).toEqual(["CRO", "LP's"]);
    expect(zoekInTeamBoom(boom, "cro").map((i) => i.id)).toEqual(["CRO", "LP's", "CRO uitleg"]);
    expect(zoekInTeamBoom(boom, "tone").map((i) => i.id)).toEqual(["Merk", "Tone of voice"]);
    expect(zoekInTeamBoom(boom, "bestaat niet")).toEqual([]);
    expect(zoekInTeamBoom(boom, " ")).toBe(boom);
  });
});

describe("open en dicht in een cookie (NAV-9)", () => {
  const A = "1a2b3c4d-0000-4000-8000-000000000001";
  const B = "5e6f7a8b-0000-4000-8000-000000000002";

  it("heen en terug, met korte id's", () => {
    let s = zetOpen(STANDAARD, A, "map", false);
    s = zetOpen(s, B, "pagina", true);
    s = { ...s, borden: false, gedeeld: true };
    const terug = leesZijbalk(schrijfZijbalk(s));
    expect(terug).toEqual({ borden: false, gedeeld: true, dicht: [kort(A)], open: [kort(B)] });
    expect(staatOpen(terug, A, "map")).toBe(false);
    expect(staatOpen(terug, B, "map")).toBe(true);
    expect(staatOpen(terug, B, "pagina")).toBe(true);
    expect(staatOpen(terug, A, "pagina")).toBe(false);
    expect(zetOpen(zetOpen(terug, A, "map", true), B, "pagina", false)).toMatchObject({ dicht: [], open: [] });
  });

  it("zonder cookie of met rommel: de standaard", () => {
    for (const v of [undefined, "", "x", "d.<script>.$$~q.1", "~~~"]) expect(leesZijbalk(v)).toEqual(STANDAARD);
    expect(schrijfZijbalk(STANDAARD)).toBe("x");
  });

  it("blijft klein genoeg voor een cookie", () => {
    let s = STANDAARD;
    for (let i = 0; i < 400; i++) s = zetOpen(zetOpen(s, `${i}`.padStart(8, "a"), "map", false), `${i}`.padStart(8, "b"), "pagina", true);
    expect(schrijfZijbalk(s).length).toBeLessThan(2500);
    expect(staatOpen(leesZijbalk(schrijfZijbalk(s)), "aaaaa399", "map")).toBe(false);
  });

  it("neemt één keer over wat de browser al onthield", () => {
    expect(uitOudeOpslag(null, null)).toBeNull();
    expect(uitOudeOpslag(JSON.stringify({ open: false, closed: [A] }), JSON.stringify([B]))).toEqual({ borden: false, gedeeld: false, dicht: [kort(A)], open: [kort(B)] });
    expect(uitOudeOpslag("{kapot", "[")).toEqual(STANDAARD);
  });
});
