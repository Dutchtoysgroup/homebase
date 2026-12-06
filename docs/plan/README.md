# Homebase: plan voor pagina's, notities en borden

[Overzicht](README.md) · [Besluiten](besluiten.md) · [Planning](planning.md) · [Productontwerp](productontwerp.md) · [Techniek](techniek.md) · [Vragen](vragen.md)

Status: **versie 11 (6 december 2026)**. Homebase staat op versie 1.46.0.

De vraag: hoe krijgen de borden (Monday) een sleutelrol, zodat drie delen in de juiste rangorde samenwerken?

| Deel | Rol in Homebase | Voorbeeld uit het werk |
|---|---|---|
| **Pagina's** (Notion) | Je eigen omgeving bouwen: ruimtes, hubs, wiki, notulen, overzichten | Social Media Hub, Logboek, Merk & strategie |
| **Notities en to-do's** (TickTick) | Vastleggen en de kleine, behapbare taken | "Kerst 2026" als notitie, "Dirk inlichten" als to-do |
| **Borden** (Monday) | Projecten en werk met anderen: wat, wie, wanneer, status | Campagne Kerst 2026 met items per persoon en een deadline |

## Waar staat wat

| Document | Inhoud |
|---|---|
| [Besluiten](besluiten.md) | Wat besloten is, per datum (2 en 3 december), en wat daaruit volgt (0.7, R51–R55) |
| [Planning](planning.md) | Strategie (0.1), de mijlpalen (0.4), de tweede kritische ronde (0.6) en de overstap van monday.com (6) |
| [Productontwerp](productontwerp.md) | Eindgebruiker en UX (0.3), wat er was (1), wat Monday doet (2), taken (3) en de overige onderdelen (4) |
| [Techniek](techniek.md) | Techniek uit de review (0.2, 0.6.7), wat er onder moet (5) en de bronnen in de code (8) |
| [Vragen](vragen.md) | De open vragen als afvinklijst, de antwoorden en het archief (0.5, 0.6.9, 7) |

De hoofdstuknummers zijn gebleven, dus een verwijzing als "plan 6.3" of "R26" klopt nog. Zoek je een R-nummer, kijk
dan in de index onderaan.

## Waar we staan (6 december 2026)

- **Gebouwd:** mijlpaal A (de basis), B (Marketing en CRO), C (Business Automation) en E (R&D, fase 2b). Bij elk
  onderdeel staat in het plan **Gebouwd (versie …)**.
- **Wacht:** mijlpaal D (externen). Er is nog geen echte externe, en vraag 44 (gasten in Entra) ligt bij Sven.
- **Fase 7 (de overstap):**
  - de snelheidstest met een bord van 1000 items is gedaan (versie 1.45.1);
  - de overstapchecklist per bord is gebouwd (versie 1.46.0);
  - gebruik meten (R4) is gebouwd, maar staat uit (`GEBRUIK_METEN=aan` zet het aan).
- **Nog te doen:**
  - de laptopsessie in Monday en de pariteitslijst;
  - een echte export van *Campagneplanning* door de import halen;
  - de proef van vier weken;
  - een vraagbaak per team;
  - de overstapdag.
- **Nog echt te testen:**
  - de uitnodiging en de webhook in Outlook;
  - de uitrol met Bicep;
  - de Monday-import met een echte export;
  - pushmeldingen op een telefoon;
  - de Teams-actie op een echt kanaal.

## Versies van dit plan

- Versie 11 splitst het plan in losse documenten (R27) en zet de open vragen in één afvinklijst.
- Versie 10 verwerkt de Monday-inventaris (hoofdstuk 2.6, met R59 en R60) en vragen 49–54.
- Versie 9 verwerkt de antwoorden op vragen 42–47 en de screenshots van de Dealeraanvraag en het dashboard Uren
  (hoofdstuk 2.5, met R56–R58).
- Versie 8 verwerkt de antwoorden uit het vragenformulier (besluiten van 3 december, hoofdstuk 0.7 met R51–R55)
  en de screenshots van de automatiseringen en werkruimtes (hoofdstuk 2.4). Nieuwe vragen: 42–47.
