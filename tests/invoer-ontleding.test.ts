import { describe, expect, it } from "vitest";
import { nogWeg, parseLine, plakRegels, zoekPersonen, type Opties, type Regel } from "@/lib/invoer-model";
import { formatRepeat } from "@/lib/notes-model";

/** Bouwsteen F5: de ene ontleding van een getypte regel, met een corpus van gewone Nederlandse zinnen en valkuilen. */
const DI = "2026-12-22"; // een dinsdag
const lees = (tekst: string, opties?: Opties, plek = {}) => parseLine(tekst, { vandaag: DI, ...plek }, opties);

/** Kort: "titel | deadline | prioriteit | herhaling" (leeg = niets). */
const kort = (r: Regel) => [r.titel, r.deadline ?? "", r.prioriteit ? ["", "laag", "middel", "hoog"][r.prioriteit] : "", r.herhaling ? formatRepeat(r.herhaling) : ""].join(" | ").replace(/( \| )+$/, "");

const CORPUS: [string, string][] = [
  // Een dag
  ["Bellen met Box morgen", "Bellen met Box | 2026-12-23"],
  ["Morgen Box bellen", "Box bellen | 2026-12-23"],
  ["Vandaag posten", "posten | 2026-12-22"],
  ["Verslag overmorgen af", "Verslag af | 2026-12-24"],
  ["Teammeet dinsdag", "Teammeet | 2026-12-29"],
  ["Vrijdag borrel regelen", "borrel regelen | 2026-12-25"],
  ["Weekplanning op vr", "Weekplanning | 2026-12-25"],
  ["Afspraak op do", "Afspraak | 2026-12-24"],
  ["Sven bellen over stand vrijdag", "Sven bellen over stand | 2026-12-25"],
  ["Evaluatie volgende week", "Evaluatie | 2026-12-28"],
  ["Planning maken begin volgende week", "Planning maken | 2026-12-28"],
  ["Evaluatie volgende week donderdag", "Evaluatie | 2026-12-31"],
  ["Evaluatie woensdag volgende week", "Evaluatie | 2026-12-30"],
  ["Komende vrijdag presenteren", "presenteren | 2026-12-25"],
  ["Pitch aanstaande maandag", "Pitch | 2026-12-28"],
  // Een voorzetsel hoort bij de datum en blijft niet hangen
  ["Rapport af voor vrijdag", "Rapport af | 2026-12-25"],
  ["Declaratie uiterlijk 31 dec", "Declaratie | 2026-12-31"],
  ["Declaratie uiterlijk op 31 dec", "Declaratie | 2026-12-31"],
  ["Kerstkaart tegen donderdag", "Kerstkaart | 2026-12-24"],
  ["Cadeau voor morgen", "Cadeau | 2026-12-23"],
  // Dag en maand
  ["Palet offerte 12 jan", "Palet offerte | 2027-01-12"],
  ["Jaarplan op 3 januari", "Jaarplan | 2027-01-03"],
  ["Beurs 15 sept.", "Beurs | 2027-09-15"],
  ["Planning 5 mei 2028", "Planning | 2028-05-05"],
  ["Kerstactie 24-12", "Kerstactie | 2026-12-24"],
  ["24-12 Kerstactie", "Kerstactie | 2026-12-24"],
  ["Jaarplan 15/1", "Jaarplan | 2027-01-15"],
  ["Terugblik 30 nov", "Terugblik | 2027-11-30"],
  ["3-12 posten", "posten | 2027-12-03"],
  // Een termijn
  ["Offerte nasturen eind van de week", "Offerte nasturen | 2026-12-25"],
  ["Offerte nasturen einde van de week", "Offerte nasturen | 2026-12-25"],
  ["Offerte nasturen aan het eind van de week", "Offerte nasturen | 2026-12-25"],
  ["Offerte eind deze week", "Offerte | 2026-12-25"],
  ["Offerte eind volgende week", "Offerte | 2027-01-01"],
  ["Uren invullen eind van de maand", "Uren invullen | 2026-12-31"],
  ["Box nabellen over 2 weken", "Box nabellen | 2027-01-05"],
  ["Box nabellen over 3 dagen", "Box nabellen | 2026-12-25"],
  ["Box nabellen over drie dagen", "Box nabellen | 2026-12-25"],
  ["Box nabellen over een week", "Box nabellen | 2026-12-29"],
  ["Over 2 maanden evalueren", "evalueren | 2027-02-22"],
  // Een tijd
  ["Banner checken morgen 14:00 !hoog", "Banner checken | 2026-12-23T14:00 | hoog"],
  ["Banner checken morgen om 14:00", "Banner checken | 2026-12-23T14:00"],
  ["Banner checken om 14 uur", "Banner checken | 2026-12-22T14:00"],
  ["Banner checken 14u", "Banner checken | 2026-12-22T14:00"],
  ["Banner checken 14u30", "Banner checken | 2026-12-22T14:30"],
  ["Om 14:00 Sven bellen", "Sven bellen | 2026-12-22T14:00"],
  ["14:00 Sven bellen", "Sven bellen | 2026-12-22T14:00"],
  ["Sven bellen vrijdag 9:30", "Sven bellen | 2026-12-25T09:30"],
  ["Sven bellen vrijdag 9u", "Sven bellen | 2026-12-25T09:00"],
  ["Sven bellen 9u morgen", "Sven bellen | 2026-12-23T09:00"],
  ["Sven bellen morgen 16 uur", "Sven bellen | 2026-12-23T16:00"],
  ["Sven bellen om 3 uur", "Sven bellen | 2026-12-22T15:00"],
  ["Sven bellen om 9 uur", "Sven bellen | 2026-12-22T09:00"],
  ["Sven bellen om 8 uur 's avonds", "Sven bellen | 2026-12-22T20:00"],
  ["Sven bellen om half 3", "Sven bellen | 2026-12-22T14:30"],
  ["Sven bellen om 14.30", "Sven bellen | 2026-12-22T14:30"],
  ["Sven bellen 14.30 uur", "Sven bellen | 2026-12-22T14:30"],
  ["Lunch met Lotte rond 12:30", "Lunch met Lotte | 2026-12-22T12:30"],
  ["Demo 12 jan 10:15", "Demo | 2027-01-12T10:15"],
  ["Demo 10:15 op 12 januari !!", "Demo | 2027-01-12T10:15 | hoog"],
  ["Demo over 2 weken om 11 uur", "Demo | 2027-01-05T11:00"],
  // Prioriteit
  ["Reel posten !hoog", "Reel posten |  | hoog"],
  ["Reel posten !! morgen", "Reel posten | 2026-12-23 | hoog"],
  ["Offerte !2", "Offerte |  | middel"],
  ["Mappen opruimen !laag", "Mappen opruimen |  | laag"],
  // Herhaling
  ["Weekplanning elke maandag", "Weekplanning | 2026-12-28 |  | FREQ=WEEKLY;INTERVAL=1;BYDAY=MO"],
  ["Standup elke werkdag 9:30", "Standup | 2026-12-22T09:30 |  | FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR"],
  ["Planten water geven elke 3 dagen", "Planten water geven | 2026-12-22 |  | FREQ=DAILY;INTERVAL=3"],
  ["Rapport elke week op vrijdag !hoog", "Rapport | 2026-12-25 | hoog | FREQ=WEEKLY;INTERVAL=1;BYDAY=FR"],
  ["Een-op-een elke 2 weken op ma", "Een-op-een | 2026-12-28 |  | FREQ=WEEKLY;INTERVAL=2;BYDAY=MO"],
  ["Huur maandelijks", "Huur | 2026-12-22 |  | FREQ=MONTHLY;INTERVAL=1"],
  ["Domeinnaam verlengen elk jaar", "Domeinnaam verlengen | 2026-12-22 |  | FREQ=YEARLY;INTERVAL=1"],
  // Valkuilen: dit blijft tekst
  ["maandagactie uitwerken", "maandagactie uitwerken"],
  ["Morgenster ontwerp", "Morgenster ontwerp"],
  ["do de was", "do de was"],
  ["Check de to do lijst", "Check de to do lijst"],
  ["Bel ma", "Bel ma"],
  ["Weekplanning vr", "Weekplanning vr"],
  ["Zo snel mogelijk posten", "Zo snel mogelijk posten"],
  ["Op zo snel mogelijk zetten", "Op zo snel mogelijk zetten"],
  ["Goede morgen mail schrijven", "Goede morgen mail schrijven"],
  ["Trends vandaag de dag", "Trends vandaag de dag"],
  ["Notulen van vrijdag uitwerken", "Notulen van vrijdag uitwerken"],
  ["Cijfers van vandaag delen", "Cijfers van vandaag delen"],
  ["Afgelopen vrijdag nabespreken", "Afgelopen vrijdag nabespreken"],
  ["Vakantie maandag t/m woensdag", "Vakantie maandag t/m woensdag"],
  ["Actie loopt tot vrijdag", "Actie loopt tot vrijdag"],
  ["#1 prio bespreken", "#1 prio bespreken"],
  ["Klant bellen om 5 redenen", "Klant bellen om 5 redenen"],
  ["3-2 gewonnen", "3-2 gewonnen"],
  ["Uitslag 3-2 delen", "Uitslag 3-2 delen"],
  ["1-1 met Sven", "1-1 met Sven"],
  ["2-3 opties bedenken", "2-3 opties bedenken"],
  ["24/7 bereikbaar zijn", "24/7 bereikbaar zijn"],
  ["3/4 van de dozen tellen", "3/4 van de dozen tellen"],
  ["Factuur 31-2", "Factuur 31-2"],
  ["Factuur 30 feb", "Factuur 30 feb"],
  ["Reel 32-13", "Reel 32-13"],
  ["Stuur 2 mails", "Stuur 2 mails"],
  ["Reel in 9:16 maken", "Reel in 9:16 maken"],
  ["Banner 16:9 maken", "Banner 16:9 maken"],
  ["1:1 met Lotte", "1:1 met Lotte"],
  ["3u vergaderen", "3u vergaderen"],
  ["16 uur werk inplannen", "16 uur werk inplannen"],
  ["Contract 32u per week", "Contract 32u per week"],
  ["Overleg 10:00-11:00 voorbereiden", "Overleg 10:00-11:00 voorbereiden"],
  ["Overleg 10:00 - 11:00 voorbereiden", "Overleg 10:00 - 11:00 voorbereiden"],
  ["Winkel open tot 17:00", "Winkel open tot 17:00"],
  ["Video van 14:30 min knippen", "Video van 14:30 min knippen"],
  ["Tijd 25:00 melden", "Tijd 25:00 melden"],
  ["Prijs 14.99 checken", "Prijs 14.99 checken"],
  ["Artikel 12.34.56 zoeken", "Artikel 12.34.56 zoeken"],
  ["Blog over een week vakantie", "Blog over een week vakantie"],
  ["Weekendactie bedenken", "Weekendactie bedenken"],
  ["Dagelijkse cijfers delen", "Dagelijkse cijfers delen"],
  ["Elkeen bellen", "Elkeen bellen"],
  ["Wauw!hoog", "Wauw!hoog"],
  ["Moodboard maken", "Moodboard maken"],
  // Alleen een herkenning en verder niets: tekst, anders is er geen naam
  ["morgen", "morgen"],
  ["morgen 14:00", "morgen 14:00"],
  ["elke dag", "elke dag"],
  ["!!", "!!"],
];

