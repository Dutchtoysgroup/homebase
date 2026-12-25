import { describe, expect, it } from "vitest";
import { parseLine } from "@/lib/invoer-model";
import { bestemming, eenRegelOpties, isEenRegel, keuzes, metGroep, metKeuze, metTeken, tokenBij, zonderPlek, type RegelBord, type RegelBron } from "@/lib/een-regel-model";

const V = "2026-12-22"; // dinsdag
const bord = (id: string, title: string, meer: Partial<RegelBord> = {}): RegelBord => ({ id, title, spaceName: "Marketing", groep: "Deze week", dag: true, persoon: true, favorite: false, updatedAt: "2026-12-01", ...meer });
const bron: RegelBron = {
  ik: "s",
  borden: [
    bord("camp", "Campagneplanning"), bord("cont-nl", "Contentkalender NL"), bord("cont-de", "Contentkalender DE"), bord("foto", "Foto & video", { persoon: false }),
    bord("kaal", "Ideeënbus", { dag: false }), bord("a", "Planning"), bord("b", "Planning", { spaceName: "Sales" }), bord("q4", "Q4 acties 2026"),
  ],
  personen: [{ id: "s", name: "Sanne de Boer" }, { id: "n", name: "Nikita van Dam" }, { id: "l", name: "Lotte Jansen" }, { id: "t1", name: "Tom Bakker" }, { id: "t2", name: "Tom Visser" }],
};
const lees = (tekst: string, weg: string[] = [], voorkeur?: string) => {
  const w = weg.map((x) => ({ tekst: x }));
  return parseLine(tekst, { vandaag: V, nu: "10:00", mijnDag: true }, { ...eenRegelOpties(bron, voorkeur)(tekst, w), weg: w });
};
const kort = (tekst: string, weg?: string[], voorkeur?: string) => {
  const r = lees(tekst, weg, voorkeur);
  return { titel: r.titel, bord: r.stukken.find((s) => s.soort === "bord")?.id ?? null, wie: r.personen, dag: r.deadline };
};

describe("de plek van het scherm", () => {
  const groepen = [{ id: "g1", name: "Deze week" }, { id: "g2", name: "Later" }];
  const plek = { ...bron.borden[0]!, groepen };
  it("zonder # telt het bord waar je op staat, met zijn kolommen", () => {
    const r = parseLine("Banner checken morgen @Nikita", { vandaag: V }, eenRegelOpties(bron, null, {}, plek)("Banner checken morgen @Nikita", []));
    expect([r.titel, r.deadline, r.personen]).toEqual(["Banner checken", "2026-12-23", ["n"]]);
    expect(bestemming(r, bron, V, undefined, plek)).toMatchObject({ mist: null, zin: expect.stringContaining("Item op Campagneplanning › Deze week") });
  });
  it("de gekozen groep staat in de zin; een groep van een ander bord telt niet", () => {
    expect(metGroep(plek, "g2")).toMatchObject({ groep: "Later", groepId: "g2" });
    expect(metGroep(plek, "weg").groepId).toBeUndefined();
  });
});

describe("bord en collega in één regel", () => {
  const gevallen: [string, string, string | null, string[], string | null][] = [
    ["Banner checken #Campagneplanning @Nikita vrijdag", "Banner checken", "camp", ["n"], "2026-12-25"],
    ["#Campagneplanning Banner checken", "Banner checken", "camp", [], null],
    ["Banner #campagneplanning, morgen 14:00", "Banner", "camp", [], "2026-12-23T14:00"],
    ["Post klaarzetten #Contentkalender DE morgen", "Post klaarzetten", "cont-de", [], "2026-12-23"],
    ["Post klaarzetten #contentkalenderNL", "Post klaarzetten", "cont-nl", [], null],
    ["Shoot plannen #Foto & video morgen", "Shoot plannen", "foto", [], "2026-12-23"],
    ["Actie nalopen #Q4 acties 2026", "Actie nalopen", "q4", [], null],
    ["Actie nalopen #q4", "Actie nalopen", "q4", [], null],
    ["Idee voor zomer #ideeenbus", "Idee voor zomer", "kaal", [], null],
    ["Bellen @Lotte Jansen #Campagneplanning", "Bellen", "camp", ["l"], null],
    ["Bellen @Nikita @Lotte #Campagneplanning", "Bellen", "camp", ["n", "l"], null],
    // Blijft tekst
    ["Post klaarzetten #contentkalender", "Post klaarzetten #contentkalender", null, [], null],
    ["Post over #camp", "Post over #camp", null, [], null],
    ["Hashtag #zomer bedenken", "Hashtag #zomer bedenken", null, [], null],
    ["Maat # 38 bestellen", "Maat # 38 bestellen", null, [], null],
    ["Mail naar info@exittoys.nl", "Mail naar info@exittoys.nl", null, [], null],
    ["Issue C#Campagneplanning", "Issue C#Campagneplanning", null, [], null],
    ["Vraag aan @Tom", "Vraag aan @Tom", null, [], null],
    ["Lijstje #Planning", "Lijstje #Planning", null, [], null],
    // Zonder # en @ verandert er niets
    ["Banner checken morgen !hoog", "Banner checken", null, [], "2026-12-23"],
  ];
  it.each(gevallen)("%s", (tekst, titel, b, wie, dag) => {
    expect(kort(tekst)).toEqual({ titel, bord: b, wie, dag });
  });
  it("een bord zonder datumkolom laat de dag als tekst staan; prioriteit en herhaling horen bij een to-do", () => {
    expect(kort("Idee morgen #Ideeënbus")).toMatchObject({ titel: "Idee morgen", dag: null });
    expect(kort("Banner !hoog #Campagneplanning").titel).toBe("Banner !hoog");
    expect(lees("Post elke maandag #Campagneplanning").herhaling).toBeNull();
  });
  it("twee borden met dezelfde naam: het bord dat je koos", () => {
    expect(kort("Check #Planning", [], "b").bord).toBe("b");
  });
  it("een chip die weer tekst is, telt niet mee", () => {
    expect(kort("Banner #Campagneplanning @Nikita", ["#Campagneplanning"])).toMatchObject({ titel: "Banner #Campagneplanning", bord: null, wie: ["n"] });
  });
  it("alleen het eerste bord telt", () => {
    expect(kort("Banner #Campagneplanning #q4")).toMatchObject({ bord: "camp", titel: "Banner #q4" });
  });
  it("een bord zonder tekst houdt zijn chip, maar er is nog geen titel", () => {
    const r = lees("#Campagneplanning ");
    expect(r.stukken).toHaveLength(1);
    expect(r.titel).toBe("");
    expect(bestemming(r, bron, V).mist).toBe("titel");
  });
  it("isEenRegel alleen met een bord of persoon", () => {
    expect(isEenRegel(lees("Banner morgen"))).toBe(false);
    expect(isEenRegel(lees("Banner @Nikita"))).toBe(true);
  });
});

