import { describe, expect, it } from "vitest";
import type { RegelBron } from "@/lib/een-regel-model";
import { bordVan, tokenBij } from "@/lib/een-regel-model";
import { parseLine, type Weg } from "@/lib/invoer-model";
import { labelKeuzes, notitieKeuzes, notitieRegelOpties } from "@/lib/notitie-regel";

/** Besluit 44: # in de invoer van Notities is een label of een bord, met twee kopjes in de keuzelijst. */
const bord = (id: string, title: string, over = {}) => ({ id, title, spaceName: "Marketing", groep: "Ideeën", dag: true, persoon: true, favorite: false, updatedAt: "2026-12-01", ...over });
const bron: RegelBron = {
  ik: "ik",
  borden: [bord("b1", "Campagne voorjaar"), bord("b2", "Social"), bord("b3", "Klant", { dag: false })],
  personen: [{ id: "ik", name: "Sanne Bos" }, { id: "nikita", name: "Nikita Vos" }],
};
const labels = [{ id: "l1", name: "klant", color: "blue" }, { id: "l2", name: "nog doen", color: "red" }];
const basis = { datum: false, prioriteit: true, labels: true } as const;
const lees = (tekst: string, gekozen: string | null = null, weg: Weg[] = [], opties = basis as Parameters<typeof notitieRegelOpties>[3]) => {
  const o = notitieRegelOpties(bron, labels, gekozen, opties)(tekst, weg);
  const r = parseLine(tekst, { vandaag: "2026-12-23" }, { ...o, weg });
  return { titel: r.titel, labels: r.labels, bord: bordVan(r, bron)?.id ?? null, deadline: r.deadline, personen: r.personen };
};

describe("# in Notities", () => {
  it("een onbekend woord blijft een label, en zonder # verandert er niets", () => {
    expect(lees("Offerte #urgent")).toMatchObject({ titel: "Offerte", labels: ["urgent"], bord: null });
    expect(lees("Offerte morgen")).toMatchObject({ titel: "Offerte morgen", labels: [], bord: null, deadline: null });
    expect(lees("Maat #38 #1")).toMatchObject({ titel: "Maat #38 #1", labels: [] });
  });
  it("de hele naam van een bord maakt er een item van; een deel van de naam is een label", () => {
    expect(lees("Banner #Campagne voorjaar vrijdag @Nikita")).toMatchObject({ titel: "Banner", bord: "b1", deadline: "2026-12-25", personen: ["nikita"], labels: [] });
    expect(lees("Banner #campagne")).toMatchObject({ bord: null, labels: ["campagne"] });
    expect(lees("Post #social")).toMatchObject({ bord: "b2", labels: [] });
  });
  it("heet een label ook zo, dan wint het label, tenzij je het bord koos", () => {
    expect(lees("Bellen #klant")).toMatchObject({ bord: null, labels: ["klant"] });
    expect(lees("Bellen #Klant morgen", "b3")).toMatchObject({ bord: "b3", labels: [], deadline: null, titel: "Bellen morgen" });
  });
  it("bestaande labels van twee woorden, meer labels, en een label met een bord erachter", () => {
    expect(lees("Offerte #nog doen #urgent")).toMatchObject({ titel: "Offerte", labels: ["nog doen", "urgent"] });
    expect(lees("Offerte #urgent #Social")).toMatchObject({ bord: "b2", labels: [], titel: "Offerte #urgent" });
  });
  it("weer tekst gemaakt blijft tekst, en in een to-dolijst zijn er geen labels", () => {
    expect(lees("Post #social", null, [{ tekst: "#social" }])).toMatchObject({ titel: "Post #social", bord: null, labels: [] });
    expect(lees("Post #urgent", null, [], { labels: false })).toMatchObject({ titel: "Post #urgent", labels: [] });
    expect(lees("Post #social", null, [], { labels: false })).toMatchObject({ bord: "b2" });
  });
  it("zonder # leest een persoon niet mee: een notitie wijs je niet toe", () => {
    expect(lees("Bellen met @Nikita")).toMatchObject({ titel: "Bellen met @Nikita", personen: [] });
  });
});

describe("de keuzelijst", () => {
  const token = (tekst: string) => tokenBij(tekst, tekst.length, [], [])!;
  const koppen = (tekst: string, over = {}) => notitieKeuzes(token(tekst), bron, labels, { metLabels: true, heeftBord: false, ...over }).map((g) => [g.kop, g.rijen.map((r) => r.naam)]);
  it("twee kopjes: Borden en Labels", () => {
    expect(koppen("Iets #")).toEqual([["borden", expect.arrayContaining(["Campagne voorjaar", "Social", "Klant"])], ["labels", ["klant", "nog doen"]]]);
    expect(koppen("Iets #kl")).toEqual([["borden", ["Klant"]], ["labels", ["klant", "kl"]]]);
    expect(koppen("Iets #xyz")).toEqual([["labels", ["xyz"]]]);
  });
  it("een nieuw label alleen als het een geldig woord is dat nog niet bestaat", () => {
    expect(labelKeuzes(token("#klant"), labels).some((l) => l.nieuw)).toBe(false);
    expect(labelKeuzes(token("#38"), labels)).toEqual([]);
    expect(labelKeuzes(token("#nieuw woord"), labels)).toEqual([]);
  });
  it("@ geeft collega's zodra er een bord staat", () => {
    expect(koppen("Iets @ni")).toEqual([]);
    expect(koppen("Iets #Social @ni", { heeftBord: true })).toEqual([["collegas", ["Nikita Vos"]]]);
  });
});
