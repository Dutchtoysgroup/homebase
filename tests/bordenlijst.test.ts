import { describe, expect, it } from "vitest";
import { boardNavGroups, boardTree, countBoards, filterBoardTree, flattenBoards, foldersAbove, type NavPage } from "@/lib/board-nav-model";

const p = (id: string, parentId: string | null, board = false, extra: Partial<NavPage> = {}): NavPage => ({ id, title: id, icon: null, parentId, board, ...extra });

// Zoals Marketing in Monday: losse borden, een map CRO met borden, en een map Overig met een submap.
const marketing: NavPage[] = [
  p("Planning", null, true),
  p("Notulen", null), // pagina zonder bord: geen map
  p("CRO", null),
  p("LP's", "CRO", true),
  p("Overig", null),
  p("Diep", "Overig"),
  p("Organic", "Diep", true),
  p("Oud", "Overig", true, { archived: true }),
  p("Campagnes", null, true),
  p("Onder bord", "Campagnes", true), // bord onder een bord: schuift op naar het niveau erboven
];

describe("bordenlijst in de zijbalk", () => {
  it("borden per ruimte, pagina's met borden als map, in de volgorde van de boom", () => {
    expect(boardTree(marketing)).toEqual([
      { kind: "board", id: "Planning", title: "Planning", icon: null },
      { kind: "folder", id: "CRO", title: "CRO", icon: null, children: [{ kind: "board", id: "LP's", title: "LP's", icon: null }] },
      {
        kind: "folder",
        id: "Overig",
        title: "Overig",
        icon: null,
        children: [{ kind: "folder", id: "Diep", title: "Diep", icon: null, children: [{ kind: "board", id: "Organic", title: "Organic", icon: null }] }],
      },
      { kind: "board", id: "Campagnes", title: "Campagnes", icon: null },
      { kind: "board", id: "Onder bord", title: "Onder bord", icon: null },
    ]);
  });

  it("gearchiveerde borden en pagina's zonder borden doen niet mee", () => {
    const tree = boardTree([p("Map", null), p("Weg", "Map", true, { archived: true }), p("Losse pagina", null)]);
    expect(tree).toEqual([]);
  });

  it("telt, zoekt en maakt plat", () => {
    const tree = boardTree(marketing);
    expect(countBoards(tree)).toBe(5);
    expect(flattenBoards(filterBoardTree(tree, "organ"))).toEqual([{ id: "Organic", title: "Organic", icon: null, path: ["Overig", "Diep"] }]);
    // Een map die past, komt met alles erin.
    expect(countBoards(filterBoardTree(tree, "cro"))).toBe(1);
    expect(filterBoardTree(tree, "  ")).toBe(tree);
    expect(foldersAbove(tree, "Organic")).toEqual(["Overig", "Diep"]);
    expect(foldersAbove(tree, "Planning")).toEqual([]);
    expect(foldersAbove(tree, "bestaat-niet")).toBeNull();
  });

  it("groepen: gedeelde ruimtes, Privé, dan Gedeeld met mij; lege groepen vallen weg", () => {
    const groups = boardNavGroups({
      privateSpace: { id: "prive", pages: [p("Eigen", null, true)] },
      teamSpaces: [
        { id: "m", name: "Marketing", icon: "📣", pages: marketing },
        { id: "leeg", name: "Leeg", icon: null, pages: [p("Alleen tekst", null)] },
      ],
      shared: [p("Van Sven", null, true), p("Gedeelde pagina", null)],
    });
    expect(groups.map((g) => [g.name, countBoards(g.nodes)])).toEqual([
      ["Marketing", 5],
      ["Privé", 1],
      ["Gedeeld met mij", 1],
    ]);
  });
});
