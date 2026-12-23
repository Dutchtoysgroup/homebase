import { afterEach, describe, expect, it, vi } from "vitest";
import { bewaarVenster, isTeHoog, leesVenster, VENSTER_HOOGTE } from "@/lib/bord-venster";

/** Een bord op een pagina als venster (Labs): wanneer het klein is, en wat het apparaat onthoudt. */
describe("bord als venster", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("een bord dat net past of maar iets langer is, blijft heel", () => {
    expect(isTeHoog(300)).toBe(false);
    expect(isTeHoog(VENSTER_HOOGTE + 100)).toBe(false);
    expect(isTeHoog(VENSTER_HOOGTE + 121)).toBe(true);
  });

  it("onthoudt per bord dat het open staat, en vergeet het weer", () => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) });
    expect(leesVenster("a")).toBe(false);
    bewaarVenster("a", true);
    expect([leesVenster("a"), leesVenster("b")]).toEqual([true, false]);
    bewaarVenster("a", false);
    expect(m.size).toBe(0);
  });

  it("werkt ook zonder opslag", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("dicht"); }, setItem: () => { throw new Error("vol"); } });
    expect(leesVenster("a")).toBe(false);
    expect(() => bewaarVenster("a", true)).not.toThrow();
  });
});
