import { describe, expect, it } from "vitest";
import { compareClaims, productClaims } from "@/lib/product-claims";

const compare = (a: string, b: string) => compareClaims(productClaims(a), productClaims(b));

describe("Lokale productcontrole", () => {
  it("herkent dezelfde eigenschap in andere woorden en houdt de twee passages", () => {
    const [diff] = compare("De diameter is 305 cm.", "Trampoline met een doorsnede van 3 meter.");
    expect(diff).toMatchObject({ attribute: "Diameter", left: { literal: "305 cm" }, right: { quote: "Trampoline met een doorsnede van 3 meter." } });
    expect(compare("305 cm", "300 cm")).toHaveLength(1);
    expect(compare("305 cm", "3,05 m")).toHaveLength(0);
  });
  it("onderscheidt meerdere waarden binnen één zin en vergelijkt maten met gelijke eenheden", () => {
    expect(compare("80 cm breed en 1,1 m hoog", "Hoogte 110 cm en breedte 0,85 m").map(d => d.attribute)).toEqual(["Breedte"]);
    expect(compare("De trampoline is 2 meter hoog.", "Diameter 305 cm.")).toEqual([]);
    expect(compare("Weegt 18 kg", "Maximale belasting 120 kg")).toEqual([]);
    expect(compare("Netto gewicht 18 kg, draagvermogen 120 kg", "Weegt 18000 g. Maximaal gebruikersgewicht 130 kg.").map(d => d.attribute)).toEqual(["Draagvermogen"]);
    expect(compare("Garantie 24 maanden.", "2 jaar garantie.")).toEqual([]);
  });
  it("slaat overeenkomende varianten, kale codes en herhalingen over", () => {
    expect(compare("Art. 1314. Diameter 305 cm. Diameter 360 cm.", "Art. 2546. Diameter 360 cm.")).toEqual([]);
    expect(compare("Inhoud 240 liter. Inhoud 240 l.", "Inhoud 220 liter.")).toHaveLength(1);
  });
});
