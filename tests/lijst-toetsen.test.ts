import { describe, expect, it } from "vitest";
import { naWeghalen, stapIn } from "@/lib/lijst-toetsen";

describe("lijsttoetsen (3.2, batch 4Q)", () => {
  const ids = ["a", "b", "c", "d"];

  it("stapt één regel en blijft aan de rand staan", () => {
    expect(stapIn(ids, "b", 1)).toBe("c");
    expect(stapIn(ids, "b", -1)).toBe("a");
    expect(stapIn(ids, "d", 1)).toBe("d");
    expect(stapIn(ids, "a", -1)).toBe("a");
  });

  it("begint zonder actieve regel bovenaan met j en onderaan met k", () => {
    expect(stapIn(ids, null, 1)).toBe("a");
    expect(stapIn(ids, null, -1)).toBe("d");
    expect(stapIn(ids, "weg", 1)).toBe("a");
    expect(stapIn([], null, 1)).toBeNull();
  });

  it("geeft na weghalen de volgende regel, of de vorige als het de laatste was", () => {
    expect(naWeghalen(ids, ["a", "c", "d"], "b")).toBe("c");
    expect(naWeghalen(ids, ["a", "b", "c"], "d")).toBe("c");
    expect(naWeghalen(["a"], [], "a")).toBeNull();
  });

  it("slaat een regel over die naar een ander vak ging (zoals naar Mijn dag of morgen)", () => {
    // b staat nu bovenaan (Mijn dag): de focus gaat naar wat na b kwam, niet mee naar boven.
    expect(naWeghalen(ids, ["b", "a", "c", "d"], "b")).toBe("c");
    expect(naWeghalen(ids, ["a", "b", "c", "d"], "d")).toBe("c");
  });

  it("slaat regels over die tegelijk verdwenen en valt nooit op niets zolang er iets staat", () => {
    expect(naWeghalen(ids, ["a", "d"], "b")).toBe("d");
    expect(naWeghalen(ids, ["x", "y"], "b")).toBe("x");
    expect(naWeghalen(ids, ["b"], "b")).toBe("b");
    expect(naWeghalen([], ["a"], null)).toBe("a");
  });
});