- Versie 7 is een tweede kritische ronde met nieuwe invalshoeken (hoofdstuk 0.6): licenties, beveiliging en AVG,
  vijf gebruikers in een week, beheer, koppelingen naar buiten, geld en timing, en de code zelf. Met R28–R50 en
  vragen 31–41.
- Versie 6 is een kritische review van het hele plan, van techniek tot eindgebruiker (hoofdstuk 0). De voorstellen
  daarin wachten op akkoord. Pas daarna verwerk ik ze in de rest van het plan.
- Versie 5 zet de kolomtypes van Monday naast die van Homebase (hoofdstuk 2.3), met vragen 24–26.
- Versie 4 verwerkt de antwoorden over weergaven, het dashboard, leden en mail (hoofdstuk 2.2), met fase 2b voor R&D.
- Versie 3 voegt toe wat we zien in de screenshots van de echte borden *Campagneplanning* en *Planning &
  opvolging* (hoofdstuk 2.1). Daardoor zijn de fases aangescherpt (6.1).
- Versie 2 verwerkt de eerste antwoorden van Ricardo (zie [Besluiten](besluiten.md)). De belangrijkste toevoegingen:
  - hoofdstuk 3: de middenweg voor taken;
  - hoofdstuk 4.11: externen;
  - hoofdstuk 4.12: Teams;
  - hoofdstuk 6: de overstap van monday.com.
- Versie 1 bevatte het onderzoek en de eerste vragen.

## Kritische review (2 december)

Het plan groeide in vijf rondes door steeds iets toe te voegen. In de review (versie 6 en 7) staat wat beter moest,
van groot risico naar detail. Elk punt sluit af met een voorstel; **R** staat voor zo'n voorstel. De punten staan
nu bij hun onderwerp: R1–R4 en R26–R50 vooral in [Planning](planning.md), R5–R14 in [Techniek](techniek.md) en
R15–R25 in [Productontwerp](productontwerp.md). De index hieronder wijst elk nummer aan.

## Index van de R-nummers

