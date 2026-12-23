import { afterEach, describe, expect, it, vi } from "vitest";
import { bewaarHoogte, hoogteUit, leesHoogte, MAX_HOOGTEN, metHoogte, type Hoogten } from "@/lib/hoogte";

/** De hoogte van een pagina of bord die dit apparaat onthoudt (PB-1). */
describe("hoogte onthouden", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("geldt alleen bij ongeveer dezelfde breedte", () => {
    const k = metHoogte({}, "a", 1234.4, 800);
    expect(hoogteUit(k, "a", 800)).toBe(1234);
    expect(hoogteUit(k, "a", 760)).toBe(1234);
    expect(hoogteUit(k, "a", 390)).toBeNull();
    expect(hoogteUit(k, "b", 800)).toBeNull();
  });

  it("de oudste valt af, wat je opnieuw opent niet", () => {
    let k: Hoogten = {};
    for (let i = 0; i < MAX_HOOGTEN; i++) k = metHoogte(k, `p${i}`, 100, 800);
    k = metHoogte(k, "p0", 200, 800);
    k = metHoogte(k, "nieuw", 100, 800);
    expect(Object.keys(k)).toHaveLength(MAX_HOOGTEN);
    expect(hoogteUit(k, "p0", 800)).toBe(200);
    expect(hoogteUit(k, "p1", 800)).toBeNull();
  });

  it("bewaart, en overleeft kapotte of ontbrekende opslag", () => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (s: string) => m.get(s) ?? null, setItem: (s: string, v: string) => m.set(s, v) });
    bewaarHoogte("a", 500, 800);
    bewaarHoogte("leeg", 0, 800);
    expect([leesHoogte("a", 800), leesHoogte("leeg", 800)]).toEqual([500, null]);
    m.set([...m.keys()][0]!, "kapot{");
    expect(leesHoogte("a", 800)).toBeNull();
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("dicht"); } });
    expect(leesHoogte("a", 800)).toBeNull();
    expect(() => bewaarHoogte("a", 1, 1)).not.toThrow();
  });
});
