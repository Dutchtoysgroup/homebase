import { describe, expect, it } from "vitest";
import { isTypteken, lijstStap, naarSneltoetsen, rasterToets, typbaarType, vensterType, type CelStaat, type Toets } from "@/lib/raster-toetsen";

const k = (key: string, m: Partial<Toets> = {}): Toets => ({ key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...m });
const cel = (s: Partial<CelStaat> = {}): CelStaat => ({
  pos: { r: 2, c: 1 },
  opCel: true,
  gekozen: true,
  bereik: false,
  typbaar: false,
  bewerkbaar: true,
  maxR: 5,
  maxC: 3,
  ...s,
});

describe("het bord als raster (BO-11)", () => {
  it("pijltjes gaan naar de volgende cel en blijven binnen het raster", () => {
    expect(rasterToets(k("ArrowDown"), cel())).toEqual({ soort: "naar", pos: { r: 3, c: 1 }, uitbreiden: false });
    expect(rasterToets(k("ArrowLeft", { shiftKey: true }), cel())).toEqual({ soort: "naar", pos: { r: 2, c: 0 }, uitbreiden: true });
    expect(rasterToets(k("ArrowUp"), cel({ pos: { r: 0, c: 0 } }))).toEqual({ soort: "naar", pos: { r: 0, c: 0 }, uitbreiden: false });
    expect(rasterToets(k("ArrowRight"), cel({ pos: { r: 5, c: 3 } }))).toEqual({ soort: "naar", pos: { r: 5, c: 3 }, uitbreiden: false });
  });

  it("Tab loopt door de regel en laat aan de rand los", () => {
    expect(rasterToets(k("Tab"), cel())).toEqual({ soort: "naar", pos: { r: 2, c: 2 }, uitbreiden: false });
    expect(rasterToets(k("Tab"), cel({ pos: { r: 2, c: 3 } }))).toBeNull();
    expect(rasterToets(k("Tab", { shiftKey: true }), cel({ pos: { r: 2, c: 0 } }))).toBeNull();
  });

  it("Enter bewerkt een cel en opent het item vanaf de naam; Shift+Enter opent overal", () => {
    expect(rasterToets(k("Enter"), cel())).toEqual({ soort: "bewerk" });
    expect(rasterToets(k("Enter"), cel({ pos: { r: 1, c: 0 } }))).toEqual({ soort: "open" });
    expect(rasterToets(k("Enter", { shiftKey: true }), cel())).toEqual({ soort: "open" });
    expect(rasterToets(k("F2"), cel({ pos: { r: 1, c: 0 } }))).toEqual({ soort: "bewerk" });
    // Op een knop in de cel doet Enter wat de knop doet.
    expect(rasterToets(k("Enter"), cel({ opCel: false }))).toBeNull();
  });

  it("maakt van een letter op een knop in een gekozen cel geen sneltoets (N na een klik met de muis)", () => {
    expect(rasterToets(k("n"), cel({ opCel: false }))).toEqual({ soort: "slik" });
    expect(rasterToets(k("n"), cel({ opCel: false, gekozen: false }))).toBeNull();
    expect(rasterToets(k("?"), cel({ opCel: false }))).toBeNull();
    expect(rasterToets(k("k", { ctrlKey: true }), cel({ opCel: false }))).toBeNull();
  });

  it("Spatie vinkt de rij aan, alleen als je mag aanpassen", () => {
    expect(rasterToets(k(" "), cel())).toEqual({ soort: "rij" });
    expect(rasterToets(k(" "), cel({ bewerkbaar: false }))).toEqual({ soort: "slik" });
  });

  it("typen om te bewerken gaat voor de letters op een gekozen cel (3.2)", () => {
    expect(rasterToets(k("b"), cel({ typbaar: true }))).toEqual({ soort: "typ", teken: "b" });
    expect(rasterToets(k("N"), cel({ typbaar: true }))).toEqual({ soort: "typ", teken: "N" });
    // Geen tekstcel: de letter doet niets, maar wordt ook geen sneltoets.
    expect(rasterToets(k("n"), cel())).toEqual({ soort: "slik" });
    // ? blijft het overzicht.
    expect(rasterToets(k("?"), cel({ typbaar: true }))).toBeNull();
    // Met Ctrl of Cmd is het geen typen.
    expect(rasterToets(k("c", { ctrlKey: true }), cel({ typbaar: true }))).toBeNull();
  });

  it("Esc laat de cel los; daarna zijn de letters weer voor T, N en G", () => {
    expect(rasterToets(k("Escape"), cel())).toEqual({ soort: "los" });
    expect(rasterToets(k("Escape"), cel({ bereik: true }))).toEqual({ soort: "bereikWeg" });
    expect(rasterToets(k("n"), cel({ gekozen: false, typbaar: true }))).toBeNull();
    expect(rasterToets(k("Escape"), cel({ gekozen: false }))).toBeNull();
  });

  it("leegmaken en doortrekken alleen als je mag aanpassen", () => {
    expect(rasterToets(k("Delete"), cel())).toEqual({ soort: "leeg" });
    expect(rasterToets(k("Backspace"), cel({ bewerkbaar: false }))).toBeNull();
    expect(rasterToets(k("d", { metaKey: true }), cel({ opCel: false }))).toEqual({ soort: "doortrekken" });
  });

  it("kent de veldsoorten waarin je kunt typen", () => {
    expect(typbaarType("text")).toBe(true);
    expect(typbaarType("number")).toBe(true);
    expect(typbaarType("status")).toBe(false);
    expect(typbaarType("date")).toBe(false);
    expect(typbaarType("person")).toBe(false);
  });
});

