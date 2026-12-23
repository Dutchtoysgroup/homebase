# Oplevering: sjablonen per team

Stand: 23 december 2026, versie 1.78.0. Achter de Labs-schakelaar **Sjablonen per team**, uit tot een beheerder hem aanzet.

## Wat je krijgt

- Een nieuwe pagina opent zoals altijd meteen, leeg. Onder de eerste regel staan vier sjablonen die passen bij de titel en
  het team. Begin je te typen, dan zijn ze weg.
- Eén klik vult deze pagina: titel, icoon, een korte uitleg, een ingevuld voorbeeld en de kopjes. *Ongedaan maken* (of
  Ctrl+Z) haalt het weer weg. Wat je intussen zelf schreef, blijft staan.
- *Alle sjablonen* opent een galerij per team, met zoeken en rechts hoe de pagina er ingevuld uitziet. Ook via `/sjabloon`
  op een pagina waar al iets staat, en via Ctrl+K, *Nieuwe pagina uit een sjabloon*.
- Er zijn 37 sjablonen. Daarnaast staan de zes bestaande sjablonen met borden (Campagne, Fotoshoot, Project, …) in dezelfde
  galerij. De borden komen dan op de pagina die je open hebt.
- API en MCP: `list_page_templates`, en `create_page` met `template` kent nu alle sjablonen.

| Team | Sjablonen |
|---|---|
| Algemeen | Notulen, Projectplan, Werkinstructie, Teampagina, Besluit voorleggen, Terugblik, Idee uitwerken, Logboek |
| Marketing | Campagnebriefing, Contentbriefing, Briefing foto en video, Influencerbriefing, Campagneresultaat, Concurrent bekijken, Contentplan |
| Webshops | Test opzetten, Actie of aanbieding, Nieuw verkoopkanaal, Productpagina verbeteren |
| Klantenservice | Standaardantwoorden, Vragen over een product, Klachten bekijken, Drukke periode |
| Finance | Maandafsluiting, Begroting en werkelijk, Investering onderbouwen, Contract in het kort |
| Automatisering | Automatisering beschrijven, Proces verbeteren, Koppeling tussen systemen, Nieuwe tool of functie, Storingsverslag, AI-opdracht bewaren |
| Product | Productbriefing, Kwaliteitsprobleem |
| Mensen | Inwerkplan, 1-op-1 gesprek |

![Lege pagina](sjablonen/lege-pagina.png)
![Ingevuld](sjablonen/ingevuld.png)
![Galerij](sjablonen/galerij.png)
![Telefoon](sjablonen/telefoon.png)

## Onderzoek: wat werkt in de marketplace van Notion

Bekeken op 22 en 23 december 2026: de categorieën van [notion.com/templates](https://www.notion.com/templates) die bij onze
teams horen, en 48 gratis sjablonen in detail.

- **Niets is overgenomen.** De
  [voorwaarden](https://www.notion.com/help/template-gallery-guidelines-and-terms) geven alleen recht op gebruik zolang je een
  abonnement op Notion hebt, en verbieden opnieuw plaatsen. We gebruikten de sjablonen om te zien welke onderdelen werken.
  Alle teksten hier zijn zelf geschreven.
- **Klein wint.** Pagina's met één doel worden het meest gebruikt: een terugblik (ruim 9.400 keer), een projectbriefing voor
  marketing (9.200), een eenvoudige wiki (8.900), een 1-op-1 (4.200). De alles-in-één-systemen die we bekeken bleven meestal
  onder de twintig. Kanttekening: een deel daarvan staat er nog maar kort.
- **Waar sjablonen op stuklopen**, volgens een onderzoek dat we van de eigenaar kregen: leeg, lang instellen, geen uitleg,
  niet te lezen op een telefoon, te veel onderdelen.

Daaruit volgen de regels die `tests/paginasjablonen.test.ts` bewaakt: een uitleg van hooguit een paar zinnen, bij elk kopje
dat je zelf invult een voorbeeld, drie tot zeven kopjes en hooguit drie kolommen in een tabel.

## Keuzes

- Het voorbeeld staat ingeklapt in één blok. Zo zie je hoe het hoort, en haal je het in één keer weg.
- Het team wordt herkend aan de naam van de pagina erboven of de ruimte. Zegt de naam niets, dan krijg je de algemene.
- De voorbeelden zijn verzonnen. De code is openbaar, dus er staan geen klanten, bedragen, namen of afspraken in.
- Geen nieuwe tabellen en geen andere rechten. Zonder de schakelaar verandert er niets, ook niet aan `create_page` met de oude
  sjablonen.
- De teksten staan in `src/lib/sjablonen-inhoud.ts` en niet in `teksten.ts`: het is inhoud, net als bij de sjablonen met borden.

## Nog niet

- Een eigen pagina bewaren als sjabloon voor je team. Dat is de logische volgende stap, maar vraagt een besluit: waar staan ze,
  en wie mag ze aanpassen?
- De inhoud is niet nagelezen door de teams zelf. Finance, klantenservice en kwaliteit weten het beste wat er mist.
- Niet getest op een echte telefoon, alleen op telefoonformaat in de browser.
