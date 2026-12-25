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
  ["Stef bellen over stand vrijdag", "Stef bellen over stand | 2026-12-25"],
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
  ["Om 14:00 Stef bellen", "Stef bellen | 2026-12-22T14:00"],
  ["14:00 Stef bellen", "Stef bellen | 2026-12-22T14:00"],
  ["Stef bellen vrijdag 9:30", "Stef bellen | 2026-12-25T09:30"],
  ["Stef bellen vrijdag 9u", "Stef bellen | 2026-12-25T09:00"],
  ["Stef bellen 9u morgen", "Stef bellen | 2026-12-23T09:00"],
  ["Stef bellen morgen 16 uur", "Stef bellen | 2026-12-23T16:00"],
  ["Stef bellen om 3 uur", "Stef bellen | 2026-12-22T15:00"],
  ["Stef bellen om 9 uur", "Stef bellen | 2026-12-22T09:00"],
  ["Stef bellen om 8 uur 's avonds", "Stef bellen | 2026-12-22T20:00"],
  ["Stef bellen om half 3", "Stef bellen | 2026-12-22T14:30"],
  ["Stef bellen om 14.30", "Stef bellen | 2026-12-22T14:30"],
  ["Stef bellen 14.30 uur", "Stef bellen | 2026-12-22T14:30"],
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
  ["1-1 met Stef", "1-1 met Stef"],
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
  // Tweede ronde (M1): zinnen van de werkvloer, met samengestelde dagen, leestekens, rijen dagen en feestdagen
  ["Feed Google Shopping nalopen morgenochtend", "Feed Google Shopping nalopen | 2026-12-23"],
  ["Overleg met Simba maandagmiddag 14:00", "Overleg met Simba | 2026-12-28T14:00"],
  ["Productfoto's trampoline uitzoeken voor 8 januari", "Productfoto's trampoline uitzoeken | 2027-01-08"],
  ["Box 4 rijders doos bellen", "Box 4 rijders doos bellen"],
  ["Voorraad check elke maandag 9:00", "Voorraad check | 2026-12-28T09:00 |  | FREQ=WEEKLY;INTERVAL=1;BYDAY=MO"],
  ["Elke dag de mailbox legen", "de mailbox legen | 2026-12-22 |  | FREQ=DAILY;INTERVAL=1"],
  ["Levertijd 3 weken doorgeven", "Levertijd 3 weken doorgeven"],
  ["Klant wil binnen 2 dagen antwoord", "Klant wil binnen 2 dagen antwoord"],
  ["Over 3 dagen nabellen", "nabellen | 2026-12-25"],
  ["Nieuwsbrief wk 3 klaarzetten", "Nieuwsbrief wk 3 klaarzetten"],
  ["Q1 planning maken", "Q1 planning maken"],
  ["Rapport 2026 afronden", "Rapport 2026 afronden"],
  ["Banner 300x250 maken", "Banner 300x250 maken"],
  ["Prijs van 14,95 naar 12,95", "Prijs van 14,95 naar 12,95"],
  ["EXIT Lotus 305 cm bestellen", "EXIT Lotus 305 cm bestellen"],
  ["Trampoline 10ft op voorraad", "Trampoline 10ft op voorraad"],
  ["Artikel 12.34.56 controleren", "Artikel 12.34.56 controleren"],
  ["Meeting 13u met Kim", "Meeting met Kim | 2026-12-22T13:00"],
  ["Meeting om 9 uur", "Meeting | 2026-12-22T09:00"],
  ["Vergadering dinsdag 10:00-11:00", "Vergadering 10:00-11:00 | 2026-12-29"],
  ["Maandagmorgen koffie halen", "koffie halen | 2026-12-28"],
  ["Zaterdag opruimen", "opruimen | 2026-12-26"],
  ["Weekend dienst regelen", "Weekend dienst regelen"],
  ["Black Friday bannerset maken", "Black Friday bannerset maken"],
  ["Goede vrijdag openingstijden aanpassen", "Goede vrijdag openingstijden aanpassen"],
  ["Vrijdagmiddagborrel regelen", "Vrijdagmiddagborrel regelen"],
  ["Zondagskrant advertentie checken", "Zondagskrant advertentie checken"],
  ["Vandaag nog Stef mailen", "nog Stef mailen | 2026-12-22"],
  ["Donderdag aanstaande demo", "demo | 2026-12-24"],
  ["Uiterlijk morgen 12:00 offerte", "offerte | 2026-12-23T12:00"],
  ["Einde maand factureren", "factureren | 2026-12-31"],
  ["Eind van de week opleveren", "opleveren | 2026-12-25"],
  ["Eind januari evalueren", "Eind januari evalueren"],
  ["Begin februari campagne live", "Begin februari campagne live"],
  ["Volgende maand contract verlengen", "Volgende maand contract verlengen"],
  ["Over een maand opnieuw kijken", "Over een maand opnieuw kijken"],
  ["1 februari 2027 start stagiair", "start stagiair | 2027-02-01"],
  ["01-02-2027 start stagiair", "start stagiair | 2027-02-01"],
  ["1/2 pagina advertentie", "1/2 pagina advertentie"],
  ["2 van de 5 filmpjes af", "2 van de 5 filmpjes af"],
  ["Top 10 zoekwoorden april", "Top 10 zoekwoorden april"],
  ["Mei-actie voorbereiden", "Mei-actie voorbereiden"],
  ["Mart bellen", "Mart bellen"],
  ["Julia een berichtje sturen", "Julia een berichtje sturen"],
  ["Augustus terugkoppelen", "Augustus terugkoppelen"],
  ["Mail 24 dec nieuwsbrief !!", "Mail nieuwsbrief | 2026-12-24 | hoog"],
  ["Offerte !hoog morgen", "Offerte | 2026-12-23 | hoog"],
  ["Samples !laag", "Samples |  | laag"],
  ["Bellen vrijdag 14:00!", "Bellen | 2026-12-25T14:00"],
  ["Vergadering verplaatst naar woensdag", "Vergadering verplaatst naar woensdag"],
  ["Verplaats de demo van dinsdag naar donderdag", "Verplaats de demo van dinsdag naar donderdag"],
  ["Post inplannen 25/12 10:00", "Post inplannen | 2026-12-25T10:00"],
  ["Zoekterm \"morgen\" toevoegen", "Zoekterm \"morgen\" toevoegen"],
  ["Jumparena 5 m bestellen", "Jumparena 5 m bestellen"],
  ["Elke 2 weken voorraad tellen", "voorraad tellen | 2026-12-22 |  | FREQ=WEEKLY;INTERVAL=2"],
  ["Elke eerste maandag rapport", "Elke eerste maandag rapport"],
  ["Elke maand op de 1e facturen", "facturen | 2027-01-01 |  | FREQ=MONTHLY;INTERVAL=1"],
  ["Tweede kerstdag dienst", "Tweede kerstdag dienst"],
  ["Oudjaarsdag openingstijden", "Oudjaarsdag openingstijden"],
  ["Half 3 koffie met Lotte", "Half 3 koffie met Lotte"],
  ["Kwart over 2 bellen", "Kwart over 2 bellen"],
  ["14:00 bellen met Box", "bellen met Box | 2026-12-22T14:00"],
  ["Morgen, Box terugbellen", "Box terugbellen | 2026-12-23"],
  ["Rapport sturen vrijdag.", "Rapport sturen | 2026-12-25"],
  ["Dienst maandag, dinsdag en woensdag", "Dienst maandag, dinsdag en woensdag"],
  ["Bellen vrijdag of maandag", "Bellen vrijdag of maandag"],
  ["Kan Kim vrijdag?", "Kan Kim vrijdag?"],
  ["Morgen 9.30 overleg", "overleg | 2026-12-23T09:30"],
  ["Betaal 12.95 morgen", "Betaal 12.95 | 2026-12-23"],
  ["Vanmiddag 15:00 pakket ophalen", "pakket ophalen | 2026-12-22T15:00"],
  ["Vanavond nieuwsbrief nalezen", "nieuwsbrief nalezen | 2026-12-22"],
  ["Factuur 3 maart 2025 betalen", "Factuur 3 maart 2025 betalen"],
  ["Factuur 12-01-2025 betalen", "Factuur 12-01-2025 betalen"],
  ["Beurs 12/03/2027 voorbereiden", "Beurs voorbereiden | 2027-03-12"],
  ["Overmorgenochtend ophalen", "ophalen | 2026-12-24"],
  ["Vrijdagmiddag 3 uur borrel", "borrel | 2026-12-25T15:00"],
  ["Einde week voorraad tellen", "voorraad tellen | 2026-12-25"],
  ["Witte donderdag dicht", "Witte donderdag dicht"],
  ["Elke laatste vrijdag opruimen", "Elke laatste vrijdag opruimen"],
  ["Elke maand op de 15e facturen", "facturen | 2027-01-15 |  | FREQ=MONTHLY;INTERVAL=1"],
  ["Afspraak 24-12 10:30 bij Box", "Afspraak bij Box | 2026-12-24T10:30"],
  ["Verlof 24-12 t/m 2-1 aanvragen", "Verlof 24-12 t/m 2-1 aanvragen"],
  ["Levering van 5 januari naar 12 januari", "Levering van 5 januari naar 12 januari"],
  ["Sjabloon v1.10 morgen testen", "Sjabloon v1.10 testen | 2026-12-23"],
  ["Test 1.2.3 uitrollen", "Test 1.2.3 uitrollen"],
  ["Rond 11 januari proefdruk", "proefdruk | 2027-01-11"],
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
    { id: "s1", name: "Sanne de Vries" }, { id: "s2", name: "Sanne Smit" }, { id: "n", name: "Nikita Jansen" }, { id: "j", name: "José Prins" }, { id: "l", name: "Lotte Smit" },
  ];
  const wie = (tekst: string) => {
    const r = lees(tekst, { zoekers: [zoekPersonen(mensen)], prioriteit: false, herhaling: false, tijd: "metDag" });
    return [r.titel, r.personen.join(","), r.dag ?? ""].join(" | ");
  };
  it.each([
    ["Banner checken morgen @Nikita", "Banner checken | n | 2026-12-23"],
    ["Banner checken @nik", "Banner checken | n | "],
    ["@lotte banner checken", "banner checken | l | "],
    ["Banner @Nikita @Lotte", "Banner | n,l | "],
    ["Banner @Nikita Jansen", "Banner | n | "],
    ["Banner @jose", "Banner | j | "],
    ["Banner @Sanne", "Banner @Sanne |  | "],
    ["Banner @Sanne Smit nakijken", "Banner nakijken | s2 | "],
    ["Banner @Sanne de Vries nakijken", "Banner nakijken | s1 | "],
    ["Banner @Sanne Vries nakijken", "Banner nakijken | s1 | "],
    ["Banner @ni", "Banner @ni |  | "],
    ["Mail naar info@exit.test", "Mail naar info@exit.test |  | "],
    ["Mail @ info", "Mail @ info |  | "],
    ["@Nikita", "@Nikita |  | "],
  ])("%s", (tekst, verwacht) => expect(wie(tekst)).toBe(verwacht));
});

describe("plakRegels", () => {
  it("maakt van regels namen, zonder lege regels en opsommingstekens", () => {
    expect(plakRegels("Folder\r\n\r\n- Banner\n2. Reel\n")).toEqual({ regels: ["Folder", "Banner", "Reel"], kolommen: false });
  });
  it("uit Excel is de eerste kolom de naam", () => {
    expect(plakRegels("Folder\t12-1\tStef\nBanner\t13-1\tKim")).toEqual({ regels: ["Folder", "Banner"], kolommen: true });
  });
  it("één regel plak je gewoon", () => expect(plakRegels("Folder\n")).toBeNull());
});
