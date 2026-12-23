import { beforeEach, describe, expect, it, vi } from "vitest";
import { bewaarConcept, leesConcept, meldConcept, moetConceptMelden, wisConcept } from "@/lib/concept";

const doos = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
beforeEach(() => {
  vi.stubGlobal("localStorage", doos());
  vi.stubGlobal("sessionStorage", doos());
});

describe("concept van Snel vastleggen", () => {
  it("blijft staan tot je het weggooit", () => {
    bewaarConcept({ tekst: "Halve gedachte", doel: "todo" });
    expect(leesConcept()).toEqual({ tekst: "Halve gedachte", doel: "todo" });
    wisConcept();
    expect(leesConcept()).toBeNull();
  });
  it("te oud, leeg of kapot telt niet", () => {
    bewaarConcept({ tekst: "Oud", doel: "note" }, 0);
    expect(leesConcept()).toBeNull();
    bewaarConcept({ tekst: "  ", doel: "note" });
    expect(leesConcept()).toBeNull();
    localStorage.setItem("homebase:vastleggen-concept", "{");
    expect(leesConcept()).toBeNull();
  });
  it("de melding komt één keer", () => {
    bewaarConcept({ tekst: "x", doel: "note" });
    meldConcept();
    expect([moetConceptMelden(), moetConceptMelden()]).toEqual([true, false]);
  });
});