| Nr | Onderwerp | Staat in |
|---|---|---|
| R1 | "Minstens zo goed in álles" haal je niet. "Beter in wat telt" wel. | [planning.md](planning.md) |
| R2 | Homebase wordt een bedrijfskritisch systeem. Regel het eigenaarschap. | [planning.md](planning.md) |
| R3 | Bij de overstap gaan bestanden verloren als we niet oppassen. | [planning.md](planning.md) |
| R4 | Er is geen plan voor de mensen, alleen voor de software. | [planning.md](planning.md) |
| R5 | Borden zijn nu niet live, en worden bij een groot bord traag. | [techniek.md](techniek.md) |
| R6 | Subitems met eigen kolommen zijn een harde eis | [productontwerp.md](productontwerp.md) |
| R7 | Een samentelling kan nu niet rekenen met datums. | [techniek.md](techniek.md) |
| R8 | Herinneringen en herhalen staan op twee plekken. | [techniek.md](techniek.md) |
| R9 | Promoveren maakt privé ineens openbaar. | [techniek.md](techniek.md) |
| R10 | Automatiseringen stoppen stilletjes als een stagiair vertrekt. | [techniek.md](techniek.md) |
| R11 | De werkindex kan uit de pas lopen. | [techniek.md](techniek.md) |
| R12 | Mail: bundelen, niet spammen. | [techniek.md](techniek.md) |
| R13 | Nieuwe schermen achter een schakelaar. | [techniek.md](techniek.md) |
| R14 | Testen zoals een gebruiker. | [techniek.md](techniek.md) |
| R15 | Te veel begrippen. | [productontwerp.md](productontwerp.md) |
| R16 | "Notities" betekent twee dingen. | [productontwerp.md](productontwerp.md) |
| R17 | Waar begin je je dag? | [productontwerp.md](productontwerp.md) |
| R18 | Snel invoeren moet je kunnen zien, niet onthouden. | [productontwerp.md](productontwerp.md) |
| R19 | Laat de plek de keuze tussen to-do en item maken. | [productontwerp.md](productontwerp.md) |
| R20 | De hoofdtabel moet aanvoelen als een spreadsheet. | [productontwerp.md](productontwerp.md) |
| R21 | Ongedaan maken en archiveren. | [productontwerp.md](productontwerp.md) |
| R22 | "Geannuleerd" is niet hetzelfde als "Klaar". | [productontwerp.md](productontwerp.md) |
| R23 | Telefoon is een beslissing, geen vraag. | [productontwerp.md](productontwerp.md) |
| R24 | Externen spreken niet altijd Nederlands. | [productontwerp.md](productontwerp.md) |
| R25 | Toegankelijk en goed in donkere modus. | [productontwerp.md](productontwerp.md) |
| R26 | Fases rond mijlpalen in plaats van rond onderdelen. | [planning.md](planning.md) |
| R27 | Het document zelf. | [planning.md](planning.md) |
| R28 | De kolommen in pagina's vallen onder GPL-3.0. Dat bijt met externen. | [planning.md](planning.md) |
| R29 | Inloggen met een mailcode moet bestand zijn tegen misbruik. | [planning.md](planning.md) |
| R30 | Bestanden van buiten zijn een nieuw risico. | [planning.md](planning.md) |
| R31 | AVG: influencers en externen zijn persoonsgegevens. | [planning.md](planning.md) |
| R32 | AI en de MCP: leg vast wat mag. | [planning.md](planning.md) |
| R33 | Lege schermen vertellen wat je moet doen. | [planning.md](planning.md) |
| R34 | Een teamoverzicht is meer dan een dashboard. | [planning.md](planning.md) |
| R35 | Externen hebben een taakscherm nodig, geen bordscherm. | [planning.md](planning.md) |
| R36 | Werkdagen en feestdagen. | [planning.md](planning.md) |
| R37 | Vertrek is een vaste procedure. | [planning.md](planning.md) |
| R38 | Duidelijke regels voor wat in Mijn werk komt. | [planning.md](planning.md) |
| R39 | Afwezig zijn hoort erbij. | [planning.md](planning.md) |
| R40 | Zonder regels groeit het vol borden. | [planning.md](planning.md) |
| R41 | Een kolom verwijderen mag niet stil iets anders breken. | [planning.md](planning.md) |
| R42 | Deadlines in Outlook. | [planning.md](planning.md) |
| R43 | Bestanden: Box of Homebase? | [planning.md](planning.md) |
| R44 | Zoeken moet ook veldwaarden en updates vinden. | [planning.md](planning.md) |
| R45 | Maak de businesscase één keer op papier. | [planning.md](planning.md) |
| R46 | Het Monday-contract bepaalt de planning. | [planning.md](planning.md) |
| R47 | Eerst opruimen, dan uitbreiden. | [techniek.md](techniek.md) |
| R48 | Twee desktop-apps is er één te veel. | [techniek.md](techniek.md) |
| R49 | Wat als de verbinding wegvalt? | [techniek.md](techniek.md) |
| R50 | Engels is niet alleen voor externen. | [techniek.md](techniek.md) |
| R51 | Verzoeken en aanvraagformulieren. | [besluiten.md](besluiten.md) |
| R52 | Teams met rollen. | [besluiten.md](besluiten.md) |
| R53 | Deadlinemails, gebruiksvriendelijk ingesteld. | [besluiten.md](besluiten.md) |
| R54 | "Volgende deadline" wordt een berekening. | [besluiten.md](besluiten.md) |
| R55 | Wat hieruit volgt (besluiten 3 december) | [productontwerp.md](productontwerp.md) |
| R56 | Formulieren op Monday-niveau, voor verzoeken. | [productontwerp.md](productontwerp.md) |
| R57 | Grafiekblok met tijd en een grenslijn. | [productontwerp.md](productontwerp.md) |
| R58 | Gasten uit Entra zijn standaard extern. | [productontwerp.md](productontwerp.md) |
| R59 | Eén set statussen in plaats van vijf varianten | [productontwerp.md](productontwerp.md) |
| R60 | Business Automation Tasks en het ontwikkelbureau | [productontwerp.md](productontwerp.md) |