describe("parseLine: het corpus", () => {
  it("heeft ruim honderd zinnen", () => expect(CORPUS.length).toBeGreaterThan(100));
  it.each(CORPUS)("%s", (tekst, verwacht) => expect(kort(lees(tekst))).toBe(verwacht));

  it("elk stuk wijst precies naar zijn tekst, zonder overlap", () => {
    for (const [tekst] of CORPUS) {
      const { stukken } = lees(tekst, { labels: true });
      stukken.forEach((s, i) => {
        expect(tekst.slice(s.begin, s.eind)).toBe(s.tekst);
        expect(s.tekst.trim()).toBe(s.tekst);
        if (i) expect(s.begin).toBeGreaterThanOrEqual(stukken[i - 1]!.eind);
      });
    }
  });
});

describe("parseLine: weer tekst", () => {
  const zin = "Banner checken morgen 14:00 !hoog";
  it("haalt één stuk weg en laat de rest staan", () => {
    expect(kort(lees(zin, { weg: [{ tekst: "morgen" }] }))).toBe("Banner checken morgen | 2026-12-22T14:00 | hoog");
    expect(kort(lees(zin, { weg: [{ tekst: "14:00" }] }))).toBe("Banner checken 14:00 | 2026-12-23 | hoog");
    expect(kort(lees(zin, { weg: [{ tekst: "morgen" }, { tekst: "14:00" }, { tekst: "!hoog" }] }))).toBe(zin);
  });
  it("het hele stuk wordt tekst, niet een kleiner stuk eruit", () => {
    expect(kort(lees("Evaluatie volgende week vrijdag", { weg: [{ tekst: "volgende week vrijdag" }] }))).toBe("Evaluatie volgende week vrijdag");
  });
  it("hetzelfde woord twee keer: eerst het eerste, dan het tweede", () => {
    const twee = "Mail morgen over morgen";
    expect(lees(twee, { weg: [{ tekst: "morgen" }] }).stukken[0]).toMatchObject({ begin: 17, soort: "dag" });
    expect(kort(lees(twee, { weg: [{ tekst: "morgen" }, { tekst: "morgen" }] }))).toBe(twee);
  });
  it("vergeet het zodra het woord weg is, zodat opnieuw typen weer telt", () => {
    const weg = [{ tekst: "morgen" }];
    expect(nogWeg("Mail morgen", weg)).toBe(weg);
    expect(nogWeg("Mail morg", weg)).toEqual([]);
    expect(nogWeg("Mail morgenster", weg)).toEqual([]);
  });
});

