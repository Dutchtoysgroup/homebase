import { describe, expect, it } from "vitest";
import { stappenTerug, volgendeStap, zonderItem } from "@/lib/item-stap";

const BASIS = "https://hb.test/p/bord?weergave=2";
const A = `${BASIS}&item=a`;
const B = `${BASIS}&item=b&tab=updates`;

describe("het itempaneel in de geschiedenis (MOB-16)", () => {
  it("sluiten gaat de stap terug die het paneel zelf zette", () => {
    const a = volgendeStap(BASIS, null);
    expect(a).toEqual({ onder: "/p/bord?weergave=2", terug: 1 });
    expect(stappenTerug(A, a)).toBe(1);
  });

  it("van item naar item: sluiten gaat in één keer naar de pagina eronder", () => {
    const b = volgendeStap(A, volgendeStap(BASIS, null));
    expect(stappenTerug(B, b)).toBe(2);
  });

  it("een gedeelde link gaat niet terug, ook niet na een tweede item", () => {
    expect(stappenTerug(A, null)).toBe(0);
    expect(volgendeStap(A, null)).toBeNull();
  });

  it("veranderde de pagina intussen (andere weergave, andere pagina), dan blijft die staan", () => {
    const a = volgendeStap(BASIS, null);
    expect(stappenTerug(A.replace("weergave=2", "weergave=3"), a)).toBe(0);
    expect(stappenTerug("https://hb.test/mijn-werk?item=a", a)).toBe(0);
    expect(stappenTerug(BASIS, a)).toBe(0);
  });

  it("haalt alleen het item uit het adres", () => {
    expect(zonderItem(B)).toBe("/p/bord?weergave=2");
    expect(zonderItem("https://hb.test/mijn-werk?item=a")).toBe("/mijn-werk");
  });
});
