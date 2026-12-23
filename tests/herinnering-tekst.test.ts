import { describe, expect, it } from "vitest";
import { herinneringKort, metVervangt, vervangtTekst } from "@/lib/herinnering-tekst";

const TODAY = "2026-12-23";
const NU = new Date("2026-12-23T11:00:00Z");

describe("teksten bij je eigen herinnering", () => {
  it("zegt erbij welke herinnering vervalt, en alleen als er echt een vervalt", () => {
    expect(vervangtTekst(["2026-12-31T09:00"], "2026-12-24T09:00", TODAY, NU)).toBe("Dit vervangt je herinnering van do 31 dec 09:00.");
    expect(vervangtTekst([null, undefined], "2026-12-24T09:00", TODAY, NU)).toBe("");
    // Al geweest, dezelfde, of je haalt hem juist weg.
    expect(vervangtTekst(["2026-12-23T09:00"], "2026-12-24T09:00", TODAY, NU)).toBe("");
    expect(vervangtTekst(["2026-12-24T09:00"], "2026-12-24T09:00", TODAY, NU)).toBe("");
    expect(vervangtTekst(["2026-12-31T09:00"], null, TODAY, NU)).toBe("");
    expect(vervangtTekst(["2026-12-31T09:00", null, "2027-01-04T10:00"], "2026-12-24T09:00", TODAY, NU)).toBe("Dit vervangt 2 herinneringen die je al had.");
  });

  it("plakt de zin achter elke melding, met of zonder punt", () => {
    expect(metVervangt("Klaar", ["2026-12-31T09:00"], "2026-12-24T09:00", TODAY, NU)).toBe("Klaar. Dit vervangt je herinnering van do 31 dec 09:00.");
    expect(metVervangt("Klaar.", ["2026-12-31T09:00"], "2026-12-24T09:00", TODAY, NU)).toBe("Klaar. Dit vervangt je herinnering van do 31 dec 09:00.");
    expect(metVervangt("Klaar.", [null], "2026-12-24T09:00", TODAY, NU)).toBe("Klaar.");
  });

  it("kort in een rij: dichtbij alleen de weekdag, en 9:00 staat er niet bij", () => {
    expect(herinneringKort("2026-12-28T09:00", TODAY)).toBe("ma");
    expect(herinneringKort("2026-12-24T09:00", TODAY)).toBe("morgen");
    expect(herinneringKort("2026-12-23T14:00", TODAY)).toBe("vandaag 14:00");
    expect(herinneringKort("2026-12-28T15:30", TODAY)).toBe("ma 15:30");
    expect(herinneringKort("2026-12-30T09:00", TODAY)).toBe("wo 30 dec");
    expect(herinneringKort(null, TODAY)).toBe("");
  });
});
