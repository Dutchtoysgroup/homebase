/**
 * De inhoud van de paginasjablonen per team (Labs: sjablonen). Eigen teksten; welke onderdelen werken, komt uit het
 * onderzoek in docs/ux-oplevering/sjablonen.md. Er staat niets uit een sjabloon van een ander in.
 *
 * Eén beschrijving geeft twee dingen: de lege pagina die je invult, en het ingevulde voorbeeld in het inklapbare blok
 * bovenaan. Regels voor een nieuw sjabloon (tests/paginasjablonen.test.ts bewaakt ze):
 *  - één doel, hooguit zeven kopjes, en een tabel hooguit drie kolommen (dat past op een telefoon);
 *  - een uitleg in een paar zinnen, en bij elk kopje dat je zelf invult een voorbeeld;
 *  - voorbeelden zijn verzonnen. De repository is openbaar: geen echte namen, bedragen, klanten of afspraken.
 */
export const CATEGORIEEN = ["algemeen", "marketing", "verkoop", "klantenservice", "finance", "automatisering", "product", "mensen"] as const;
export type Categorie = (typeof CATEGORIEEN)[number];

export type Sectie = { kop: string } & (
  | { soort: "tekst" | "lijst" | "stappen" | "vink"; voorbeeld: string[] }
  /** Regels die meteen bruikbaar zijn en dus op de pagina zelf staan. */
  | { soort: "vink" | "lijst"; vast: string[] }
  | { soort: "tabel"; kolommen: string[]; voorbeeld: string[][]; rijen?: string[] }
);

export interface Sjabloon {
  naam: string;
  icoon: string;
  categorie: Categorie;
  /** Eén zin voor de keuzelijst: wanneer gebruik je dit? */
  kort: string;
  /** Titel van de pagina; {datum} en {maand} worden ingevuld. Eindigt hij op een spatie, dan typ je er zelf iets achter. */
  titel: string;
  /** Zo gebruik je het, in een paar zinnen. */
  uitleg: string;
  /** Woorden waarop je het ook vindt, in de zoekbalk en in de titel die je typt. */
  woorden: string[];
  secties: Sectie[];
}

