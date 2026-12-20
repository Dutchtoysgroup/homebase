import { describe, expect, it } from "vitest";
import { knownTargets, matchKnown, mergeHits } from "@/lib/palette-local";

const page = (id: string, title: string, extra: Partial<{ kind: string; board: boolean; archived: boolean }> = {}) => ({ id, title, kind: "page", board: false, archived: false, ...extra });

describe("Ctrl+K toont wat de zijbalk al kent (NAV-6)", () => {
  const known = knownTargets({
    privateSpace: { pages: [page("p1", "Mijn werkplek"), page("r1", "Een item", { kind: "row" })] },
    teamSpaces: [{ space: { name: "Marketing" }, pages: [page("b1", "Contentkalender", { kind: "database", board: true }), page("b2", "Oud bord", { kind: "database", board: true, archived: true }), page("d1", "Contacten", { kind: "database" })] }],
    sharedWithMe: [page("s1", "Content-ideeën"), page("p1", "Mijn werkplek")],
  });

  it("neemt pagina's, borden en databases mee, zonder items, gearchiveerde borden of dubbelen", () => {
    expect(known.map((k) => [k.id, k.type, k.space])).toEqual([
      ["p1", "page", "Privé"],
      ["b1", "board", "Marketing"],
      ["d1", "database", "Marketing"],
      ["s1", "page", "Gedeeld met mij"],
    ]);
  });

  it("filtert op elk woord, zonder hoofdletters of accenten, en zet wat ermee begint bovenaan", () => {
    expect(matchKnown(known, "con").map((k) => k.id)).toEqual(["b1", "d1", "s1"]);
    expect(matchKnown(known, "IDEEEN").map((k) => k.id)).toEqual(["s1"]);
    expect(matchKnown(known, "werk mijn").map((k) => k.id)).toEqual(["p1"]);
    expect(matchKnown(known, " ")).toEqual([]);
    expect(matchKnown(known, "con", 1)).toHaveLength(1);
  });

  it("vult aan met de server zonder dat wat er stond verschuift", () => {
    const local = [{ key: "b1", label: "lokaal" }, { key: "d1", label: "lokaal" }];
    const server = [{ key: "x", label: "server" }, { key: "d1", label: "server" }];
    expect(mergeHits(local, server)).toEqual([{ key: "b1", label: "lokaal" }, { key: "d1", label: "server" }, { key: "x", label: "server" }]);
    expect(mergeHits([], server)).toEqual(server);
  });
});