describe("parseLine: de plek bepaalt de standaard", () => {
  it("de dag van het vak, tenzij je zelf iets zegt", () => {
    expect(lees("Box bellen", {}, { dag: "2026-12-23" })).toMatchObject({ deadline: "2026-12-23", stukken: [] });
    expect(lees("Box bellen vrijdag", {}, { dag: "2026-12-23" }).deadline).toBe("2026-12-25");
    expect(lees("Box bellen 14:00", {}, { dag: "2026-12-23" }).deadline).toBe("2026-12-23T14:00");
  });
  it("zonder dag op Mijn dag; met een dag of tijd niet", () => {
    expect(lees("Box bellen", {}, { mijnDag: true })).toMatchObject({ deadline: null, mijnDag: true });
    expect(lees("Box bellen morgen", {}, { mijnDag: true }).mijnDag).toBe(false);
    expect(lees("Box bellen 14:00", {}, { mijnDag: true })).toMatchObject({ deadline: "2026-12-22T14:00", mijnDag: false });
  });
  it("een tijd die vandaag al voorbij is, wordt morgen", () => {
    expect(lees("Box bellen 14:00", {}, { nu: "13:00" }).deadline).toBe("2026-12-22T14:00");
    expect(lees("Box bellen 14:00", {}, { nu: "15:00" }).deadline).toBe("2026-12-23T14:00");
  });
  it("in het weekend is eind van de week de volgende vrijdag", () => {
    expect(parseLine("Offerte eind van de week", { vandaag: "2026-12-25" }).dag).toBe("2026-12-25");
    expect(parseLine("Offerte eind van de week", { vandaag: "2026-12-26" }).dag).toBe("2027-01-01");
  });
});