export const SJABLONEN = {
  // --- Voor elk team ---------------------------------------------------------------------------------------------
  notulen: {
    naam: "Notulen", icoon: "📝", categorie: "algemeen", titel: "Notulen {datum}",
    kort: "Voor een overleg waar besluiten of acties uit komen.",
    uitleg: "Zet de agenda er vooraf in en deel de pagina. Schrijf tijdens het overleg alleen besluiten en acties op. Noem met @ wie iets doet.",
    woorden: ["vergadering", "overleg", "meeting", "agenda", "weekstart"],
    secties: [
      { kop: "Aanwezig", soort: "tekst", voorbeeld: ["Sam, Noor en Milan"] },
      { kop: "Agenda", soort: "stappen", voorbeeld: ["Voorraad voor het voorjaar", "Planning van de fotoshoot"] },
      { kop: "Besluiten", soort: "lijst", voorbeeld: ["We starten de voorjaarscampagne een week eerder, omdat de voorraad al binnen is."] },
      { kop: "Actiepunten", soort: "vink", voorbeeld: ["Noor past de planning aan, vrijdag klaar", "Milan boekt de locatie, volgende week dinsdag"] },
    ],
  },
  projectplan: {
    naam: "Projectplan", icoon: "🧭", categorie: "algemeen", titel: "Projectplan ",
    kort: "Alles wat iedereen moet weten voordat je begint, op één pagina.",
    uitleg: "Vul dit in vóór de start en loop het samen door. Kun je \"Wanneer is het gelukt?\" niet invullen, dan is het nog te vroeg om te beginnen.",
    woorden: ["project", "kickoff", "charter", "aanpak", "start", "plan"],
    secties: [
      { kop: "Waarom doen we dit?", soort: "tekst", voorbeeld: ["Klanten bellen vaak over de montage. Met betere video's kunnen ze zelf verder en houden wij tijd over."] },
      { kop: "Wanneer is het gelukt?", soort: "lijst", voorbeeld: ["Voor de tien meest verkochte producten staat er een video online.", "Een derde minder vragen over montage in juni."] },
      { kop: "Wat hoort er niet bij?", soort: "lijst", voorbeeld: ["Nieuwe papieren handleidingen."] },
      { kop: "Wie doet wat?", soort: "tabel", kolommen: ["Wie", "Rol"], voorbeeld: [["Noor", "Trekt het project en beslist"], ["Milan", "Maakt de video's"], ["Sam", "Controleert of de uitleg klopt"]] },
      { kop: "Mijlpalen", soort: "tabel", kolommen: ["Wat", "Wanneer"], voorbeeld: [["Eerste video klaar", "15 februari"], ["Alle video's online", "1 april"]] },
      { kop: "Wat kan er misgaan?", soort: "tabel", kolommen: ["Risico", "Wat doen we dan?"], voorbeeld: [["Slecht weer op de opnamedag", "Reservedag een week later"]] },
      { kop: "Eerste stappen", soort: "vink", voorbeeld: ["Lijst maken van de tien producten", "Opnamedagen prikken"] },
    ],
  },
  werkinstructie: {
    naam: "Werkinstructie", icoon: "📋", categorie: "algemeen", titel: "Werkinstructie ",
    kort: "Zo doen we het hier, zodat een collega het kan overnemen.",
    uitleg: "Schrijf mee terwijl je de taak zelf doet: één handeling per stap. Laat daarna iemand die het nooit deed de stappen volgen. Waar die vastloopt, mist er iets.",
    woorden: ["sop", "proces", "handleiding", "instructie", "procedure", "stappenplan", "uitleg"],
    secties: [
      { kop: "Wanneer doe je dit?", soort: "tekst", voorbeeld: ["Elke maandagochtend, voordat de nieuwe aanbiedingen live gaan."] },
      { kop: "Wat heb je nodig?", soort: "lijst", voorbeeld: ["Toegang tot het beheer van de webshop", "De prijslijst van deze week"] },
      { kop: "Stappen", soort: "stappen", voorbeeld: ["Open de prijslijst en filter op \"actie\".", "Pas per product de actieprijs en de einddatum aan.", "Bekijk drie producten in de webshop en controleer de prijs."] },
      { kop: "Hoe weet je dat het goed is?", soort: "lijst", voorbeeld: ["De actieprijs staat op de productpagina én in de winkelwagen."] },
      { kop: "Gaat er iets mis?", soort: "tabel", kolommen: ["Wat je ziet", "Wat je doet"], voorbeeld: [["De oude prijs staat er nog", "Wacht tien minuten en ververs de pagina"]] },
    ],
  },
  teampagina: {
    naam: "Teampagina", icoon: "🏠", categorie: "algemeen", titel: "Welkom bij ons team",
    kort: "Eén startpunt: wat doet dit team, wie is wie en waar staat wat.",
    uitleg: "Houd hem kort en verwijs met @ naar borden en pagina's. Eén keer per kwartaal nalopen is genoeg.",
    woorden: ["wiki", "team", "welkom", "startpagina", "home", "overzicht"],
    secties: [
      { kop: "Wat doen wij?", soort: "tekst", voorbeeld: ["Wij zorgen dat klanten onze producten vinden, begrijpen en kiezen."] },
      { kop: "Wie doet wat?", soort: "tabel", kolommen: ["Wie", "Waarvoor"], voorbeeld: [["Noor", "Campagnes en nieuwsbrief"], ["Milan", "Foto en video"]] },
      { kop: "Waar staat wat?", soort: "lijst", voorbeeld: ["Onze planning: het bord Campagnes (typ @ om ernaar te verwijzen)", "Foto's: de map Beeld in Box"] },
      { kop: "Vaste momenten", soort: "lijst", voorbeeld: ["Maandag 9.30 uur: weekstart, een kwartier"] },
      { kop: "Zo vraag je iets aan ons", soort: "tekst", voorbeeld: ["Zet je vraag op het bord Aanvragen. Haast? Bel even."] },
    ],
  },
  besluit: {
    naam: "Besluit voorleggen", icoon: "⚖️", categorie: "algemeen", titel: "Besluit ",
    kort: "Een keuze helder voorleggen, zodat er snel een antwoord komt.",
    uitleg: "Begin met je eigen advies. Geef twee of drie opties, met \"niets doen\" als één ervan. Vul onderaan in wat er besloten is, dan vind je later terug waarom.",
    woorden: ["beslissing", "keuze", "voorstel", "akkoord", "opties", "memo"],
    secties: [
      { kop: "Wat moet er besloten worden, en voor wanneer?", soort: "tekst", voorbeeld: ["Verlengen we de zomeractie met twee weken? Graag antwoord vóór donderdag."] },
      { kop: "Mijn advies", soort: "tekst", voorbeeld: ["Verlengen met één week. Dan is de voorraad op en houden we de prijs daarna vast."] },
      { kop: "Opties", soort: "tabel", kolommen: ["Optie", "Voor", "Tegen"], voorbeeld: [["Niet verlengen", "Hogere marge", "Restvoorraad blijft liggen"], ["Eén week", "Voorraad op", "Extra werk aan banners"]] },
      { kop: "Besluit", soort: "tekst", voorbeeld: ["Eén week verlengen. Besloten op 12 juli door Noor."] },
    ],
  },
  terugblik: {
    naam: "Terugblik", icoon: "🔁", categorie: "algemeen", titel: "Terugblik ",
    kort: "Na een project of drukke periode: wat houden we, wat doen we anders?",
    uitleg: "Laat iedereen eerst vijf minuten zelf invullen en bespreek daarna. Kies hooguit drie dingen die je echt anders gaat doen.",
    woorden: ["retrospective", "evaluatie", "evalueren", "retro", "lessen", "nabespreking"],
    secties: [
      { kop: "Wat ging goed?", soort: "lijst", voorbeeld: ["De planning stond een maand vooraf vast."] },
      { kop: "Wat kan beter?", soort: "lijst", voorbeeld: ["Beelden kwamen te laat binnen, waardoor de nieuwsbrief een dag later ging."] },
      { kop: "Wat verraste ons?", soort: "lijst", voorbeeld: ["De korte video's deden het beter dan de foto's."] },
      { kop: "Dit doen we anders", soort: "vink", voorbeeld: ["Beeld twee weken vooraf klaar, Milan bewaakt dit"] },
    ],
  },
  idee: {
    naam: "Idee uitwerken", icoon: "💡", categorie: "algemeen", titel: "Idee ",
    kort: "Van losse gedachte naar iets wat je kunt laten zien.",
    uitleg: "Een halve pagina is genoeg. Bedenk vooral hoe je het klein kunt proberen, dan weet je snel of het werkt.",
    woorden: ["idee", "brainstorm", "concept", "voorstel"],
    secties: [
      { kop: "Het idee in één zin", soort: "tekst", voorbeeld: ["Klanten kunnen hun eigen buitenspeelplaats insturen als foto."] },
      { kop: "Voor wie, en wat hebben ze eraan?", soort: "tekst", voorbeeld: ["Ouders die nog twijfelen: ze zien hoe het in een gewone tuin staat."] },
      { kop: "Hoe proberen we het klein?", soort: "tekst", voorbeeld: ["Tien klanten mailen en vragen om een foto."] },
      { kop: "Volgende stappen", soort: "vink", voorbeeld: ["Mailtekst schrijven", "Tien klanten kiezen"] },
    ],
  },
  logboek: {
    naam: "Logboek", icoon: "📓", categorie: "algemeen", titel: "Logboek",
    kort: "Per dag kort opschrijven wat je deed en leerde.",
    uitleg: "Twee minuten aan het einde van je dag is genoeg. Typ /logboek voor een nieuwe dag met de datum erbij.",
    woorden: ["dagboek", "stage", "verslag", "dag"],
    secties: [
      { kop: "Gedaan", soort: "lijst", voorbeeld: ["Drie productteksten geschreven en laten nakijken."] },
      { kop: "Geleerd", soort: "lijst", voorbeeld: ["Een korte titel werkt op de telefoon beter."] },
      { kop: "Morgen eerst", soort: "vink", voorbeeld: ["Feedback op de teksten verwerken"] },
    ],
  },

  // --- Marketing -------------------------------------------------------------------------------------------------
  campagnebriefing: {
    naam: "Campagnebriefing", icoon: "📣", categorie: "marketing", titel: "Campagnebriefing ",
    kort: "Doel, doelgroep, boodschap en kanalen, voordat er iets gemaakt wordt.",
    uitleg: "Vul eerst het doel en de boodschap in; de rest volgt daaruit. Laat de briefing goedkeuren voordat iemand beeld of tekst maakt.",
    woorden: ["campagne", "briefing", "brief", "actie", "marketing"],
    secties: [
      { kop: "Doel", soort: "tekst", voorbeeld: ["Meer bezoekers op de trampolinepagina's: 20% meer dan vorig voorjaar."] },
      { kop: "Voor wie?", soort: "tekst", voorbeeld: ["Ouders met kinderen van 4 tot 10 jaar en een kleine tuin."] },
      { kop: "De boodschap in één zin", soort: "tekst", voorbeeld: ["Ook in een kleine tuin kun je groot spelen."] },
      { kop: "Kanalen en materiaal", soort: "tabel", kolommen: ["Kanaal", "Wat maken we?", "Klaar op"], voorbeeld: [["Instagram", "Drie korte video's", "1 maart"], ["Nieuwsbrief", "Eén mail met kleine modellen", "4 maart"]] },
      { kop: "Budget en looptijd", soort: "tekst", voorbeeld: ["€ 1.000, van 5 tot en met 26 maart."] },
      { kop: "Zo meten we het", soort: "lijst", voorbeeld: ["Bezoekers op de pagina's, elke maandag", "Bestellingen met de actiecode"] },
      { kop: "Eerste stappen", soort: "vink", voorbeeld: ["Beeld aanvragen", "Actiecode laten maken"] },
    ],
  },
  contentbriefing: {
    naam: "Contentbriefing", icoon: "✍️", categorie: "marketing", titel: "Contentbriefing ",
    kort: "Voor een blog of landingspagina die goed vindbaar is.",
    uitleg: "Schrijf eerst op welke vraag de lezer heeft. Loop het lijstje onderaan na vlak voordat je publiceert.",
    woorden: ["blog", "seo", "artikel", "landingspagina", "tekst", "zoekwoord", "content"],
    secties: [
      { kop: "Welke vraag beantwoorden we?", soort: "tekst", voorbeeld: ["Welke maat trampoline past in mijn tuin?"] },
      { kop: "Zoekwoorden", soort: "lijst", voorbeeld: ["welke maat trampoline", "trampoline kleine tuin"] },
      { kop: "Opbouw", soort: "stappen", voorbeeld: ["Het korte antwoord: tuinmaat min twee meter", "Maten vergelijken in een tabel", "Veiligheid rondom de trampoline"] },
      { kop: "Wat moet de lezer daarna doen?", soort: "tekst", voorbeeld: ["Doorklikken naar de modellen tot 3 meter."] },
      { kop: "Vlak voor publiceren", soort: "vink", vast: ["Het zoekwoord staat in de titel en in de eerste alinea", "De titel is kort en zegt wat je krijgt", "Er is een omschrijving voor de zoekresultaten", "Elke afbeelding heeft een beschrijving", "Er staan links naar passende producten en pagina's", "De pagina leest prettig op een telefoon"] },
    ],
  },
  beeldbriefing: {
    naam: "Briefing foto en video", icoon: "🎬", categorie: "marketing", titel: "Beeldbriefing ",
    kort: "Wat er gemaakt wordt, hoe het eruitziet en in welke formaten.",
    uitleg: "Plak voorbeelden erbij: één goed plaatje zegt meer dan een alinea. Vergeet niet waar het beeld gebruikt wordt, dat bepaalt het formaat.",
    woorden: ["creatief", "ontwerp", "design", "foto", "video", "shoot", "beeld", "creative brief"],
    secties: [
      { kop: "Waar gebruiken we het?", soort: "tekst", voorbeeld: ["Bovenaan de categoriepagina en in twee advertenties."] },
      { kop: "Wat moet je zien en voelen?", soort: "tekst", voorbeeld: ["Kinderen die samen spelen in een gewone achtertuin. Zonnig, druk, vrolijk."] },
      { kop: "Wat hebben we nodig?", soort: "tabel", kolommen: ["Beeld", "Formaat"], voorbeeld: [["Overzicht met twee kinderen", "Liggend, 1920 × 1080"], ["Springend kind van dichtbij", "Staand, 1080 × 1920"]] },
      { kop: "Wel en niet", soort: "lijst", voorbeeld: ["Wel: veiligheidsnet dicht", "Niet: andere merken in beeld"] },
      { kop: "Voorbeelden", soort: "tekst", voorbeeld: ["Sleep hier afbeeldingen in of plak links."] },
    ],
  },
  influencerbriefing: {
    naam: "Influencerbriefing", icoon: "🤳", categorie: "marketing", titel: "Influencerbriefing ",
    kort: "Wat we een maker vragen, wat die krijgt en wat er af moet.",
    uitleg: "Houd ruimte voor het eigen idee van de maker. Leg afspraken over betaling en gebruik van het beeld altijd vast in de overeenkomst, niet hier.",
    woorden: ["influencer", "maker", "creator", "samenwerking", "ugc", "tiktok", "instagram"],
    secties: [
      { kop: "Over de samenwerking", soort: "tekst", voorbeeld: ["We laten zien hoe snel je een trampoline met z'n tweeën opzet."] },
      { kop: "Wat vragen we?", soort: "tabel", kolommen: ["Wat", "Wanneer"], voorbeeld: [["Eén reel van 30 seconden", "Concept 10 april, online 17 april"], ["Drie stories", "18 april"]] },
      { kop: "Dit moet erin", soort: "lijst", voorbeeld: ["Het net gaat dicht voordat er iemand springt", "Een duidelijke vermelding dat het reclame is"] },
      { kop: "Liever niet", soort: "lijst", voorbeeld: ["Vergelijken met andere merken"] },
      { kop: "Voor we akkoord geven", soort: "vink", vast: ["Het product wordt veilig gebruikt", "De reclamevermelding staat er duidelijk in", "Productnaam en link kloppen", "Muziek en beeld mogen gebruikt worden"] },
    ],
  },
  campagneresultaat: {
    naam: "Campagneresultaat", icoon: "📈", categorie: "marketing", titel: "Resultaat ",
    kort: "Wat leverde het op, en wat nemen we mee naar de volgende keer?",
    uitleg: "Vul dit binnen twee weken na afloop in. Verwijs met @ naar de briefing en begin de volgende campagne met de lessen hieruit.",
    woorden: ["resultaat", "evaluatie", "campagne", "rapport", "learnings", "cijfers"],
    secties: [
      { kop: "In het kort", soort: "tekst", voorbeeld: ["Het doel is gehaald: 24% meer bezoekers. De video's trokken de meeste mensen."] },
      { kop: "Doel en uitkomst", soort: "tabel", kolommen: ["Wat", "Doel", "Uitkomst"], voorbeeld: [["Bezoekers", "+20%", "+24%"], ["Budget", "€ 1.000", "€ 940"]] },
      { kop: "Wat werkte?", soort: "lijst", voorbeeld: ["Video's van een echte tuin in plaats van een studio."] },
      { kop: "Wat werkte niet?", soort: "lijst", voorbeeld: ["De tweede nieuwsbrief: weinig klikken."] },
      { kop: "Volgende keer", soort: "vink", voorbeeld: ["Met video beginnen, foto's later", "Eén nieuwsbrief in plaats van twee"] },
    ],
  },
  concurrent: {
    naam: "Concurrent bekijken", icoon: "🔍", categorie: "marketing", titel: "Concurrent ",
    kort: "Eén concurrent naast ons, met wat we ervan leren.",
    uitleg: "Kijk door de ogen van een klant: zoek, vergelijk en leg iets in de winkelwagen. Schrijf alleen op wat je zelf hebt gezien, met de datum.",
    woorden: ["concurrentie", "concurrent", "vergelijken", "markt", "analyse", "battlecard"],
    secties: [
      { kop: "Wie is het, en voor wie?", soort: "tekst", voorbeeld: ["Webshop met goedkope trampolines, vooral voor jonge gezinnen."] },
      { kop: "Naast elkaar", soort: "tabel", kolommen: ["", "Zij", "Wij"], rijen: ["Prijs", "Levertijd", "Garantie", "Reviews"], voorbeeld: [["Prijs", "Vanaf € 199", "Vanaf € 249"], ["Levertijd", "5 dagen", "2 dagen"]] },
      { kop: "Wat doen zij beter?", soort: "lijst", voorbeeld: ["Een duidelijke keuzehulp met drie vragen."] },
      { kop: "Waar winnen wij?", soort: "lijst", voorbeeld: ["Onderdelen zijn los te bestellen."] },
      { kop: "Wat doen we hiermee?", soort: "vink", voorbeeld: ["Keuzehulp schetsen voor onze eigen pagina"] },
    ],
  },
  contentplanning: {
    naam: "Contentplan", icoon: "🗓️", categorie: "marketing", titel: "Contentplan {maand}",
    kort: "Thema's en posts voor een maand, op één pagina.",
    uitleg: "Kies eerst een thema per week en vul dan pas de posts in. Werk je met meer mensen of kanalen, kies dan Contentplanning met een bord.",
    woorden: ["content", "social", "posts", "kalender", "maandplanning"],
    secties: [
      { kop: "Doel van deze maand", soort: "tekst", voorbeeld: ["Laten zien wat je in een kleine tuin kunt doen."] },
      { kop: "Per week", soort: "tabel", kolommen: ["Week", "Thema", "Posts"], rijen: ["1", "2", "3", "4"], voorbeeld: [["1", "Kleine tuinen", "Reel en twee foto's"], ["2", "Samen opbouwen", "Korte video"]] },
      { kop: "Nog te maken", soort: "vink", voorbeeld: ["Reel opnemen in een kleine tuin"] },
      { kop: "Ideeën voor later", soort: "lijst", voorbeeld: ["Vraag van de week uit de klantenservice"] },
    ],
  },

  // --- Webshops en marketplaces ----------------------------------------------------------------------------------
  advertentietest: {
    naam: "Test opzetten", icoon: "🧪", categorie: "verkoop", titel: "Test ",
    kort: "Eén ding testen in een advertentie, mail of op de webshop.",
    uitleg: "Verander één ding tegelijk en leg vooraf vast wanneer je stopt. Kijk niet elke dag of er al een winnaar is, dan beslis je te vroeg.",
    woorden: ["test", "ab", "a/b", "experiment", "advertentie", "ads", "cro", "hypothese"],
    secties: [
      { kop: "Wat verwachten we, en waarom?", soort: "tekst", voorbeeld: ["Een foto met kinderen krijgt meer klikken dan een foto van alleen het product, omdat je meteen ziet hoe groot het is."] },
      { kop: "Wat vergelijken we?", soort: "tabel", kolommen: ["Versie", "Wat is anders?"], rijen: ["A (nu)", "B (nieuw)"], voorbeeld: [["A (nu)", "Alleen het product"], ["B (nieuw)", "Product met twee kinderen"]] },
      { kop: "Waar kijken we naar?", soort: "tekst", voorbeeld: ["Het percentage klikken. De kosten per bestelling mogen niet stijgen."] },
      { kop: "Wanneer stoppen we?", soort: "tekst", voorbeeld: ["Na twee volle weken, van maandag tot en met zondag."] },
      { kop: "Uitkomst en besluit", soort: "tekst", voorbeeld: ["B kreeg meer klikken bij gelijke kosten. We gebruiken B voor alle maten."] },
    ],
  },
  actieplan: {
    naam: "Actie of aanbieding", icoon: "🏷️", categorie: "verkoop", titel: "Actie ",
    kort: "Een korting of actie op meer kanalen, zonder iets te vergeten.",
    uitleg: "Regel eerst de voorraad en de marge, daarna pas de banners. De lijst onderaan is vooral voor de dag waarop de actie stopt.",
    woorden: ["actie", "korting", "aanbieding", "promotie", "sale", "black friday"],
    secties: [
      { kop: "Wat is de actie?", soort: "tekst", voorbeeld: ["10% korting op zandbakken, van 1 tot en met 14 mei."] },
      { kop: "Producten", soort: "tabel", kolommen: ["Product", "Actieprijs", "Voorraad"], voorbeeld: [["Zandbak klein", "€ 89", "Genoeg"], ["Zandbak groot", "€ 134", "Krap, eerst navragen"]] },
      { kop: "Waar loopt hij?", soort: "lijst", voorbeeld: ["Eigen webshop", "Eén marketplace, zelfde prijs"] },
      { kop: "Voor de start", soort: "vink", vast: ["Marge gecontroleerd", "Voorraad gecontroleerd", "Prijzen klaargezet op elk kanaal", "Klantenservice weet ervan", "Banners en mail klaar"] },
      { kop: "Na afloop", soort: "vink", vast: ["Prijzen teruggezet op elk kanaal", "Banners weggehaald", "Resultaat opgeschreven"] },
    ],
  },
  verkoopkanaal: {
    naam: "Nieuw verkoopkanaal", icoon: "🛒", categorie: "verkoop", titel: "Nieuw kanaal ",
    kort: "Een marketplace of land erbij: van afspraak tot eerste bestelling.",
    uitleg: "Begin met een klein deel van het assortiment. Doe zelf een testbestelling voordat je de rest erop zet.",
    woorden: ["marketplace", "kanaal", "platform", "aansluiten", "land"],
    secties: [
      { kop: "Waarom dit kanaal?", soort: "tekst", voorbeeld: ["Veel klanten voor tuinspeelgoed in een land waar we nog weinig verkopen."] },
      { kop: "Afspraken en kosten", soort: "tabel", kolommen: ["Onderwerp", "Afspraak"], rijen: ["Commissie", "Vaste kosten", "Levertijd", "Retourtermijn", "Contactpersoon"], voorbeeld: [["Commissie", "Percentage per categorie"], ["Retourtermijn", "Zoek op bij het platform, die kan afwijken"]] },
      { kop: "Aansluiten", soort: "vink", vast: ["Account en bedrijfsgegevens rond", "Bankgegevens en facturen geregeld", "Eerste producten gekozen", "Titels, teksten en foto's voldoen aan de eisen", "Prijzen en voorraad lopen mee", "Verzenden en retouren afgesproken", "Klantvragen komen bij ons binnen", "Testbestelling gedaan en teruggestuurd"] },
      { kop: "Na de eerste maand", soort: "lijst", voorbeeld: ["Verkopen, retouren en vragen bekijken en beslissen of de rest erop gaat."] },
    ],
  },
  productpagina: {
    naam: "Productpagina verbeteren", icoon: "🛍️", categorie: "verkoop", titel: "Productpagina ",
    kort: "Titel, beeld en tekst van één product nalopen.",
    uitleg: "Lees eerst de laatste tien reviews en vragen: daar staat wat er mist. Pas daarna de pagina aan.",
    woorden: ["product", "listing", "titel", "omschrijving", "conversie", "webshop"],
    secties: [
      { kop: "Wat vragen klanten steeds?", soort: "lijst", voorbeeld: ["Hoeveel ruimte moet eromheen vrij blijven?"] },
      { kop: "Nieuwe titel", soort: "tekst", voorbeeld: ["Zandbak met deksel, 150 × 150 cm, hout"] },
      { kop: "Vijf punten bovenaan", soort: "stappen", voorbeeld: ["Met deksel, dus geen bladeren of katten", "In een uur op te bouwen"] },
      { kop: "Nalopen", soort: "vink", vast: ["De eerste foto laat het hele product zien", "Een foto laat zien hoe groot het is", "Maten en gewicht kloppen", "Leeftijd en veiligheid staan erbij", "Levertijd en garantie staan erbij", "De pagina is bekeken op een telefoon"] },
    ],
  },

  // --- Klantenservice --------------------------------------------------------------------------------------------
  standaardantwoord: {
    naam: "Standaardantwoorden", icoon: "💬", categorie: "klantenservice", titel: "Standaardantwoorden ",
    kort: "Goedgekeurde antwoorden op vragen die steeds terugkomen.",
    uitleg: "Eén onderwerp per pagina, zodat zoeken werkt. Zet tussen haakjes wat je per klant aanpast. Klopt het beleid niet meer, pas dan eerst deze pagina aan.",
    woorden: ["antwoord", "macro", "mail", "reactie", "klant", "tekst"],
    secties: [
      { kop: "Wanneer gebruik je dit?", soort: "tekst", voorbeeld: ["De bestelling is later dan beloofd en de klant vraagt waar hij blijft."] },
      { kop: "Eerst controleren", soort: "vink", voorbeeld: ["Staat de zending bij de vervoerder?", "Zijn er meer dozen onderweg?"] },
      { kop: "Antwoord per mail", soort: "tekst", voorbeeld: ["Hoi [naam], wat vervelend dat je nog wacht. Je bestelling is onderweg en komt naar verwachting op [datum]. Is hij er dan niet? Laat het me weten, dan zoek ik het uit."] },
      { kop: "Kort antwoord voor chat", soort: "tekst", voorbeeld: ["Hij is onderweg! Verwachte bezorging: [datum]."] },
      { kop: "Wanneer niet?", soort: "tekst", voorbeeld: ["Bij schade of een kwijt pakket. Neem dan contact op met de vervoerder."] },
    ],
  },
  productvragen: {
    naam: "Vragen over een product", icoon: "❓", categorie: "klantenservice", titel: "Productvragen ",
    kort: "Alles wat je moet weten om vragen over één product te beantwoorden.",
    uitleg: "Maak er één per product of serie. Vul hem aan zodra je een vraag voor de tweede keer krijgt.",
    woorden: ["faq", "vragen", "product", "kennisbank", "handleiding"],
    secties: [
      { kop: "Vraag en antwoord", soort: "tabel", kolommen: ["Vraag", "Antwoord"], voorbeeld: [["Kan hij 's winters buiten blijven?", "Ja, met een hoes. Haal bij storm het net eraf."], ["Hoe lang duurt het opbouwen?", "Met twee personen ongeveer twee uur."]] },
      { kop: "Dit gaat vaak mis", soort: "lijst", voorbeeld: ["De veren worden aan één kant begonnen in plaats van kruislings."] },
      { kop: "Onderdelen", soort: "tabel", kolommen: ["Onderdeel", "Hoe herken je het?"], voorbeeld: [["Veer", "Lengte zonder spanning opmeten"]] },
      { kop: "Weten we het niet?", soort: "tekst", voorbeeld: ["Vraag om een foto en het artikelnummer, en leg hem voor aan een productspecialist."] },
    ],
  },
  klachtenanalyse: {
    naam: "Klachten bekijken", icoon: "📊", categorie: "klantenservice", titel: "Klachten {maand}",
    kort: "Welke klachten komen terug, en wat kunnen we aan de oorzaak doen?",
    uitleg: "Tel per onderwerp, niet per klant, en zet hier geen namen van klanten in. Kies één oorzaak om deze maand aan te pakken.",
    woorden: ["klacht", "klachten", "feedback", "reviews", "analyse", "maand"],
    secties: [
      { kop: "In het kort", soort: "tekst", voorbeeld: ["Minder klachten dan vorige maand. Ontbrekende schroeven springen eruit."] },
      { kop: "Waar gaat het over?", soort: "tabel", kolommen: ["Onderwerp", "Aantal", "Vorige maand"], voorbeeld: [["Onderdeel mist", "14", "6"], ["Te laat geleverd", "9", "17"]] },
      { kop: "Wat zeggen klanten letterlijk?", soort: "lijst", voorbeeld: ["\"Alles zat erin, behalve het zakje met schroeven.\""] },
      { kop: "Wat is de oorzaak?", soort: "tekst", voorbeeld: ["Bij één partij zijn de zakjes niet gewogen voor het inpakken."] },
      { kop: "Wat gaan we doen?", soort: "vink", voorbeeld: ["Partij laten controleren", "Zakjes los klaarleggen om na te sturen"] },
    ],
  },
  piekplan: {
    naam: "Drukke periode", icoon: "☀️", categorie: "klantenservice", titel: "Drukke periode ",
    kort: "Voorbereid het hoogseizoen in: bezetting, berichten en afspraken.",
    uitleg: "Maak dit een maand vooraf. Spreek af bij welke drukte je iets uitzet of een melding plaatst, dan hoef je dat niet op een hectische dag te bedenken.",
    woorden: ["piek", "hoogseizoen", "zomer", "drukte", "bezetting", "planning", "feestdagen"],
    secties: [
      { kop: "Wat verwachten we?", soort: "tekst", voorbeeld: ["Van half mei tot eind juli twee keer zoveel vragen, vooral over levertijd en opbouwen."] },
      { kop: "Wie is er wanneer?", soort: "tabel", kolommen: ["Week", "Bezetting"], voorbeeld: [["20", "Vier personen, één extra op maandag"], ["21", "Vijf personen"]] },
      { kop: "Als het te druk wordt", soort: "tabel", kolommen: ["Wanneer", "Wat doen we?"], voorbeeld: [["Mail ligt langer dan twee dagen", "Melding op de site en in de automatische mail"]] },
      { kop: "Vooraf klaarzetten", soort: "vink", vast: ["Standaardantwoorden bijgewerkt", "Melding voor de webshop geschreven", "Chatbot heeft de nieuwe antwoorden", "Magazijn en vervoerder weten wat we verwachten", "Nieuwe collega's zijn ingewerkt"] },
    ],
  },

  // --- Finance ---------------------------------------------------------------------------------------------------
  maandafsluiting: {
    naam: "Maandafsluiting", icoon: "🧾", categorie: "finance", titel: "Maandafsluiting {maand}",
    kort: "De vaste stappen om een maand af te sluiten.",
    uitleg: "Begin elke maand een nieuwe pagina en vink af. Pas de lijst één keer aan jullie werkwijze aan en kopieer daarna je eigen versie.",
    woorden: ["maand", "afsluiting", "afsluiten", "boekhouding", "administratie", "btw"],
    secties: [
      { kop: "Vastleggen", soort: "vink", vast: ["Bank en betaaldiensten verwerkt", "Inkoopfacturen geboekt", "Verkoopfacturen en creditnota's geboekt", "Uitbetalingen van marketplaces aangesloten"] },
      { kop: "Controleren", soort: "vink", vast: ["Openstaande debiteuren nagelopen", "Openstaande crediteuren nagelopen", "Voorraadwaarde gecontroleerd", "Kosten in de juiste maand gezet", "Btw gecontroleerd"] },
      { kop: "Wat valt op?", soort: "lijst", voorbeeld: ["Verzendkosten zijn hoger dan verwacht door meer palletzendingen."] },
      { kop: "Nog uitzoeken", soort: "vink", voorbeeld: ["Dubbele factuur navragen bij de leverancier"] },
      { kop: "Afgesloten door", soort: "tekst", voorbeeld: ["Sam, op 8 april"] },
    ],
  },
  budgetverschil: {
    naam: "Begroting en werkelijk", icoon: "💶", categorie: "finance", titel: "Begroting en werkelijk {maand}",
    kort: "Waar wijken we af, waarom, en wat doen we eraan?",
    uitleg: "Noem alleen de verschillen die ertoe doen; drie of vier is genoeg. Een verschil zonder uitleg of actie helpt niemand.",
    woorden: ["budget", "begroting", "verschil", "kosten", "forecast", "variance"],
    secties: [
      { kop: "In het kort", soort: "tekst", voorbeeld: ["We zitten iets boven de begroting, vooral door eerder ingekochte voorraad."] },
      { kop: "Grootste verschillen", soort: "tabel", kolommen: ["Post", "Begroot", "Werkelijk"], voorbeeld: [["Advertenties", "€ 10.000", "€ 11.500"], ["Verzending", "€ 8.000", "€ 7.200"]] },
      { kop: "Waardoor komt het?", soort: "lijst", voorbeeld: ["Advertenties: de voorjaarscampagne begon een week eerder."] },
      { kop: "Wat betekent dit voor het jaar?", soort: "tekst", voorbeeld: ["Schuift alleen in de tijd. Het jaarbedrag blijft gelijk."] },
      { kop: "Acties", soort: "vink", voorbeeld: ["Advertentiebudget van april verlagen"] },
    ],
  },
  investering: {
    naam: "Investering onderbouwen", icoon: "🧮", categorie: "finance", titel: "Investering ",
    kort: "Wat kost het, wat levert het op en wat als we het niet doen?",
    uitleg: "Reken voorzichtig en schrijf op waar je bedragen vandaan komen. Een eerlijke schatting met uitleg is beter dan een precies getal zonder bron.",
    woorden: ["investering", "business case", "businesscase", "kosten", "baten", "voorstel", "aanschaf"],
    secties: [
      { kop: "Wat stellen we voor?", soort: "tekst", voorbeeld: ["Een tweede inpaktafel voor het magazijn."] },
      { kop: "Welk probleem lost het op?", soort: "tekst", voorbeeld: ["In het voorjaar wachten bestellingen gemiddeld een halve dag op inpakken."] },
      { kop: "Kosten", soort: "tabel", kolommen: ["Wat", "Eenmalig", "Per jaar"], voorbeeld: [["Tafel en printer", "€ 2.000", "€ 100"]] },
      { kop: "Wat levert het op?", soort: "tabel", kolommen: ["Wat", "Per jaar"], voorbeeld: [["Minder overuren in het voorjaar", "€ 1.500"]] },
      { kop: "Waar zijn we niet zeker van?", soort: "lijst", voorbeeld: ["Of er ruimte is naast de laaddeur."] },
      { kop: "Als we niets doen", soort: "tekst", voorbeeld: ["Dan blijven we in drukke weken later leveren."] },
    ],
  },
  contractsamenvatting: {
    naam: "Contract in het kort", icoon: "📑", categorie: "finance", titel: "Contract ",
    kort: "De afspraken en data uit een contract die je niet wilt missen.",
    uitleg: "Het contract zelf blijft leidend en staat in Box; plak hier de link. Zet ook meteen een herinnering op de laatste dag om op te zeggen.",
    woorden: ["contract", "overeenkomst", "leverancier", "opzeggen", "verlengen", "abonnement"],
    secties: [
      { kop: "Waar gaat het over?", soort: "tekst", voorbeeld: ["Onderhoud van de heftruck, twee keer per jaar."] },
      { kop: "Belangrijke data", soort: "tabel", kolommen: ["Wat", "Datum"], rijen: ["Ingangsdatum", "Einddatum", "Uiterlijk opzeggen", "Prijs kan wijzigen"], voorbeeld: [["Einddatum", "31 december"], ["Uiterlijk opzeggen", "30 september"]] },
      { kop: "Kosten", soort: "tekst", voorbeeld: ["€ 400 per jaar, vooraf betaald."] },
      { kop: "Let op", soort: "lijst", voorbeeld: ["Verlengt vanzelf met een jaar."] },
      { kop: "Waar staat het contract?", soort: "tekst", voorbeeld: ["Plak hier de link naar Box."] },
      { kop: "Voor de opzegdatum", soort: "vink", voorbeeld: ["Vergelijken met een andere aanbieder", "Beslissen: verlengen of opzeggen"] },
    ],
  },

  // --- Automatisering en IT --------------------------------------------------------------------------------------
  automatisering: {
    naam: "Automatisering beschrijven", icoon: "⚙️", categorie: "automatisering", titel: "Automatisering ",
    kort: "Wat doet hij, wanneer start hij en wat doe je als hij stopt?",
    uitleg: "Schrijf dit bij het bouwen, niet erna. Een collega moet met deze pagina kunnen zien of hij werkt en hem kunnen uitzetten. Zet hier geen wachtwoorden of sleutels in.",
    woorden: ["automatisering", "automation", "workflow", "flow", "script", "bot", "ai", "agent"],
    secties: [
      { kop: "Wat neemt hij over?", soort: "tekst", voorbeeld: ["Zet elke ochtend nieuwe reviews met één of twee sterren op het bord van de klantenservice."] },
      { kop: "Wanneer start hij?", soort: "tekst", voorbeeld: ["Elke werkdag om 7.00 uur."] },
      { kop: "Stappen", soort: "stappen", voorbeeld: ["Haal de reviews van gisteren op.", "Houd alleen één en twee sterren over.", "Maak per review een item, als die er nog niet staat."] },
      { kop: "Welke systemen raakt hij?", soort: "tabel", kolommen: ["Systeem", "Lezen of schrijven?"], voorbeeld: [["Reviewplatform", "Lezen"], ["Homebase", "Schrijven"]] },
      { kop: "Wat blijft een mens doen?", soort: "tekst", voorbeeld: ["Het antwoord schrijven en versturen."] },
      { kop: "Hoe zie je dat hij werkt?", soort: "lijst", voorbeeld: ["Er staat elke werkdag een nieuwe regel in het logboek."] },
      { kop: "Als hij stopt", soort: "stappen", voorbeeld: ["Kijk in het logboek naar de laatste fout.", "Zet hem uit en meld het bij de eigenaar.", "Loop de reviews die dag met de hand na."] },
    ],
  },
  proceskaart: {
    naam: "Proces verbeteren", icoon: "🗺️", categorie: "automatisering", titel: "Proces ",
    kort: "Hoe loopt het nu, waar gaat tijd verloren en wat kan slimmer?",
    uitleg: "Loop één echte zaak van begin tot eind mee, met een klok erbij. Kijk eerst of een stap weg kan. Automatiseer pas wat overblijft.",
    woorden: ["proces", "verbeteren", "knelpunt", "tijd", "efficiënt", "lean", "automatiseren"],
    secties: [
      { kop: "Waar begint en eindigt het?", soort: "tekst", voorbeeld: ["Van een nieuw product in het systeem tot online op alle kanalen."] },
      { kop: "Zo gaat het nu", soort: "tabel", kolommen: ["Stap", "Wie", "Tijd"], voorbeeld: [["Gegevens overnemen", "Noor", "20 minuten"], ["Wachten op foto's", "Niemand", "4 dagen"], ["Tekst vertalen", "Milan", "1 uur"]] },
      { kop: "Waar gaat het mis of traag?", soort: "lijst", voorbeeld: ["Foto's worden pas aangevraagd als de tekst klaar is."] },
      { kop: "Wat kan weg, samen of vanzelf?", soort: "lijst", voorbeeld: ["Weg: dubbel overtypen", "Vanzelf: foto-aanvraag bij een nieuw product"] },
      { kop: "Eerste verbetering", soort: "vink", voorbeeld: ["Foto's meteen bij de start aanvragen, een maand proberen"] },
    ],
  },
  koppeling: {
    naam: "Koppeling tussen systemen", icoon: "🔌", categorie: "automatisering", titel: "Koppeling ",
    kort: "Welke gegevens gaan waarheen, en welk systeem is de baas?",
    uitleg: "Bepaal eerst per gegeven welk systeem de baas is, anders overschrijven ze elkaar. Zet hier geen wachtwoorden of sleutels in, alleen waar ze staan.",
    woorden: ["koppeling", "integratie", "api", "velden", "mapping", "systeem", "data", "export"],
    secties: [
      { kop: "Van waar naar waar, en waarom?", soort: "tekst", voorbeeld: ["Van de voorraadlijst naar de webshop, zodat we niet verkopen wat er niet is."] },
      { kop: "Welke velden?", soort: "tabel", kolommen: ["Van", "Naar", "Let op"], voorbeeld: [["Artikelnummer", "SKU", "Verplicht, moet precies gelijk zijn"], ["Vrije voorraad", "Voorraad", "Min twee stuks als buffer"]] },
      { kop: "Hoe vaak?", soort: "tekst", voorbeeld: ["Elk kwartier, en 's nachts één keer alles."] },
      { kop: "Wat als het misgaat?", soort: "tekst", voorbeeld: ["De oude voorraad blijft staan en de eigenaar krijgt een melding."] },
      { kop: "Voor we live gaan", soort: "vink", vast: ["Getest met een paar echte producten", "Getest met een leeg of raar veld", "Iemand krijgt een melding bij een fout", "We weten hoe we hem uitzetten", "Er zit geen onnodige klantinformatie in"] },
    ],
  },
  toolkeuze: {
    naam: "Nieuwe tool of functie", icoon: "🧩", categorie: "automatisering", titel: "Wens ",
    kort: "Wat hebben we nodig? Voordat je iets koopt of laat bouwen.",
    uitleg: "Beschrijf het probleem, niet de oplossing. Houd de lijst met eisen kort: wat niet echt nodig is, hoort bij \"Later\".",
    woorden: ["tool", "software", "eisen", "prd", "functie", "feature", "wensen", "aanvraag"],
    secties: [
      { kop: "Welk probleem lossen we op?", soort: "tekst", voorbeeld: ["We houden op vier plekken bij welke foto's er al zijn."] },
      { kop: "Wie gebruikt het?", soort: "tekst", voorbeeld: ["Vijf collega's, bijna elke dag."] },
      { kop: "Dit moet het kunnen", soort: "vink", voorbeeld: ["Zoeken op artikelnummer", "Zien wie een foto het laatst aanpaste"] },
      { kop: "Later", soort: "lijst", voorbeeld: ["Foto's automatisch bijsnijden"] },
      { kop: "Gegevens en veiligheid", soort: "vink", vast: ["We weten welke gegevens erin komen", "Inloggen kan met het werkaccount", "We kunnen onze gegevens er weer uithalen", "Iemand is eigenaar en haalt vertrokken collega's eruit"] },
      { kop: "Zo weten we dat het werkt", soort: "tekst", voorbeeld: ["Na een maand gebruikt niemand de oude lijsten nog."] },
    ],
  },
  storing: {
    naam: "Storingsverslag", icoon: "🚨", categorie: "automatisering", titel: "Storing {datum} ",
    kort: "Wat ging er stuk, waardoor, en hoe voorkomen we het?",
    uitleg: "Houd tijdens de storing alleen het tijdverloop bij. Vul de rest binnen een paar dagen in. Het gaat om de oorzaak, niet om wie het deed.",
    woorden: ["storing", "incident", "fout", "bug", "postmortem", "uitval", "probleem"],
    secties: [
      { kop: "Wat merkten klanten of collega's?", soort: "tekst", voorbeeld: ["Een uur lang konden klanten niet afrekenen met één betaalmethode."] },
      { kop: "Tijdverloop", soort: "tabel", kolommen: ["Tijd", "Wat gebeurde er?"], voorbeeld: [["10.05", "Eerste melding van een klant"], ["10.20", "Betaalmethode tijdelijk uitgezet"], ["11.10", "Opgelost en getest"]] },
      { kop: "Wat was de oorzaak?", soort: "tekst", voorbeeld: ["Een instelling was verlopen en niemand kreeg daar bericht van."] },
      { kop: "Wat ging goed?", soort: "lijst", voorbeeld: ["Klantenservice wist het binnen tien minuten."] },
      { kop: "Zo voorkomen we het", soort: "vink", voorbeeld: ["Herinnering een maand voor de verloopdatum"] },
    ],
  },
  promptkaart: {
    naam: "AI-opdracht bewaren", icoon: "🤖", categorie: "automatisering", titel: "AI-opdracht ",
    kort: "Een prompt die goed werkt, met hoe je hem gebruikt.",
    uitleg: "Bewaar alleen opdrachten die je vaker gebruikt. Zet tussen haakjes wat je elke keer aanpast. Plak geen klantgegevens in een AI-hulp.",
    woorden: ["prompt", "ai", "claude", "chatgpt", "opdracht", "skill"],
    secties: [
      { kop: "Waarvoor?", soort: "tekst", voorbeeld: ["Een lange productomschrijving inkorten voor een marketplace."] },
      { kop: "De opdracht", soort: "tekst", voorbeeld: ["Maak van deze tekst vijf korte punten van hooguit twaalf woorden. Verzin niets. Houd maten en materialen precies gelijk. Tekst: [plak hier]"] },
      { kop: "Zo controleer je het", soort: "vink", voorbeeld: ["Maten en materialen vergelijken met het origineel", "Hardop lezen"] },
      { kop: "Wat werkte niet?", soort: "lijst", voorbeeld: ["Vragen om \"pakkend\": dan verzint hij voordelen."] },
    ],
  },

  // --- Product en kwaliteit --------------------------------------------------------------------------------------
  productbriefing: {
    naam: "Productbriefing", icoon: "🛝", categorie: "product", titel: "Productbriefing ",
    kort: "Een nieuw of vernieuwd product: voor wie, wat en binnen welke grenzen.",
    uitleg: "Schrijf dit voordat er een ontwerp is. Leg de grenzen (prijs, maat, veiligheid) vast, dan houdt de ontwerper ruimte voor de rest.",
    woorden: ["product", "ontwerp", "ontwikkeling", "nieuw product", "design", "r&d"],
    secties: [
      { kop: "Voor wie, en welk moment?", soort: "tekst", voorbeeld: ["Gezinnen met een balkon of kleine tuin die toch buiten willen spelen."] },
      { kop: "Wat moet het beter doen dan nu?", soort: "lijst", voorbeeld: ["Zonder gereedschap op te bouwen", "Ingeklapt achter een deur passen"] },
      { kop: "Grenzen", soort: "tabel", kolommen: ["Onderwerp", "Eis"], rijen: ["Winkelprijs", "Maat en gewicht", "Leeftijd", "Veiligheid en normen", "Materiaal", "Verpakking"], voorbeeld: [["Leeftijd", "Vanaf 3 jaar"], ["Verpakking", "Past in één doos"]] },
      { kop: "Wat weten we nog niet?", soort: "lijst", voorbeeld: ["Of klanten het 's winters buiten laten staan."] },
      { kop: "Mijlpalen", soort: "tabel", kolommen: ["Wat", "Wanneer"], voorbeeld: [["Eerste model", "Juni"], ["Test met gezinnen", "Augustus"]] },
    ],
  },
  kwaliteitsonderzoek: {
    naam: "Kwaliteitsprobleem", icoon: "🔧", categorie: "product", titel: "Kwaliteit ",
    kort: "Een probleem met een product uitzoeken en blijvend oplossen.",
    uitleg: "Is er kans op letsel? Meld dat meteen bij Quality Assurance en wacht niet op deze pagina. Vraag bij de oorzaak een paar keer door: waarom gebeurde dat?",
    woorden: ["kwaliteit", "defect", "klacht", "oorzaak", "qa", "verbetermaatregel", "veiligheid"],
    secties: [
      { kop: "Wat is er aan de hand?", soort: "tekst", voorbeeld: ["Bij een deel van de zandbakken sluit het deksel niet goed."] },
      { kop: "Om welke producten gaat het?", soort: "tabel", kolommen: ["Artikel of partij", "Meldingen"], voorbeeld: [["Zandbak klein, partij van maart", "8"]] },
      { kop: "Wat doen we nu meteen?", soort: "vink", voorbeeld: ["Restvoorraad controleren", "Nieuw deksel sturen aan klanten die het meldden"] },
      { kop: "Wat is de oorzaak?", soort: "tekst", voorbeeld: ["Het hout was te vochtig en is na het zagen gekrompen."] },
      { kop: "Zo voorkomen we het", soort: "tabel", kolommen: ["Maatregel", "Wie", "Klaar op"], voorbeeld: [["Vocht meten voor het zagen", "Leverancier", "1 mei"]] },
      { kop: "Werkte het?", soort: "tekst", voorbeeld: ["Na twee maanden geen nieuwe meldingen."] },
    ],
  },

  // --- Team en mensen --------------------------------------------------------------------------------------------
  inwerkplan: {
    naam: "Inwerkplan", icoon: "👋", categorie: "mensen", titel: "Inwerkplan ",
    kort: "De eerste weken van een nieuwe collega of stagiair.",
    uitleg: "Maak dit een week vooraf klaar en deel het met je nieuwe collega. Plan de gesprekken meteen in de agenda.",
    woorden: ["inwerken", "onboarding", "nieuwe collega", "stagiair", "stage", "eerste dag"],
    secties: [
      { kop: "Wat kun je na een maand?", soort: "tekst", voorbeeld: ["Zelf een nieuwsbrief maken, van idee tot versturen."] },
      { kop: "Voor de eerste dag", soort: "vink", vast: ["Account en laptop geregeld", "Toegevoegd aan het team in Homebase", "Vaste begeleider gekozen", "Agenda voor de eerste week gevuld"] },
      { kop: "Eerste week", soort: "vink", vast: ["Rondleiding en kennismaken met het team", "Producten bekijken en zelf proberen", "Uitleg van de systemen die je gebruikt", "Eerste kleine klus afgerond", "Vrijdag: hoe ging het?"] },
      { kop: "Week twee tot en met vier", soort: "vink", voorbeeld: ["Meekijken bij de klantenservice", "Eerste eigen nieuwsbrief"] },
      { kop: "Bij wie moet je zijn?", soort: "tabel", kolommen: ["Waarvoor", "Wie"], voorbeeld: [["Vragen over je werk", "Noor"], ["Laptop en accounts", "Milan"]] },
    ],
  },
  eenopeen: {
    naam: "1-op-1 gesprek", icoon: "🤝", categorie: "mensen", titel: "1-op-1 ",
    kort: "Eén doorlopende pagina voor jullie vaste gesprek.",
    uitleg: "Zet hem in je privé-ruimte en deel hem alleen met je gesprekspartner. Jullie vullen allebei vooraf punten in. Zet het nieuwste gesprek bovenaan.",
    woorden: ["1-op-1", "1op1", "een op een", "gesprek", "bila", "begeleiding", "feedback"],
    secties: [
      { kop: "Hoe gaat het?", soort: "tekst", voorbeeld: ["Goed, wel drukker dan verwacht."] },
      { kop: "Dit wil ik bespreken", soort: "lijst", voorbeeld: ["Meer tijd voor fotografie", "Planning van de vakantie"] },
      { kop: "Waar loop je vast?", soort: "lijst", voorbeeld: ["Ik wacht vaak op akkoord voor teksten."] },
      { kop: "Wat wil je leren?", soort: "tekst", voorbeeld: ["Zelf een advertentie opzetten."] },
      { kop: "Afgesproken", soort: "vink", voorbeeld: ["Teksten tot 200 woorden hoeven geen akkoord meer"] },
    ],
  },
} as const satisfies Record<string, Sjabloon>;

export type SjabloonId = keyof typeof SJABLONEN;
export const SJABLOON_IDS = Object.keys(SJABLONEN) as [SjabloonId, ...SjabloonId[]];
