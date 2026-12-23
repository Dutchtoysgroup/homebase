import { describe, expect, it } from "vitest";
import type { Property, Row } from "@/lib/db-model";
import { buurInBlok, rasterLijnen, regelsInBlok, verschoven } from "@/lib/raster-lijnen";

/** BO-11: items, subitems en geplaatste items als één raster (de pure kant). */

const row = (id: string): Row => ({ id, title: id, props: {}, createdAt: "", updatedAt: "" });
const kol = (id: string): Property => ({ id, name: id, type: "text" });
const basis = { rows: [row("a"), row("b"), row("c")], columns: [kol("k1"), kol("k2"), kol("k3")], subColumns: [kol("s1")], open: new Set<string>(), subitems: new Map([["a", [row("a1"), row("a2")]]]) };
const ids = (l: { row: { id: string } }[]) => l.map((x) => x.row.id);

describe("de regels van het bordraster", () => {
  it("zonder uitgeklapte items zijn het gewoon de items", () => {
    const { lijnen, vanItem } = rasterLijnen(basis);
    expect(ids(lijnen)).toEqual(["a", "b", "c"]);
    expect(vanItem).toEqual([0, 1, 2]);
    expect(lijnen.every((l) => l.soort === "item" && l.kolommen === basis.columns)).toBe(true);
  });

  it("subitems en geplaatste items staan ertussen, met hun eigen kolommen; privékolommen achteraan", () => {
    const { lijnen, vanItem, vanGeplaatst } = rasterLijnen({
      ...basis, open: new Set(["a", "b"]), prive: [kol("prive:1")],
      geplaatst: new Map([[1, [{ row: row("p"), kolommen: basis.columns }]], [3, [{ row: row("q"), kolommen: basis.columns }]]]),
    });
    expect(ids(lijnen)).toEqual(["a", "a1", "a2", "p", "b", "c", "q"]);
    expect(vanItem).toEqual([0, 4, 5]);
    expect(vanGeplaatst.get("q")).toBe(6);
    expect(lijnen[1]!.kolommen.map((k) => k.id)).toEqual(["s1", "prive:1"]);
    expect(lijnen[0]!.kolommen.map((k) => k.id)).toEqual(["k1", "k2", "k3", "prive:1"]);
    expect(lijnen[1]!.ouder?.id).toBe("a");
    expect(lijnen[4]!.item).toBe(1);
  });

  it("selecteren en plakken blijven binnen het blok: items slaan de subitems ertussen over", () => {
    const { lijnen } = rasterLijnen({ ...basis, open: new Set(["a"]) });
    expect(ids(lijnen)).toEqual(["a", "a1", "a2", "b", "c"]);
    expect(buurInBlok(lijnen, 0, 1)).toBe(3);
    expect(buurInBlok(lijnen, 3, -1)).toBe(0);
    expect(buurInBlok(lijnen, 2, 1)).toBe(2);
    expect(buurInBlok(lijnen, 0, -1)).toBe(0);
    expect(regelsInBlok(lijnen, 0, 4)).toEqual([0, 3, 4]);
    expect(regelsInBlok(lijnen, 1, 4)).toEqual([1, 2]);
  });

  it("de gekozen cel gaat met zijn regel mee als er regels bij komen, en blijft binnen de lijst als hij weg is", () => {
    const dicht = rasterLijnen(basis).lijnen;
    const open = rasterLijnen({ ...basis, open: new Set(["a"]) }).lijnen;
    expect(verschoven(dicht, open, 1)).toBe(3);
    expect(verschoven(open, dicht, 3)).toBe(1);
    expect(verschoven(dicht, open, 0)).toBe(0);
    expect(verschoven(dicht, rasterLijnen({ ...basis, rows: [row("a")] }).lijnen, 2)).toBe(0);
  });
});