describe("keuzelijsten in een celvenster (BO-6)", () => {
  it("↓ en ↑ lopen rond, Home en End gaan naar de randen", () => {
    expect(lijstStap(0, 3, "ArrowDown")).toBe(1);
    expect(lijstStap(2, 3, "ArrowDown")).toBe(0);
    expect(lijstStap(0, 3, "ArrowUp")).toBe(2);
    expect(lijstStap(1, 3, "Home")).toBe(0);
    expect(lijstStap(0, 3, "End")).toBe(2);
  });

  it("zonder keuze begint ↓ bovenaan en ↑ onderaan", () => {
    expect(lijstStap(-1, 4, "ArrowDown")).toBe(0);
    expect(lijstStap(-1, 4, "ArrowUp")).toBe(3);
    expect(lijstStap(9, 4, "ArrowDown")).toBe(0);
  });

  it("doet niets bij een lege lijst of een andere toets", () => {
    expect(lijstStap(0, 0, "ArrowDown")).toBeNull();
    expect(lijstStap(0, 3, "Enter")).toBeNull();
  });
});

describe("sneltoetsen van de werkplek op het bord", () => {
  it("laat ?, G en N door zolang er niets bewerkt wordt", () => {
    expect(naarSneltoetsen(k("?"), { tekstveld: false, vensterOpen: false })).toBe(true);
    expect(naarSneltoetsen(k("g"), { tekstveld: false, vensterOpen: false })).toBe(true);
  });

  it("niet tijdens het bewerken, en niet met Ctrl of Cmd", () => {
    expect(naarSneltoetsen(k("g"), { tekstveld: true, vensterOpen: false })).toBe(false);
    expect(naarSneltoetsen(k("n"), { tekstveld: false, vensterOpen: true })).toBe(false);
    expect(naarSneltoetsen(k("z", { ctrlKey: true }), { tekstveld: false, vensterOpen: false })).toBe(false);
    expect(naarSneltoetsen(k("Enter"), { tekstveld: false, vensterOpen: false })).toBe(false);
  });

  it("een teken is één toets zonder Ctrl, Cmd of Alt, en geen spatie", () => {
    expect(isTypteken(k("a"))).toBe(true);
    expect(isTypteken(k(" "))).toBe(false);
    expect(isTypteken(k("a", { altKey: true }))).toBe(false);
    expect(isTypteken(k("ArrowDown"))).toBe(false);
  });

  it("typen op een keuze-, persoon- of datumcel opent het venster met zoeken; een vinkje of formule niet", () => {
    for (const type of ["status", "select", "multiSelect", "person", "date"]) expect(vensterType(type)).toBe(true);
    for (const type of ["text", "checkbox", "formula", "files"]) expect(vensterType(type)).toBe(false);
  });
});
