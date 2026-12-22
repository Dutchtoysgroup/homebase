import { describe, expect, it } from "vitest";
import { betekenis, gebaar, langeVeeg, magBeginnen, OPEN, uitkomst } from "@/lib/vegen-model";

describe("vegen in lijsten", () => {
  it("laat de schermrand vrij voor het teruggebaar van de telefoon", () => {
    expect([10, 24, 200, 366, 380].map((x) => magBeginnen(x, 390))).toEqual([false, true, true, true, false]);
  });

  it("ziet schuin en omlaag als scrollen, nooit als vegen", () => {
    expect(gebaar(4, 3)).toBeNull();
    expect(gebaar(30, 5)).toBe("vegen");
    expect(gebaar(-30, 5)).toBe("vegen");
    expect(gebaar(14, 12)).toBe("scrollen");
    expect(gebaar(2, 40)).toBe("scrollen");
  });

  it("toont bij kort, voert uit bij lang, en doet niets bij een aarzeling", () => {
    expect([20, 60, 140, 200, -200].map((dx) => uitkomst(dx, 358))).toEqual(["niets", "tonen", "tonen", "uitvoeren", "uitvoeren"]);
    // Op een smalle regel blijft er verschil tussen tonen en uitvoeren.
    expect(langeVeeg(200)).toBeGreaterThan(OPEN);
  });

  it("draait de betekenis om voor wie dat koos, en anders niet", () => {
    expect([betekenis("rechts", false), betekenis("links", false)]).toEqual(["rechts", "links"]);
    expect([betekenis("rechts", true), betekenis("links", true)]).toEqual(["links", "rechts"]);
  });
});
