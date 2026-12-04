/**
 * Teksten van Homebase (R50): één plek voor wat gebruikers lezen, zodat er later een Engelse versie bij kan zonder
 * honderd bestanden door te lopen. Nieuwe teksten komen hier; bestaande verhuizen hierheen als je ze toch aanraakt.
 *
 * Gebruik: `t("mijnWerk.leeg")`, of met invulwaarden `t("afvinken.ookVoor", { namen: "Sven" })` (in de tekst
 * `{namen}`). Werkt op de server en in de browser. Schrijf in gewone taal, zoals in AGENTS.md staat.
 *
 * De woordenlijst (R15) staat bovenaan: gebruik deze woorden, en geen andere voor hetzelfde.
 */

export const WOORDENLIJST = [
  { woord: "Notitie", betekenis: "Iets wat je vastlegt" },
  { woord: "To-do", betekenis: "Iets kleins wat jij doet" },
  { woord: "Item", betekenis: "Werk op een bord" },
  { woord: "Subitem", betekenis: "Een deel van een item" },
  { woord: "Update", betekenis: "Een bericht bij een item of pagina" },
  { woord: "Taak", betekenis: "Verzamelwoord in Mijn werk: een to-do of een item" },
] as const;

const nl = {
  // Updates (vraag 27: op pagina's en items heten berichten allebei "updates")
  "updates.titel": "Updates",
  "updates.geen": "Nog geen updates.",
  "updates.schrijfItem": "Schrijf een update…",
  "updates.schrijfPagina": "Schrijf een update over deze pagina…",
  "updates.aanpassen": "Update aanpassen",
  "updates.verwijderen": "Update verwijderen",
  "updates.verwijderenVraag": "Deze update verwijderen?",
  "updates.verwijderenMetAntwoorden": "Deze update en de antwoorden erop verwijderen?",
  "updates.teLang": "Een update mag hoogstens {max} tekens zijn.",
  "updates.bestaatNiet": "Deze update bestaat niet (meer).",
  "updates.alleenEigenAanpassen": "Je kunt alleen je eigen updates aanpassen.",
  "updates.alleenEigenVerwijderen": "Je kunt alleen je eigen updates verwijderen.",
  "volgen.aan": "Je krijgt meldingen bij updates en wijzigingen. Klik om te stoppen.",
  "volgen.uit": "Meldingen krijgen bij updates en wijzigingen",
  "melding.update": "{wie} schreef een update bij {pagina}",
  "melding.antwoord": "{wie} antwoordde in {pagina}",
  "melding.genoemdInUpdate": "{wie} noemde je in een update",

  // Lege schermen (R33): één zin en één knop
  "mijnWerk.leeg": "Nog niets aan jou toegewezen. Bekijk de borden van je team, of zet hierboven je eerste to-do.",
  "mijnWerk.leegKnop": "Naar de borden van je team",
  "mijnWerk.leegFilterItems": "Geen items voor jou. Items waarin jij als persoon staat, komen hier.",
  "mijnWerk.leegFilterTodos": "Geen to-do's. Typ hierboven wat je wilt doen.",
  "bord.geenGroepen": "Dit bord heeft nog geen groepen.",
  "bord.geenGroepenKnop": "Eerste groep maken",
  "overzicht.geenRuimtes": "Nog geen gedeelde ruimtes. Maak er een voor je team of project.",
  "overzicht.geenRuimtesKnop": "Gedeelde ruimte maken",

  // Afvinken (R38)
  "afvinken.ookVoor": "Dit zet het item op Klaar voor jou en {namen}.",
  "afvinken.openSubitem": "1 subitem staat nog open; dat blijft open.",
  "afvinken.openSubitems": "{n} subitems staan nog open; die blijven open.",
  "afvinken.toch": "Toch afronden",
  "afvinken.annuleren": "Annuleren",

  // Archiveren en ongedaan maken (R21)
  "ongedaan": "Ongedaan maken",
  "archief.item": "Archiveren",
  "archief.gearchiveerd": "\"{item}\" gearchiveerd",
  "archief.mislukt": "Archiveren is niet gelukt. Probeer het nog eens.",
  "archief.verplaatst": "\"{item}\" verplaatst naar {groep}",
  "archief.groep": "Groep archiveren",
  "archief.groepUit": "Uit het archief halen",
  "archief.groepGearchiveerd": "Groep {groep} gearchiveerd: hij staat nu dicht en laadt pas als je hem openklapt",
  "archief.groepTerug": "Groep {groep} is weer een gewone groep",
  "archief.groepVerwijderd": "Groep {groep} verwijderd, met {n} item(s)",
  "bestanden.teGroot": "Dit bestand is groter dan 25 MB. Werkbestanden horen in Box: zet het daar en voeg de link toe met de linkknop.",
  "bestanden.linkToevoegen": "Link toevoegen (Box, SharePoint)",
  "bestanden.linkPlaats": "Plak een link, bv. uit Box",
  "bestanden.linkFout": "Dat is geen https-link.",
  "bestanden.uploaden": "Bestand uploaden (klein, tot 25 MB)",
  "bestanden.uitleg": "Werkbestanden zoals briefings, ontwerpen en contracten staan in Box; hier staat de link. Kleine bijlagen, zoals een screenshot of een offerte als pdf, kun je uploaden.",
  "raster.leeg": "{n} cellen leeggemaakt",
  "raster.doorgetrokken": "{n} cellen doorgetrokken",
  "raster.gekopieerd": "{n} cellen gekopieerd",
  "raster.geplakt": "{n} cellen geplakt",
  "raster.nieuweItems": "{n} nieuwe item(s) toegevoegd",
  "raster.overgeslagen": "{n} cel(len) overgeslagen: berekend veld, of een status, persoon of datum die Homebase niet herkent",
  "raster.breedte": "Kolombreedte aanpassen (sleep, of dubbelklik voor standaard)",

  // Meldingen per mail (R12)
  "mailSoort.mention": "Iemand noemt je met @",
  "mailSoort.mention.meer": "@-vermeldingen",
  "mailSoort.comment": "Updates en antwoorden bij wat je volgt",
  "mailSoort.comment.meer": "updates",
  "mailSoort.assigned": "Je wordt toegewezen aan een item",
  "mailSoort.assigned.meer": "toewijzingen",
  "mailSoort.share": "Iemand deelt een pagina met je",
  "mailSoort.share.meer": "gedeelde pagina's",
  "mailSoort.space": "Je wordt toegevoegd aan een gedeelde ruimte",
  "mailSoort.space.meer": "gedeelde ruimtes",
  "mailSoort.automation": "Meldingen van automatiseringen",
  "mailSoort.automation.meer": "automatiseringen",
  "mailSoort.change": "Wijzigingen op pagina's die je volgt",
  "mailSoort.change.meer": "wijzigingen",
  "meldingMail.titel": "Meldingen per mail",
  "meldingMail.uitleg": "Zag je een melding niet binnen 10 minuten in Homebase? Dan krijg je hem per mail, gebundeld: hoogstens één mail per kwartier.",
  "meldingMail.intro": "Hoi {naam}, dit gebeurde terwijl je weg was.",
  "meldingMail.meer": "{n} nieuwe meldingen",
  "meldingMail.meerBij": "{n} meldingen bij {pagina}",
  "meldingMail.afmelden": "Geen mails meer over {soort}",
  "meldingMail.voet": "Je krijgt deze mail omdat je deze meldingen niet binnen 10 minuten in Homebase zag. Hoogstens één mail per kwartier.",
  "meldingMail.uitTitel": "Mails over {soort}",
  "meldingMail.uitVraag": "Wil je geen mails meer over {soort}? De meldingen in Homebase blijven komen.",
  "meldingMail.uitIs": "Je krijgt geen mails meer over {soort}. De meldingen in Homebase blijven komen.",
  "meldingMail.uitKnop": "Geen mails meer",
  "meldingMail.aanKnop": "Toch weer mails krijgen",

  // Verbinding (R49)
  "verbinding.weg": "Geen verbinding – wijzigingen worden bewaard",
  "verbinding.wachtend": "Geen verbinding – {n} wijziging(en) bewaard. Ze gaan mee zodra je weer verbonden bent.",
  "verbinding.bezig": "{n} wijziging(en) opslaan…",
  "verbinding.terug": "Weer verbonden – alles is opgeslagen",
  "verbinding.mislukt": "Niet opgeslagen: {wat}",
  "verbinding.misluktMeer": "{n} wijzigingen niet opgeslagen",
  "verbinding.opnieuw": "Opnieuw proberen",
  "verbinding.weggooien": "Weggooien",
  "verbinding.afgevinktOffline": "\"{titel}\" afgevinkt. Dit gaat mee zodra je weer verbonden bent.",

  // Afwezig (R39)
  "afwezig.tot": "afwezig tot {datum}",
  "afwezig.titel": "Afwezig",
  "afwezig.uitleg": "Op vakantie of ziek? Collega's zien het bij het toewijzen, en je vervanger krijgt dan ook je deadlinemails over items.",
  "afwezig.totLabel": "Afwezig tot en met",
  "afwezig.vervanger": "Vervanger",
  "afwezig.geenVervanger": "Geen vervanger",
  "afwezig.opslaan": "Opslaan",
  "afwezig.terug": "Ik ben er weer",
  "afwezig.nu": "Je staat als afwezig tot en met {datum}.",
  "afwezig.mailIntro": "Goedemorgen {naam}, {wie} is afwezig tot en met {datum} en heeft jou als vervanger. Dit staat op de lijst van {wie}.",
  "afwezig.mailTitel": "Deadlines van {wie}",
  "afwezig.mailVoet": "Je krijgt deze mail omdat {wie} jou als vervanger heeft gekozen zolang die afwezig is.",

  // Agenda in Outlook (R42)
  "agenda.titel": "Agenda in Outlook",
  "agenda.uitleg": "Zie je deadlines van items en to-do's met een datum in je eigen agenda. Alleen-lezen; Outlook haalt ze een paar keer per dag op.",
  "agenda.maken": "Agendalink maken",
  "agenda.hoe": "Outlook: Agenda toevoegen › Abonneren vanaf internet › plak deze link.",
  "agenda.geheim": "Iedereen met deze link ziet de titels van je werk. Deel hem niet.",
  "agenda.opnieuw": "Nieuwe link maken",
  "agenda.opnieuwVraag": "De oude link stopt. Klik nog eens",
  "agenda.uit": "Link uitzetten",
  "agenda.laatst": "Laatst opgehaald: {wanneer}.",
} as const;

export type TekstKey = keyof typeof nl;

/** De tekst bij een sleutel, met `{naam}` vervangen door de waarde. */
export function t(key: TekstKey, vars: Record<string, string | number> = {}): string {
  return nl[key].replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