describe("de zin vóór Enter", () => {
  const zin = (tekst: string, toegang?: Map<string, Set<string>>) => bestemming(lees(tekst), bron, V, toegang);
  it("zegt bord, groep, dag en wie een melding krijgt", () => {
    expect(zin("Banner #Campagneplanning @Nikita vrijdag").zin).toBe("Item op Campagneplanning › Deze week · vr 25 dec · Nikita van Dam (krijgt een melding)");
    expect(zin("Banner #Campagneplanning @Sanne").zin).toBe("Item op Campagneplanning › Deze week · jij");
    expect(zin("Banner #Campagneplanning").zin).toContain("nog niemand toegewezen");
  });
  it("nooit een to-do voor een ander: eerst een bord", () => {
    expect(zin("Banner @Nikita")).toMatchObject({ mist: "bord", zin: "Op welk bord zet je dit voor Nikita van Dam?" });
    expect(zin("Banner @Sanne").mist).toBeNull();
  });
  it("geen toegang of geen kolom: niet bewaren, wel zeggen waarom", () => {
    expect(zin("Banner #Campagneplanning @Nikita", new Map([["camp", new Set(["s", "l"])]]))).toMatchObject({ mist: "toegang", geenToegang: ["n"] });
    expect(zin("Banner #Campagneplanning @Nikita", new Map([["camp", new Set(["n"])]])).mist).toBeNull();
    expect(zin("Shoot #Foto & video @Nikita").mist).toBe("kolom");
  });
});

describe("de keuzelijst", () => {
  const token = (tekst: string, cursor = tekst.length) => tokenBij(tekst, cursor, lees(tekst).stukken, []);
  it("opent bij # en @ aan het begin van een woord", () => {
    expect(token("Banner #cam")).toMatchObject({ soort: "bord", zoek: "cam" });
    expect(token("Banner @")).toMatchObject({ soort: "persoon", zoek: "" });
    expect(token("Maat # ")).toBeNull();
    expect(token("info@exit")).toBeNull();
  });
  it("sluit achter een chip en na weer tekst maken", () => {
    expect(token("Banner #Campagneplanning ")).toBeNull();
    expect(tokenBij("Banner #Campagneplanning", 24, [], [{ tekst: "#Campagneplanning" }])).toBeNull();
  });
  it("zoekt op elk woord, recent eerst, en wat je collega niet ziet onderaan", () => {
    expect(keuzes(token("x #plan")!, bron, { recent: ["b"] }).map((k) => k.id)).toEqual(["b", "a", "camp"]);
    const met = keuzes(token("x #plan")!, bron, { met: { ids: new Set(["camp"]), naam: "Nikita" } });
    expect(met[0]!.id).toBe("camp");
    expect(met[1]!.hint).toBe("Nikita kan hier niet bij");
    expect(keuzes(token("x @t")!, bron).map((k) => k.id)).toEqual(["t1", "t2"]);
  });
  it("zet de keuze in de tekst en houdt wat erachter staat", () => {
    const t = tokenBij("Banner #cam morgen", 11, [], [])!;
    expect(metKeuze("Banner #cam morgen", t, { soort: "bord", id: "camp", naam: "Campagneplanning" })).toEqual({ tekst: "Banner #Campagneplanning morgen", cursor: 25 });
    expect(metTeken("Banner", "@")).toEqual({ tekst: "Banner @", cursor: 8 });
    expect(metTeken("", "#").tekst).toBe("#");
  });
  it("de tekst zonder de chips", () => {
    const x = "Banner #Campagneplanning @Nikita morgen";
    expect(zonderPlek(x, lees(x).stukken)).toBe("Banner morgen");
  });
});