describe("parseLine: wat een plek leest", () => {
  it("zonder datums blijft een notitie zoals je hem typt, met labels", () => {
    const r = lees("Idee voor morgen #Klant #klant #1 !hoog", { datum: false, labels: true });
    expect(r).toMatchObject({ titel: "Idee voor morgen #1", labels: ["Klant"], deadline: null, prioriteit: 3 });
  });
  it("een tijd alleen naast een dag", () => {
    expect(kort(lees("Vergadering 14:00", { tijd: "metDag" }))).toBe("Vergadering 14:00");
    expect(kort(lees("Vergadering morgen 14:00", { tijd: "metDag" }))).toBe("Vergadering | 2026-12-23T14:00");
  });
  it("zonder herhaling wordt elke vrijdag geen losse vrijdag", () => {
    expect(kort(lees("Standup elke vrijdag", { herhaling: false }))).toBe("Standup elke vrijdag");
  });
});

describe("zoekPersonen: @naam op een bord", () => {
  const mensen = [
    { id: "s1", name: "Sanne de Vries" }, { id: "s2", name: "Sanne Smit" }, { id: "n", name: "Nikki Jansen" }, { id: "j", name: "José Prins" }, { id: "l", name: "Lotte Smit" },
  ];
  const wie = (tekst: string) => {
    const r = lees(tekst, { zoekers: [zoekPersonen(mensen)], prioriteit: false, herhaling: false, tijd: "metDag" });
    return [r.titel, r.personen.join(","), r.dag ?? ""].join(" | ");
  };
  it.each([
    ["Banner checken morgen @Nikki", "Banner checken | n | 2026-12-23"],
    ["Banner checken @nik", "Banner checken | n | "],
    ["@lotte banner checken", "banner checken | l | "],
    ["Banner @Nikki @Lotte", "Banner | n,l | "],
    ["Banner @Nikki Jansen", "Banner | n | "],
    ["Banner @jose", "Banner | j | "],
    ["Banner @Sanne", "Banner @Sanne |  | "],
    ["Banner @Sanne Smit nakijken", "Banner nakijken | s2 | "],
    ["Banner @Sanne de Vries nakijken", "Banner nakijken | s1 | "],
    ["Banner @Sanne Vries nakijken", "Banner nakijken | s1 | "],
    ["Banner @ni", "Banner @ni |  | "],
    ["Mail naar info@exit.test", "Mail naar info@exit.test |  | "],
    ["Mail @ info", "Mail @ info |  | "],
    ["@Nikki", "@Nikki |  | "],
  ])("%s", (tekst, verwacht) => expect(wie(tekst)).toBe(verwacht));
});

describe("plakRegels", () => {
  it("maakt van regels namen, zonder lege regels en opsommingstekens", () => {
    expect(plakRegels("Folder\r\n\r\n- Banner\n2. Reel\n")).toEqual({ regels: ["Folder", "Banner", "Reel"], kolommen: false });
  });
  it("uit Excel is de eerste kolom de naam", () => {
    expect(plakRegels("Folder\t12-1\tSven\nBanner\t13-1\tKim")).toEqual({ regels: ["Folder", "Banner"], kolommen: true });
  });
  it("één regel plak je gewoon", () => expect(plakRegels("Folder\n")).toBeNull());
});
