import { describe, expect, it } from "vitest";
import { COMMANDOS } from "@/lib/commandos";
import { actiesHier, bevatWoorden, knownHref, knownTargets, matchKnown, paletCommandos, zoekCommandos } from "@/lib/palette-local";

const ids = (list: { id: string }[]) => list.map((c) => c.id);

describe("Ctrl+K met acties uit het register (F4, batch 4P)", () => {
  it("vindt de vaste schermen en acties die eerst 'Niets gevonden.' gaven (NAV-3)", () => {
    const palet = paletCommandos();
    expect(ids(zoekCommandos(palet, "instellingen"))[0]).toBe("ga.instellingen");
    expect(ids(zoekCommandos(palet, "focus"))).toContain("ga.focus");
    expect(ids(zoekCommandos(palet, "gids"))).toContain("ga.gids");
    expect(ids(zoekCommandos(palet, "archief"))).toContain("ga.archief");
    expect(ids(zoekCommandos(palet, "uitloggen"))).toEqual(["hulp.uitloggen"]);
    expect(ids(zoekCommandos(palet, "status"))).toEqual(["ga.afwezig"]);
    expect(ids(zoekCommandos(palet, "prullenbak"))).toContain("ga.prullenbak");
    expect(ids(zoekCommandos(palet, "sneltoetsen"))).toEqual(["hulp.toetsen"]);
  });

  it("zoekt zonder hoofdletters of accenten, op elk woord, en zet wat ermee begint bovenaan", () => {
    const palet = paletCommandos();
    expect(ids(zoekCommandos(palet, "NIEUW bord"))).toEqual(["maak.bord"]);
    expect(ids(zoekCommandos(palet, "vandaag"))[0]).toBe("ga.vandaag");
    expect(zoekCommandos(palet, "   ")).toEqual([]);
    expect(zoekCommandos(palet, "xyzzy")).toEqual([]);
  });

  it("zet alle commando's met palet in Ctrl+K, maar geen lijstbeweging of Ctrl+K zelf", () => {
    const palet = ids(paletCommandos());
    for (const c of COMMANDOS.filter((x) => x.palet && !x.beheer)) expect(palet).toContain(c.id);
    // Een team maken is voor beheerders (besluit 21): alleen zij zien het in Ctrl+K.
    expect(palet).not.toContain("maak.team");
    expect(ids(paletCommandos(COMMANDOS, true))).toContain("maak.team");
    expect(palet).not.toContain("lijst.volgende");
    expect(palet).not.toContain("hulp.palet");
  });

  it("toont als actie van dit scherm alleen wat het scherm kan (NAV-4)", () => {
    const kan = new Set(["lijst.afhandelen", "lijst.volgende", "lijst.nieuw"]);
    expect(ids(actiesHier((id) => kan.has(id)))).toEqual(["lijst.afhandelen", "lijst.nieuw"]);
    expect(actiesHier(() => false)).toEqual([]);
  });

  it("kent je teams en opent het teamoverzicht", () => {
    const known = knownTargets({
      privateSpace: null,
      teamSpaces: [{ space: { id: "t1", name: "Marketing" }, pages: [{ id: "b1", title: "Contentkalender", kind: "database", board: true, archived: false }] }],
      sharedWithMe: [],
    });
    expect(matchKnown(known, "market").map((k) => [k.id, k.type])).toEqual([["t1", "team"]]);
    expect(knownHref({ id: "t1", type: "team" })).toBe("/ruimte/t1");
    expect(knownHref({ id: "b1", type: "board" })).toBe("/p/b1");
    // Een bekend bord staat meteen bovenaan, zonder op de server te wachten (NAV-5).
    expect(matchKnown(known, "Contentkalender")[0].id).toBe("b1");
  });

  it("past woorden zonder hoofdletters of accenten", () => {
    expect(bevatWoorden("Nieuw item op Contentkalender", "item CONTENT")).toBe(true);
    expect(bevatWoorden("Nieuw item op Contentkalender", "notitie")).toBe(false);
    expect(bevatWoorden("Wat dan ook", "")).toBe(true);
  });
});
