import { describe, expect, it } from "vitest";
import { compactTitle, similarTitles, titleSimilarity } from "@/lib/similar-titles";

/** 1.60: waarschuwen bij mogelijke dubbelen. */

const items = [
  { id: "1", title: "Pool StarterKit" },
  { id: "2", title: "Black Friday (15% korting)" },
  { id: "3", title: "Trampoline InTerra 366" },
  { id: "4", title: "Pool" },
  { id: "5", title: "Nieuwsbrief december" },
];

describe("mogelijke dubbelen", () => {
  it("spaties, hoofdletters, accenten en leestekens tellen niet", () => {
    expect(compactTitle("Pool Starter-Kit!")).toBe("poolstarterkit");
    expect(titleSimilarity("Pool Starter Kit", "Pool StarterKit")).toBe(1);
    expect(titleSimilarity("Café actie", "cafe ACTIE")).toBe(1);
  });

  it("vindt tikfouten en dezelfde woorden in een andere volgorde", () => {
    expect(similarTitles("Pool Starter Kit", items).map((x) => x.id)).toEqual(["1"]);
    expect(similarTitles("Trampolien InTerra 366", items).map((x) => x.id)).toEqual(["3"]);
    expect(similarTitles("december nieuwsbrief", items).map((x) => x.id)).toEqual(["5"]);
    expect(similarTitles("Black Friday 15% korting", items).map((x) => x.id)).toEqual(["2"]);
  });

  it("behoudt de exacte grens, woordscore en extra velden van een treffer", () => {
    const titles = ["abcdexyzij", "abcdefghxy", "xxabcdefghij", "abcdefgh", "abcdefghij", "abcdefghijabc"];
    const candidates = titles.map((title, i) => ({ id: String(i), title, hint: i }));
    const all = similarTitles("abcdefghij", candidates, 20);
    expect(all.map((x) => x.hint)).toEqual([4, 2, 3, 1]);
    for (const x of all) expect(x.score).toBe(titleSimilarity("abcdefghij", x.title));
    expect(titleSimilarity("abcdefghij", "abcdexyzij")).toBe(0.7);
    expect(similarTitles("Actie vandaag", [{ id: "1", title: "vandaag actie actie actie" }])[0]?.score).toBe(1);
  });

  it("geen ruis bij korte of echt andere namen", () => {
    expect(similarTitles("Poo", items)).toEqual([]);
    expect(similarTitles("Pool cover", items)).toEqual([]);
    expect(similarTitles("Kerst deals", items)).toEqual([]);
    expect(similarTitles("Trampoline Silhouette", items)).toEqual([]);
  });
});
