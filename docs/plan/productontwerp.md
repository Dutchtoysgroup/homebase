# Plan: productontwerp

[Overzicht](README.md) · [Besluiten](besluiten.md) · [Planning](planning.md) · [Productontwerp](productontwerp.md) · [Techniek](techniek.md) · [Vragen](vragen.md)

Begrippen en schermen: de eindgebruiker en UX uit de review (0.3), wat er was (1), wat Monday doet (2), taken (3) en de overige onderdelen (4).

### 0.3 Eindgebruiker en UX

**R15. Te veel begrippen.**
- Het plan gebruikt notitie, to-do, taak, stap, item, subitem, update, reactie en opmerking. Voor iemand uit Monday is
  dat te veel.
- **Voorstel: een vaste woordenlijst.**

| Woord | Betekenis |
|---|---|
| Notitie | Iets wat je vastlegt |
| To-do | Iets kleins wat jij doet |
| Item | Werk op een bord |
| Subitem | Een deel van een item |
| Update | Een bericht bij een item |

- "Stap" vervalt: het tabblad heet **Mijn to-do's**.
- "Taak" gebruiken we alleen als verzamelwoord in Mijn werk.
- Op pagina's heten berichten nu "reacties". Dat houden we zo, of we noemen ze ook "updates" (vraag 27).
- **Gebouwd (versie 1.39.0):** de woordenlijst staat in `src/lib/teksten.ts` (`WOORDENLIJST`) en in Instellingen
  onder *Woorden in Homebase*. Volgens vraag 27 heten berichten op pagina's nu ook **updates** (kop, invoerveld,
  meldingen, mails en API-beschrijvingen). AGENTS.md vraagt deze woorden te gebruiken.

**R16. "Notities" betekent twee dingen.**
- Het tabblad in het itempaneel heet *Notities*, en het scherm met je notitielijsten ook.
- **Voorstel:** het tabblad heet **Document**.
- Het paneel krijgt bovendien een knop om het **groot te maken**. Een lang document lees je niet prettig in een smalle
  kolom.
- **Gebouwd (versie 1.39.0):** zie 4.2.

**R17. Waar begin je je dag?**
- Er zijn nu vier kandidaten: Mijn werk, Overzicht, Inbox en `/` (je werkplekpagina). De zijbalk heeft zeven vaste
  knoppen.
- **Voorstel:**
  - **Mijn werk is de startplek.** Bovenaan staat een strook met je dag: aantal te laat, vandaag, ongelezen updates en
    focustijd.
  - **Overzicht verdwijnt** als vast scherm. Wie een eigen dashboard wil, maakt een pagina met blokken (4.8), want dat
    is de Notion-kant.
  - De zijbalk krijgt vier vaste knoppen: **Zoeken, Mijn werk, Inbox, Notities**.
  - Focus en Uren gaan naar Mijn werk: een focusknop per taak en een tabblad Uren.
- **Gebouwd (versie 1.36.0):** `/` gaat naar **Mijn werk** (`/mijn-werk`), met bovenaan de strook te laat, vandaag
  en ongelezen meldingen. Mijn werk staat bovenaan de zijbalk en in het zoekvenster. Nog niet gedaan: Overzicht
  staat er nog, de zijbalk heeft nog alle knoppen, en focustijd, Focus en Uren zitten nog niet in Mijn werk.

**R18. Snel invoeren moet je kunnen zien, niet onthouden.**
- `^Kerstcampagne` is lastig: op veel Nederlandse toetsenborden (US-International) is `^` een dode toets. `#`
  betekent in TickTick een tag, niet een bord. En wie uit Monday komt, kent geen van beide.
- **Voorstel:**
  - Onder het invoerveld komen knoppen: **Datum**, **Bord**, **Hoort bij**, **Voor wie** en **Prioriteit**.
  - Wat je typt, verschijnt direct als chip die je kunt aanklikken.
  - De tekens (`@`, `#`, `>` in plaats van `^`, `!`) blijven een sneltoets voor wie ze kent.

**R19. Laat de plek de keuze tussen to-do en item maken.**
- Bij elke invoer kiezen tussen to-do en item kost moeite. Collega's uit Monday willen misschien helemaal geen to-do's.
- **Voorstel: de plek bepaalt wat het wordt.**

| Waar je iets maakt | Wat het wordt |
|---|---|
| Snel invoeren in Mijn werk | To-do |
| *+ Item* op een bord | Item |
| In het itempaneel | To-do bij dit item |
| Vanuit een notitie | To-do |

- Alleen een expliciete keuze wijkt daarvan af.
- Mijn werk moet ook **zonder** één to-do perfect werken. Lege takenlijsten zijn dan ingeklapt. Zo ziet het voor
  collega's uit Monday eruit als hun *My work*.

**R20. De hoofdtabel moet aanvoelen als een spreadsheet.**
- Dit is wat Monday-gebruikers dagelijks doen, en het ontbreekt in het plan:
  - de eerste kolom en de kop blijven staan (sticky);
  - kolombreedtes zijn aan te passen en worden per weergave bewaard;
  - je navigeert met het toetsenbord (pijltjes, Enter om te bewerken, Esc);
  - je kunt **plakken uit Excel** (meerdere cellen tegelijk);
  - een cel naar beneden doortrekken;
  - een wijziging staat er direct (optimistisch), ook als de server nog bezig is.
- **Voorstel:** dit komt in fase 2.
- **Gebouwd (versie 1.39.0):**
  - Klik op een cel of gebruik de pijltjes (Tab ook); Shift+pijltje of Shift+klik maakt een selectie. Enter bewerkt de
    cel (bij de naam: hernoemen), Esc gaat terug.
  - Ctrl/Cmd+C kopieert de selectie als tabel; Ctrl/Cmd+V plakt uit Excel of Google Sheets. Datums dag-eerst
    (3-12-2026, 3 dec 2026), getallen op z'n Nederlands, personen op naam, e-mail of voornaam, ja/nee voor vinkjes.
    Onbekende labels worden nieuwe labels; een onbekende status, persoon of datum wordt overgeslagen, met een melding.
    Plak je meer regels dan er items zijn, dan komen er items bij (hoogstens 100 per keer).
  - Ctrl/Cmd+D trekt de bovenste waarde door naar beneden; Delete maakt de selectie leeg. Alles wat meer dan één cel
    verandert, krijgt één melding met *Ongedaan maken* (dat is ook het stuk dat bij R21 openstond).
  - Kolombreedtes: sleep de rand van een kolomkop, dubbelklik voor de standaard. Wie het bord mag inrichten, bewaart ze
    in het bord (voor iedereen); anderen in hun eigen browser. API: `set_board_column_width`.
  - De naamkolom blijft staan bij horizontaal scrollen; een groep met veel items scrolt binnen zichzelf met de kop
    vast.
  - Optimistisch was er al (`useDatabase`); met R49 blijven wijzigingen ook bewaard zonder verbinding.
  - Een bord midden op een pagina is in de editor niet meer als blok te selecteren: klikken en toetsen gaan naar de
    tabel, en Delete in een cel haalt niet meer het hele bord van de pagina. Verwijderen kan via het blokmenu.
  - Code: `src/lib/grid-model.ts` (omzetten, getest) en `src/components/board/grid.ts` (toetsenbord en selectie).

**R21. Ongedaan maken en archiveren.**
- Een groep verwijderen gooit nu alle items mee naar de prullenbak (`BoardView.tsx:270`). Ze zijn terug te zetten,
  maar wel stuk voor stuk.
- Monday werkt met **archiveren**, en jullie hebben archiefgroepen.
- **Voorstel:**
  - Archiveren van een item of groep, met één klik terug.
  - Na elke grote actie, zoals een wijziging aan meerdere rijen of een verplaatsing, een melding met
    **Ongedaan maken**.
- **Gebouwd (versie 1.39.0):** *Archiveren* in het menu van een item: het gaat naar de archiefgroep van het bord (R5:
  dicht, items laden pas bij openklappen); heeft het bord er geen, dan komt er een groep "Archief" bij. De melding
  heeft *Ongedaan maken* (terug naar de groep waar het stond). *Groep archiveren* / *Uit het archief halen* in het
  groepsmenu, ook met *Ongedaan maken*. Een groep verwijderen geeft nu één melding met *Ongedaan maken* die de groep
  én al zijn items terugzet, in plaats van stuk voor stuk uit de prullenbak. Verplaatsen naar een andere groep via het
  menu geeft ook een melding met *Ongedaan maken*. Automatiseringen hebben de actie *Archiveer het item* (dus "als de
  status Klaar wordt, archiveer het item" kan nu). API: `archive_item`, `unarchive_item`, `archive_group`. Code:
  `src/lib/archive.ts`. Meerdere cellen tegelijk bewerken (met *Ongedaan maken*) kwam met R20.

**R22. "Geannuleerd" is niet hetzelfde als "Klaar".**
- Op het bord met subitems staan *Geannuleerd* en *Volledig afgerond* naast elkaar. Homebase kent alleen de
  statusgroepen te doen, bezig en klaar.
- Telt "geannuleerd" als klaar, dan kloppen voortgang en dashboards niet. Telt het als open, dan blijft het in Mijn
  werk hangen.
- **Voorstel:** een vierde statusgroep **gesloten**. Die is niet open en niet klaar, en hij telt niet mee in de
  voortgang.

**R23. Telefoon is een beslissing, geen vraag.**
- Gebruiken collega's de Monday-app, dan mislukt een overstap zonder mobiel.
- **Voorstel:**
  - Beslis dit vóór de proef.
  - De ondergrens is een mobiele webversie van Mijn werk, de Inbox en het itempaneel, met pushmeldingen.
  - Op een iPhone werken pushmeldingen alleen als je de site op het beginscherm zet. Dat moet in de gids.
- **Gebouwd (versie 1.39.0):** Mijn werk, de meldingen, borden en het itempaneel werken op een telefoonscherm (de
  zijbalk zit achter een menuknop, geen horizontaal scrollen, invoervelden zoomen op een iPhone niet in). Homebase kan
  op het beginscherm (manifest en iconen) en heeft **pushmeldingen**: in Instellingen zet je ze per apparaat aan, met
  een proefmelding en een lijst van je apparaten. Elke melding uit het belletje gaat dan ook als pushmelding, met de
  rechten van de ontvanger. Alleen adressen van de pushdiensten van Google, Apple, Mozilla en Microsoft worden
  aangenomen. Op een iPhone die Homebase nog niet op het beginscherm heeft, legt Instellingen uit hoe dat moet; het
  meldingenpaneel wijst op een apparaat zonder push naar de instelling. De sleutels (VAPID) mogen in
  `VAPID_PUBLIC_KEY` en `VAPID_PRIVATE_KEY` staan; anders maakt Homebase ze één keer zelf en bewaart ze in de
  database. Ook via de API en MCP: `list_push_devices`, `remove_push_device`, `send_test_push`. Getest met een
  nagebootst abonnement; een echte melding op een telefoon is nog niet geprobeerd (dat kan pas op productie).

**R24. Externen spreken niet altijd Nederlands.**
- EXIT werkt in 12 landen en met Simba Dickie in Duitsland, en influencers zitten ook in BE, FR en DE. De app is
  alleen in het Nederlands.
- **Voorstel:** het scherm voor externen, de mails en de inlogpagina krijgen ook een **Engelse** versie.

**R25. Toegankelijk en goed in donkere modus.**
- Monday's lichtblauwe "Live" met witte tekst is slecht leesbaar. Neem dat niet over.
- **Voorstel:**
  - statuskleuren met genoeg contrast, ook in donkere modus;
  - altijd tekst in de cel en niet alleen kleur (voor kleurenblinden);
  - alles bedienbaar met het toetsenbord.

## 1. Wat er nu is

### 1.1 Eén model onder alles (dat is de grote kracht)
- **Alles staat in één tabel.** Pagina's, databases en rijen zitten allemaal in `pages` (`src/db/schema.ts`,
  `kind` = page/database/row).
- **Elke rij is ook een volledige pagina.** Hij heeft een eigen tekst, reacties, terugverwijzingen en versies. Een
  bord-item heeft dus al een "Notion-pagina" als inhoud. Ook notities en to-do's zijn rijen, in je database
  "Notities".
- **Een bord is een database met één extra sleutel**, `board: { groupProperty }` (`src/lib/db-model.ts:263`). De
  groepen zijn de opties van één keuzeveld. `/p/[id]` toont `BoardView` als die sleutel er is, anders
  `DatabaseView` (`src/app/(werkplek)/p/[id]/page.tsx:174`).

Daardoor hoeft integratie niet over drie losse systemen te gaan. Het gaat vooral om **schermen, routes en
afspraken** bovenop één model.

### 1.2 De borden (Monday) vandaag
Wat er al is (README blok 5 en 6):
- groepen;
- 22 kolomtypes, waarvan 12 in het bordmenu;
- subitems (één niveau, dezelfde kolommen);
- "Wacht op"-afhankelijkheden;
- samentellingen onder een groep;
- rechten per kolom en per groep, afgedwongen op de server;
- updates per item;
- automatiseringen: 9 triggers en 14 acties, met recepten, logboek en lusbeveiliging;
- formulier, tijdlijn, tijdregistratie en itemsjablonen;
- grafiekblokken per database;
- API en MCP.

Weergaven op een bord: alleen **Hoofdtabel, Tijdlijn en Formulier** (`BoardView.tsx:83-99`). Welke je laatst koos,
onthoudt alleen je eigen browser. Een gewone database heeft er acht.

### 1.3 Waar kom je Monday nu tegen?
| Plek | Wat je ziet | Probleem |
|---|---|---|
| Zijbalk | Een bord is een pagina met een Kanban-icoon tussen andere pagina's | Werk heeft geen eigen plek |
| Bord maken | Alleen de knop **Bord** op een lege pagina, of de API | `/bord` in de editor maakt **geen** bord maar een gewone database (`PageEditor.tsx:313`) |
| Bord in een pagina | Database-blok | Je krijgt de Notion-weergaven, **niet** de Monday-hoofdtabel (`DatabaseBlock.tsx`) |
| Item openen | Je gaat naar `/p/{item}` | Je verlaat het bord; er is geen zijpaneel zoals de itemkaart in Monday |
| Notities & taken | Lijst "Toegewezen aan mij" (als `showAssigned` aan staat) | Je ziet een kopie zonder prioriteit, herinnering of herhaling, en hij staat nooit op "voltooid" |
| Overzicht | Widget "Vandaag" mengt notitietaken, To Do en bord-items | Geen "Mijn werk"; je kunt hier niet afvinken |
| Bel | Toegewezen, updates, automatiseringen, @ | Geen Inbox om op updates te antwoorden; meldingen zijn niet per soort in te stellen |
| Focus / Uren | Een bordtaak kiezen; uren per item | Twee losse administraties |

### 1.4 Hoe het echt gebruikt wordt (Ricardo's werkplek, 2 december)
- 152 notities in 16 lijsten, 4 to-do's en 1 bord zonder items.
- In de notities staan veel verborgen actiepunten, vaak voor collega's. Bijvoorbeeld "Dirk inlichten over periode na
  kerst", "Robert op de hoogte stellen" en "Gijs aanpassen". Dat werk heeft nu geen eigenaar, geen datum en geen
  status.

### 1.5 Dingen die nu al niet kloppen (los van het plan op te lossen)

> **Stand 3 december (versie 1.34.0):** 1, 2, 3, 4, 6, 7 en 8 zijn opgelost. 5 is zo bedoeld: een tekstkolom
> "Herhalen" met een herhaalregel maakt op een bord bewust het volgende item aan (en heeft een test). 9 vervalt:
> focus telt niet als uren (besluit 3 december). 7 is opgelost met de werkindex (tabel `row_assignees`, bijgehouden
> door een trigger in de database).

1. **`/bord` maakt geen bord.** `/bord` en `/kalender` maken een gewone database (`PageEditor.tsx:313`).
2. **Een bord in een pagina toont de verkeerde weergave:** `DatabaseView` in plaats van `BoardView`.
3. **"Is dit een taak?" wordt op twee plekken anders bepaald** (`notes-model.ts:145` en `databases.ts:727-736`).
   Een notitie met een deadline staat daardoor in Overzicht "Vandaag", in herinneringen en in de samenvatting, maar
   niet in Vandaag op het scherm Notities.
4. **Verzetten kan in de verkeerde kolom belanden.** Voor een bord-item neemt Notities de eerste datumkolom als
   deadline (`notes-model.ts:90`). Bij twee datumkolommen gaat het dus mis.
5. **"Herhalen" op een bord maakt stilletjes kopieën.** Heeft een bord een tekstkolom met die naam, dan maakt
   afvinken vanuit Notities ongemerkt kopieën (`notes.ts:428`).
6. **Je ziet bewerkknoppen zonder rechten.** Bij toegewezen items denkt het scherm dat je altijd mag bewerken
   (`TickTickView.tsx:302`).
7. **De zoekactie past niet bij borden als hoofdrol.** `myTasks` zoekt toegewezen items met
   `props::text LIKE '%id%'` en kijkt maximaal 3000 rijen na (`databases.ts:743-750`).
8. **Er staat een verouderde opmerking:** de kop van `notes-model.ts:8` zegt nog "Teamtaken (borden) komen hier
   (nog) niet".
9. **Focus en uren zijn niet gekoppeld:** `focus_sessions` en `time_entries` staan los van elkaar.

---

## 2. Wat Monday doet dat ertoe doet (en wat Homebase mist)

Nu Homebase Monday gaat vervangen, is deze tabel de **pariteitslijst**. Na de sessie op Ricardo's laptop vullen we
hem aan met wat collega's echt gebruiken.

| Onderdeel | monday.com | Homebase nu | Gat |
|---|---|---|---|
| **Mijn werk** | Al je items over alle borden, per periode | Deels (Toegewezen aan mij, Vandaag) | **Groot** |
| **Itemkaart** | Zijpaneel met updates, bestanden en activiteit | Een losse pagina | **Groot** |
| **Updates** | Opmaak, bijlagen, 👍, gezien door, vastzetten, antwoorden per mail | Platte tekst, draadjes, @, oplossen | Middel |
| **Inbox** | Alle updates van wat je volgt, met direct antwoorden | Een bel met een lijst | **Groot** |
| **Notificaties** | Per soort en kanaal; een bord volgen | Bel, desktop, samenvatting; geen voorkeuren | Middel |
| **Activiteitenlog** | Elke kolomwijziging | Niet opgeslagen | Middel |
| **Weergaven** | Tabel, kanban, kalender, Gantt, workload, grafiek, formulier; opgeslagen per bord | Drie weergaven, per browser | **Groot** |
| **Dashboards** | Widgets over meerdere borden | Grafiekblok per database | Middel |
| **Automatiseringen en integraties** | Recepten, Teams, Outlook, mail, webhooks | Sterk binnen één bord; alleen e-mail naar buiten | Middel |
| **Gasten** | Gasten op borden, deelbare links, openbare formulieren | Niets | **Groot** |
| **Bord koppelen en spiegelen** | Connect boards, mirror-kolommen | Relatie en samentelling | Klein |
| **Sjablonen** | Een galerij met bordsjablonen | Eén bordsjabloon | Middel |
| **Import en export** | Excel in en uit | Import uit Notion, export van pagina's | Middel |
| **Mobiel** | Volwaardige app met pushmeldingen | Niet nu (R87) | **Opnieuw bekijken** (vraag 7) |

### 2.1 Wat jullie Monday echt doet (screenshots van 2 december)

**Bord *Campagneplanning***
- **Opbouw.**
  - Vijf groepen: Campagnes Q4 2026, Campagnes Q1 2027, Doorlopend (hele jaar), Commerciële jaarkalender en TikTok
    Shop.
  - Alleen in Q4 2026 staan al 30 items en 152 subitems.
  - Een ingeklapte groep toont het aantal items en subitems en een statusbatterij.
- **Eigen naam voor een item.**
  - Een item heet hier "campagne/actie/promo".
  - De hoofdknop heet daarom *New campagne/actie/promo*, en de eerste kolom heet ook zo.
- **Kolommen op het item.**

| Kolom | Wat het is |
|---|---|
| Looptijd | Een tijdlijnbalk die laat zien hoeveel van de periode al voorbij is |
| Deadline | Een **aparte** datum, los van de looptijd |
| Status | Een vlak dat helemaal gekleurd is |
| Eigenaar | Eén of meer personen |
| Campagne Type | Keuzelijst met PR & Events, Korting en Branding |
| Verkoop kanaal | Meerkeuze met B2C WS en B2B; wat niet past, wordt "+2" |
| Land(en) | Keuzelijst |
| Campagne-niveau | Hero, Supporting of Always On |
| Link | Een link |
| Files | Bestanden |

- **Subitems hebben eigen kolommen.**
  - Bij *b2b content 2026* zijn dat Status (met eigen labels Herzien en Geannuleerd), Eigenaar (vaak twee personen),
    Deadline, **Publicatiedatum**, Looptijd en **Com-Kalender** (Mail, LinkedIn of Blog, als gekleurde status).
  - Dat zijn dus andere kolommen dan op het item zelf.
- **Wat je per rij ziet.**
  - Een vinkje om meerdere rijen tegelijk te selecteren.
  - Het aantal subitems.
  - Een updatebubbel met het aantal updates. Is er iets ongelezen, dan wordt hij blauw met een teller.
- **Weergaven.**
  - Main table, Timeline, Waterval, Your view, Kanban, *(OUD) Communicatie…* en Gantt.
  - Ze zijn opgeslagen per bord. Oude weergaven blijven bewaard.
- **Werkbalk.**
  - Zoeken, Persoon (snelfilter op avatar), Filter, Sorteren, Verbergen en Groeperen op.
- **Rechtsboven.**
  - Integrate, Automate (4), Agents (AI), de updates van het bord, Invite (1) en een deellink.

**Itemkaart (*b2b content 2026*)**
- **Tabbladen:** Updates (3), Files, Activity Log en Info Boxes (de kolommen in de kaart).
- **Bovenaan:** *Update via email*, om een update te sturen naar het mailadres van het item.
- **Een update schrijven:** met @, een bijlage, emoji en een AI-knop.
- **Per update:**
  - het aantal keer gelezen (oogje met aantal);
  - een like en een antwoord;
  - een herinnering-belletje;
  - een icoon om er iets van te maken (vermoedelijk een item of taak);
  - de link kopiëren.
- **Lange updates zijn eigenlijk documenten.** Een update van Jorian heeft koppen, vet en opsommingen. Die inhoud
  hoort in Homebase op de itempagina (tabblad Notities). Een update kun je daarom straks *naar de itempagina
  verplaatsen*.
- **Werkstatus.** Bij sommige avatars staat een huisje, waarschijnlijk de werkstatus "thuis".

**Dashboard *Planning & opvolging***
- **Opzet:** 3 gekoppelde borden, met de knoppen Add widget, tekstfilter, People, Filter, Export en Invite.
- **Widget *Communicatie kalender (livedatum)*:** een maandkalender over de borden heen.
  - Hij gebruikt de **livedatum**.
  - Hij toont ook subitems, met als label "subitem | hoofditem".
  - Kleur per persoon of per combinatie van personen, met een legenda.
- **Widget *Werkoverzicht intern (deadlines)*:** dezelfde kalender, maar dan op de **deadline**.
  - Het label is "item | eigenaar of hoofditem".
  - Een volle dag toont "+3 more". Met "+ Add" maak je een item op een dag.

**Wat dit voor Homebase betekent**

| Gezien | Homebase nu | Label |
|---|---|---|
| Subitems met eigen kolommen | Subitems delen de kolommen van het item | **Moet vóór de overstap** (datamodel, fase 0) |
| Aparte deadline naast de looptijd | Homebase pakt de eerste datumkolom, dus hier de *looptijd* (fout 1.5.4) | **Moet**, fase 0 (`board.dueProperty`) |
| Kalender over meerdere borden, op een gekozen datumkolom, met subitems | Kalender per database; grafiekblok per database | **Moet**, fase 2 (kalenderblok, zie 4.8) |
| Opgeslagen weergaven per bord (kanban, Gantt, tijdlijn, eigen weergave) | Drie weergaven, per browser | **Moet**, fase 2 |
| Werkbalk: persoon, filter, sorteren, verbergen, groeperen | Alleen zoeken en "Mijn items" | **Moet**, fase 2 |
| Meerdere rijen selecteren en in één keer aanpassen | Niet aanwezig | **Moet**, fase 2 |
| Eigen naam voor een item per bord | Altijd "item" | Fase 2 (klein) |
| Status als gekleurd vlak, een standaard leeg label | Chips | Fase 2 (vorm) |
| Looptijd met voortgang, jaartal als de periode over de jaargrens loopt | Datum met begin en einde | Fase 2 (vorm) |
| Ingeklapte groep met aantallen en batterij | Batterij onder de groep | Fase 2 (klein) |
| Updatebubbel met ongelezen-teller | Teller van open draadjes | Fase 4 (vraagt "gelezen tot" per persoon) |
| Updates met opmaak, bijlagen, like, aantal keer gelezen, herinnering, link | Platte tekst | Fase 4 |
| Update via e-mail | Niet aanwezig | Fase 4 (vraagt een inkomend mailadres) |
| Tabbladen Files en Activity Log | Niet aanwezig | Fase 4 |
| Integrate en Automate | Automatiseringen zonder koppelingen | Fase 6; welke 4 automatiseringen er zijn, zien we op de laptop |
| Agents (AI) | Niet aanwezig | Afhankelijk van vraag 8 |
| Invite en een deellink | Delen met collega's; geen externen | Fase 5 |
| Werkstatus bij de avatar | Niet aanwezig | Later |

**Gebouwd (versie 1.39.0): opgeslagen weergaven en de werkbalk.**
- Bovenaan een bord staan de weergaven als tabbladen: Hoofdtabel, Tijdlijn en Formulier zoals altijd, plus wat je
  zelf toevoegt met **+** (tabel, Kanban, Kalender, Tijdlijn). Wie het bord mag inrichten, kan een tabblad hernoemen of
  verwijderen. De weergaven staan in het schema van het bord, dus iedereen ziet dezelfde; je laatst gekozen tabblad
  onthoudt je browser.
- De werkbalk heeft **Persoon** (snelfilter op een avatar), **Filter**, **Sorteren**, **Verbergen** (kolommen) en
  **Groeperen op** (een andere status- of keuzekolom; alleen groepen met items, zoals in Monday). Op een bord met
  rechten per groep kan groeperen op iets anders niet.
- Wat je in de werkbalk aanpast, geldt eerst alleen voor jou (bewaard in je browser). Met *Opslaan in weergave* zet
  je het voor iedereen vast; *Terugzetten* haalt je eigen aanpassingen weg.
- Via de API en MCP gaat dit met `update_database_schema` (weergaven met `filters`, `sorts`, `groupBy` en `hidden`).
- Ook gebouwd (versie 1.39.0):
  - **Meerdere items tegelijk**: een vinkje per item (en per groep alles), dan een balk onderin met *Waarde
    aanpassen* (kies een kolom en vul één waarde in voor allemaal), *Verplaatsen* (naar een groep), *Archiveren* en
    *Verwijderen* (subitems gaan mee), alles met Ongedaan maken; Esc wist de selectie. API en MCP: `update_rows`
    (dezelfde waarden voor een lijst rijen; wat je niet mag aanpassen, staat in `skipped`).
  - **Mijn weergave**: elk bord heeft een tabblad *Mijn weergave* met alleen de items waar jij in een persoonskolom
    staat, ook via een subitem. Eén weergave voor iedereen, met voor ieder een eigen inhoud. Via ••• bij een
    tabblad kopieer je een link die meteen die weergave opent (`?weergave=…`); wie de link naar Mijn weergave opent,
    ziet zijn eigen items. Opslaan met de werkbalk maakt er een echte weergave van (veld `mine` op de weergave).
  - **Eigen naam voor een item**: klik op de kop van de eerste kolom ("Item") en noem het bijvoorbeeld *campagne*;
    de knop wordt *Campagne toevoegen* en onder elke groep staat *+ campagne toevoegen*. Veld `board.itemName`.
  - De looptijdbalk zet het jaartal erbij als de periode over de jaargrens loopt.

### 2.2 Aanvullingen van Ricardo (2 december)

**Weergaven**
- **Waterval** is de watervalmethode: een Gantt met afhankelijkheden, zoals in Instagantt. Marketing werkt er niet
  mee, maar **R&D wel**. Daarmee hoort R&D ook bij de overstap, met eigen eisen.
- **Your view** toont alleen de items waar jij bij betrokken bent. In Homebase wordt dat een vaste persoonlijke
  weergave op elk bord, met het filter *ik ben betrokken*:
  - ik sta in een personenkolom;
  - ik heb het gemaakt;
  - ik volg het;
  - ik ben genoemd in een update.

**Werkruimtes en mappen**
- De borden staan in *EXIT Toys Workspace* en daarbinnen in mappen, zoals **CRO** en **Marketing**.
- In Homebase worden dat ruimtes of pagina's in een ruimte. Hoe we dat precies indelen, bepalen we tijdens de
  laptopsessie.

**Dashboard *Planning & opvolging***
- Het dashboard heeft 3 gekoppelde borden:
  - *Project LP's en PDP's* (CRO);
  - *Campagneplanning* (Marketing);
  - *Content & creatie* (Marketing).
- Bij het koppelen staat de optie aan om *nieuwe borden aan alle bestaande widgets toe te voegen*.

**Instellingen van een kalenderwidget**

| Instelling | Wat het doet |
|---|---|
| Kolommen tonen | Per bord, en apart voor de subitems, welke datumkolommen meedoen. Alles in één keer of per bord. In dit dashboard staat overal *Deadline* aan, bij Content & creatie *Volgende deadline*. Looptijd, Publicatiedatum, Productieperiode en *Last updated* staan uit. |
| Periode | Een begin- en einddatum. Dat kan alleen als een bord twee datumkolommen heeft waarvan de eerste vóór de tweede ligt. |
| Kleur | Alles in één keer of per bord. Nu *Eigenaar* (3/3); subitems *zoals het hoofditem*. |
| Label | Per bord een kolom, nu *Eigenaar*. Zo ontstaat "RedDot \| Ricardo Klaassen". |
| Extra | Uren tonen, legenda tonen (aan), weekenden verbergen, itemnamen verbergen, de laagste subitems tonen, standaardduur van een afspraak (30 min). |
| Borden | Welke van de gekoppelde borden deze widget gebruikt. |
| Groepen | Per bord *alle groepen*, *de bovenste groep* (die meeschuift: "nu Campagnes Q4 2026") of een eigen keuze. Er bestaan archiefgroepen (*Archief*, *Afgerond/Archief*). |

Content & creatie heeft 13 groepen, onder meer Greenwashing Act/EmpCo, Nieuwsitems, Nieuwe collectie 2027, Blog &
SEO, Fotoshoots, Dealeraanvragen en Afgerond/Archief. De groepen zijn daar dus *werkstromen* en geen periodes, zoals
bij Campagneplanning. Homebase moet allebei goed kunnen.

**Invite**
- Iemand toevoegen aan een bord, binnen of buiten EXIT. Een bord heeft dus **leden**.
- In Homebase deel je nu per pagina met een collega. Er komt een dialoog **Leden van dit bord**:
  - een collega: lezen, reageren, bewerken of beheren;
  - iemand van buiten EXIT: via een externe weergave (4.11).
- De leden zijn ook de standaardvolgers voor meldingen.

**Mail en deadlines**
- Er gaat mail uit voor deadlines: **3 dagen ervoor en op de dag zelf**.
- Ook bij een reactie of een @-vermelding is een mail gewenst.
- Let op het verschil. De knop *Update via email* in Monday is iets anders: daarmee *stuur* je een mail naar een item,
  en die verschijnt dan als update. Wat Ricardo beschrijft, zijn **meldingen per mail**. Dat staat nu in 4.5. Of ook
  mailen naar een item nodig is, staat als vraag 17.

### 2.3 Kolomtypes: Monday naast Homebase
Monday heeft een kolomkiezer met een zoekveld, de categorieën *Essentials*, *Super useful*, *Team Power-Up*, *Board
Power-Up* en *Combos*, en per type een korte uitleg. We hoeven niet alles te bouwen, maar we moeten weten wat er
bestaat.

**Opvallend: Homebase kent meer types dan het bordmenu laat zien.** Het menu biedt er 12 aan (`BoardView.tsx:33-46`).
Deze ontbreken daarin, terwijl ze wél bestaan:
- *multiSelect*. Dat is de Monday-**Dropdown**, en Campagneplanning gebruikt die veel: Verkoop kanaal, Land(en) en
  Campagne-niveau.
- *relation* (Connect boards).
- *rollup* (zo goed als Mirror).
- *formula*.
- *place*.
- de kolommen voor gemaakt en bewerkt door/op.

| Monday | Homebase nu | Label |
|---|---|---|
| Status | `status` | Er; de vorm moet naar Monday (gekleurd vlak) |
| Priority | `select` (geen kant-en-klare set) | **Moet**: kant-en-klare set (Kritiek/Hoog/Middel/Laag). Telt mee als prioriteit in de taakkern (3.2) |
| Label | `select` | Er |
| People | `person` (meerdere personen) | Er; teams als waarde komt later |
| Dropdown | `multiSelect` | **Moet**: in het bordmenu, met "+2" als het niet past |
| Text / Long text | `text` | Lange tekst: bij overloop een tekstballon of het paneel (klein) |
| Numbers | `number` | Er; eenheid (€, %) en samenvatting kiezen (som, gemiddelde) |
| Date | `date` | Er |
| Timeline | `date` met begin en einde | **Moet**: tonen als balk met voortgang |
| Checkbox | `checkbox` | Er |
| Link | `url` | Er |
| Files | `files` | Er; ook een tabblad Bestanden in het paneel (4.2) |
| Phone, Email | `phone`, `email` | Er |
| Location | `place` | Er; een kaartweergave is *later* |
| Item ID | `id` | Er |
| Auto number | — | Later. Een volgnummer per groep of bord; `id` loopt niet mee met de volgorde |
| Creation log / Last updated | `createdBy`/`createdTime`, `lastEditedBy`/`lastEditedTime` | Er, nu als twee kolommen. Monday zet persoon en datum in één cel. Dat is alleen vorm |
| Connect boards | `relation` | **Moet**: in het bordmenu, met een prettige keuzelijst van items |
| Mirror | `rollup` (alleen lezen) | **Moet** voor *Volgende deadline* (vraag 19): het vroegste open datum-item over een relatie. Of `min` over datums werkt, moet ik nog controleren. Een gespiegelde waarde bewerken (dat kan in Monday) is *later* |
| Formula | `formula` | Er; in het bordmenu zetten |
| Dependency | `relation` met `dependsOn` ("Wacht op") | Er; uitbreiden in fase 2b (soorten, vertraging) |
| Time tracking | `timeTracking` | Er; totalen per groep en bord *later* |
| Button | Automatiseringsknoppen in het itemmenu | Later: als echte kolom met een knop in de cel |
| Progress tracking | Samentelling `percentChecked` | Later: voortgang uit statuskolommen, ook van subitems (gewogen) |
| Tags | `multiSelect` per bord | Later: tags die over borden heen gelden |
| Rating, Vote | — | Later (klein) |
| Week, Hour | Datum met tijd | Later, of via formule |
| Country, Color picker, World clock | — | Waarschijnlijk niet |
| monday Doc, Meeting notes, Creative brief | De itempagina (elk item is al een document) | **Doen we anders**: één document per item, gestart vanuit een paginasjabloon (notulen, briefing). Een extra kolom per document is niet nodig. Het Notion-deel doet dit beter |
| Accounts, Contacts | — | Niet (CRM) |
| **Combo's** Date + Status, Timeline + Status | — | **Moet**, en het komt bijna vanzelf. Met `board.dueProperty` en de status weet het bord wanneer iets te laat is. De datumcel kleurt rood als hij voorbij is en het item niet klaar is, en krijgt een vinkje als het item klaar is |
| Combo Timeline + Numeric | — | Later (de duur in dagen naast de looptijd, via formule) |

**De kolomkiezer zelf** wordt zoals die van Monday:
- een zoekveld;
- de categorieën *Basis*, *Handig*, *Koppelen en berekenen* en *Team*;
- een korte uitleg per type;
- de combo's als kant-en-klare pakketjes, zoals *Deadline met status*.

Dit staat in fase 2.

**Gebouwd (versie 1.39.0):**
- De kolomkiezer van een bord heeft een zoekveld (ook op de Monday-naam: *mirror*, *connect*, *dropdown*), de
  categorieën *Basis*, *Handig*, *Koppelen en berekenen*, *Automatisch* en *Pakketjes*, en bij elk type een regel
  uitleg. Nieuw in het bordmenu: Dropdown, Prioriteit (Kritiek, Hoog, Middel, Laag), Plaats, Item-ID, Bord koppelen,
  Spiegelen, Formule en de vier automatische kolommen. Koppelen, spiegelen en formule vragen eerst hun instellingen.
- *Deadline met status* voegt een kolom Deadline toe (en een status als die er nog niet is) en maakt hem de deadline
  van het bord. In het kolommenu van elke datumkolom staat *Gebruik als deadline van het bord*; dat stuurt Mijn
  werk, herinneringen en de agendafeed. Was dat eerst alleen via de naam "Deadline" te raden, nu kies je het.
- De deadlinecel kleurt rood als de dag voorbij is en het item niet klaar is, en krijgt een vinkje (doorgestreept)
  als het klaar is. Bij een looptijd telt de einddatum; *Geannuleerd* is nooit te laat.
- Ook gebouwd (versie 1.39.0):
  - **Looptijd als balk**: een datum met begin en eind staat op een bord als balk die vol loopt met de verstreken
    tijd (in de tooltip het aantal dagen en het percentage), rood als het item te laat is.
  - **"+2" in een volle dropdowncel**: zoveel keuzes als er passen, de rest als "+2" met de namen in de tooltip; bij
    een smallere kolom meet de cel opnieuw.
  - **Getallen**: een eigen eenheid achter het getal ("1.200 stuks") en een keuze wat er onder de groep staat (som,
    gemiddelde, mediaan, laagste, hoogste, aantal ingevuld of niets). Velden `numberUnit` en `numberSummary`, ook via
    `update_database_schema`.
  - **Keuzelijst bij Bord koppelen**: gekoppelde items bovenaan, de rest per groep van het andere bord met hun
    status, zoeken (wat met het woord begint eerst), pijltjes en Enter, en *Nieuw item "…" in …* als je in dat bord
    mag bewerken.

---

### 2.4 Automatiseringen en borden in jullie Monday (screenshots van 3 december)

**Campagneplanning (vier actief, één uit)**

| # | In Monday | Kan Homebase dit nu? |
|---|---|---|
| 1 | Als de Deadline aanbreekt en de status is *In de maak* (+3 andere), stuur iemand een melding | **Ja**: datumtrigger, voorwaarde "is een van" en een melding |
| 2 | Als de **Publicatiedatum van een subitem** aanbreekt en het **hoofditem** de status *Klaar voor lancering* (+2) heeft, meld het aan Ricardo (+2) | **Ja** (1.39.0): automatisering op subitems met een voorwaarde bij het hoofditem |
| 3 | Elke dag: als de **Deadline van een subitem** verstreken is en het **hoofditem** *In de maak* (+4) is, stuur iemand (+1) een melding | **Ja** (1.39.0): zelfde manier, elke dag voor elk subitem |
| 4 | Elke dag: als de Deadline van een item verstreken is en de status *In de maak* (+3) is, stuur iemand een melding | **Ja**: elke dag, met de voorwaarden "verlopen" en "is een van" |
| 5 | *(uit)* Maak de maker eigenaar van een nieuw item | **Ja** (`assign` met de maker) |

**Business Automation Tasks (zes actief, twee uit)**

| # | In Monday | Kan Homebase dit nu? |
|---|---|---|
| 1–2 | Als de Due date aanbreekt en de status is niet *Klaar*, stuur iemand een melding (twee keer, waarschijnlijk naar twee personen) | **Ja** |
| 3 | *(uit)* Als de status van een subitem *Klaar* wordt, archiveer het item | **Ja** (1.39.0): op subitems, met *archiveer* bij het hoofditem |
| 4 | *(uit)* Als de status *Klaar* wordt, archiveer het item | **Ja** (1.39.0): actie *Archiveer het item* (R21) |
| 5 | Als de status van een **subitem** *Klaar* wordt, zet bij het **hoofditem** *Datum afgerond* op vandaag | **Ja** (1.39.0): *zet een datum* bij het hoofditem |
| 6 | Als er een **subitem** gemaakt wordt, zet bij het **hoofditem** *Datum aangemaakt* op vandaag | **Ja** (1.39.0): idem |
| 7 | Als er een item gemaakt wordt, zet *Datum aangemaakt* op vandaag | **Ja**, maar het is overbodig: Homebase weet al wanneer een item gemaakt is (het kolomtype *Gemaakt om*) |
| 8 | Als de status *Klaar* wordt, zet *Datum afgerond* op vandaag | **Ja** |

**Wat hieruit volgt (R55)**
- Bijna alles gaat over **deadlines plus status** (melden) en **datums bijhouden**. Homebase kan dat al, behalve als
  er een subitem bij komt kijken.
- Bouwen:
  - triggers op subitems: *subitem gemaakt*, *status van subitem veranderd*, *datum van subitem breekt aan*,
    *datum van subitem verlopen*;
  - voorwaarden op het **hoofditem**;
  - acties op het **hoofditem**: datum zetten, status zetten, archiveren.
- Twee "slimme kolommen" maken automatiseringen overbodig:
  - **Gemaakt om**: bestaat al als kolomtype;
  - **Afgerond op**: nieuw. Wordt automatisch gevuld als de status in de groep *klaar* komt, en leeg als hij
    terugkomt.
- **"Iemand een melding sturen"** is in Monday meestal "de mensen in de kolom Eigenaar". Bij de import zetten we dat
  om naar "personen in kolom Eigenaar". Vaste namen ("Ricardo +2") gaan alleen mee als ze nog kloppen.
- Monday's labels *Minor*, *Major* en *Critical* zeggen hoe belangrijk een automatisering is. Homebase heeft die niet
  nodig. Wel tonen we bij elke automatisering het **laatste resultaat**, en of hij is mislukt (er is een log, met
  `lastError`).
- **Gebouwd (versie 1.39.0): automatiseringen op subitems.** Op een bord met subitems kies je bovenaan in de bouwer
  *Draait op: items* of *subitems*. Op subitems gelden de triggers voor subitems (*subitem gemaakt*, *status van
  subitem verandert*, *datum van subitem breekt aan*, elke dag *voor elk subitem*), en kan een voorwaarde *bij het
  hoofditem* kijken. De acties *zet een kolom*, *maak leeg*, *zet een datum*, *verplaats naar groep*, *archiveer* en
  *schrijf een update* kunnen *bij het hoofditem*; {item} blijft het subitem. Een automatisering op items draait niet
  meer voor subitems (zoals in Monday). Met twee recepten (*Subitem te laat* en *Subitem klaar*). Daarmee kunnen alle
  vier de actieve automatiseringen van Campagneplanning (#2 en #3 nu ook) en #3, #5 en #6 van Business Automation
  Tasks. Kolom `board_automations.level`; in de MCP `level` en `on: "parent"` bij `save_board_automation`.
- **Gebouwd (versie 1.39.0): de slimme kolom *Afgerond op*** (kolomkiezer, groep Automatisch). Komt de status in de
  groep klaar (niet *gestopt*), dan zet de server het tijdstip; gaat hij terug, dan wordt het leeg. Zelf invullen kan
  niet, ook niet via de API. Op een bord met subitems kijkt het veld naar de status van zijn eigen niveau. Voeg je de
  kolom later toe, dan krijgen items die al klaar zijn het moment uit het activiteitenlog (anders blijft het leeg).
  Telt als datum in filters, sorteren, de kalender en de export. Automatisering #8 van Campagneplanning ("zet Datum
  afgerond") is daarmee overbodig. Type `completedTime`; code: `completedPatch` in `src/lib/db-model.ts`.

**Borden en werkruimtes**

| Werkruimte | Borden in Monday | Voorstel |
|---|---|---|
| Marketing | Planning & opvolging (dashboard), Campagneplanning, Content & creatie, OKR | Over in mijlpaal B; het dashboard als pagina (4.8) |
| Marketing › CRO | Project LP's en PDP's, Zwembad categoriepagina (gedeeld met externen), CRO – Meta – E-mail | Over met Marketing (mijlpaal B/C) |
| Marketing › Overig | High-midfunnel strategie, Digital Marketing B…, Organic Growth, OKR '27 | Alleen wat nog actief is (vraag 42) |
| Business Automation | Business Automation Tasks (gedeeld met externen), Uren (dashboard), MCP server, Code projecten | Een eigen mijlpaal na Marketing; Uren hangt af van vraag 43 |

- In Homebase wordt elke werkruimte een **gedeelde ruimte van het team** (R52). Mappen worden pagina's binnen die
  ruimte.
- Het icoon met de mensjes bij *Zwembad categoriepagina* en *Business Automation Tasks* betekent in Monday een
  **deelbaar bord**, met gasten van buiten. Dat zijn vermoedelijk de externe partners (vraag 45).
- Niet alles hoeft over. Een bord dat niet overgaat, exporteren we één keer naar Excel en bewaren we in Box.

### 2.5 Dealeraanvraag en Uren (screenshots van 3 december)

**Het formulier Dealeraanvraag (Monday WorkForms)**

| # | Vraag | Verplicht | Kan het formulier in Homebase dit? |
|---|---|---|---|
| 1 | Naam van de dealer (met hulptekst "en dealernummer") | ja | Ja (titel of tekst) |
| 2 | Land/regio dealer | ja | Ja (tekst, of beter een keuzelijst) |
| 3 | Naam van de aanvrager | ja | Overbodig: Homebase weet wie het invult (de maker) |
| 4 | Soort aanvraag | ja | Ja (keuze) |
| 5 | Details aanvraag (formaat, bestandsvereisten) | ja | Ja (tekst) |
| 6 | Inhoud & boodschap | ja | Ja (tekst) |
| 7 | Volgende deadline: "minimaal 3 werkdagen vanaf vandaag" | ja | **Deels**: de datumvraag bestaat, maar de controle op "minimaal 3 werkdagen" niet |
| 8 | Prioriteit | ja | Ja (keuze of status) |
| 9 | Hoe wil je de bestanden ontvangen? | nee | Ja (tekst) |
| 10 | Opmerkingen of speciale instructies | nee | Ja (tekst) |
| 11 | Bestanden (uploaden) | nee | **Nee**: een vraag met bestanden kan nog niet (`FORM_TYPES` in `src/lib/db-model.ts`) |
| 12 | Link | nee | Ja (url) |
| – | "Save as draft" | – | Nee |
| – | EXIT-logo en kop | – | Nee (alleen titel en beschrijving) |

**R56. Formulieren op Monday-niveau, voor verzoeken.** Hoort bij R51 en mijlpaal B.
- **Bestanden** als vraag (upload), met dezelfde limiet als bijlagen.
- **Datumcontrole:** "minimaal N werkdagen vanaf vandaag". Dat gebruikt dezelfde werkdagen als R36. De foutmelding
  noemt de eerste datum die wel mag.
- **Hulptekst** per vraag bestaat al. Lange teksten moeten wel netjes worden afgebroken.
- **Aanvrager automatisch:** de invuller komt in een personenkolom *Aanvrager*. Die kolom krijgt de meldingen bij
  geaccepteerd, afgewezen of klaar.
- **Concept bewaren:** het formulier onthoudt wat je invulde, ook als je het tabblad sluit. In de browser is dat
  genoeg.
- **Logo of afbeelding bovenaan**, zodat het formulier herkenbaar is.

**Het dashboard Uren (Business Automation)**
- Een lijngrafiek per maand met twee lijnen, *Uren gerealiseerd* en *Uren inschatting*, en een rode stippellijn
  *Max 70u/week*. Volgens de inventaris (2.6) is dat alleen een referentielijn, geen budget.

**R57. Grafiekblok met tijd en een grenslijn.** Het grafiekblok per database bestaat al (4.8). Daar moet bij:
- groeperen per week of per maand, op een datumkolom;
- meerdere reeksen, elk de som van een getalkolom (inschatting naast gerealiseerd);
- een **grenslijn** met een eigen label en kleur;
- filters, bijvoorbeeld per persoon of per bureau.

Dit hoort bij de mijlpaal van Business Automation, niet bij die van Marketing.
- **Let op:** de lijn staat per *week* (70u) en de grafiek per *maand*. In Homebase tonen we de grens in dezelfde
  eenheid als de grafiek. Per maand wordt het dan ongeveer 70 × 4,3 = 300 uur. Of de grafiek toont standaard per week.

**R58. Gasten uit Entra zijn standaard extern.** Elk Entra-account dat inlogt, wordt nu een gewone gebruiker
(`upsertUserFromLogin` in `src/auth.ts`). Nodigen we externen uit als gast in Entra (vraag 44), dan moet Homebase ze
herkennen als **extern**, aan de soort account in de inlog. Een extern account:
- ziet niets, tot iemand het aan een bord of een deel van een bord toevoegt;
- staat niet in de lijst met collega's;
- kan geen ruimtes of borden maken.

Dit is klein, maar moet er zijn vóórdat de eerste gast inlogt.

**Business Automation en de externe partner**
- Business Automation werkt met het ontwikkelbureau (Dicode) in een sterk afgeschermd deel van
  *Business Automation Tasks*.
- Ricardo wil dat zo veel mogelijk 1-op-1 overnemen. Isabel beslist straks, als lead van Business Automation, hoe
  het precies wordt.
- Het plan gaat uit van dezelfde afscherming per bord en per kolom (4.11), met gasten uit Entra (R58).

### 2.6 Monday-inventaris (3 december)

Alle borden die overgaan zijn met een aparte sessie doorgelopen, alleen lezend. Het volledige verslag staat op een
privépagina in Homebase (*Monday-inventaris*), omdat daarin details staan die niet in deze openbare repo horen.
Hieronder staan de conclusies.

**Omvang: klein, en dat is goed nieuws**

| Bord | Groepen | Kolommen (item / subitem) | Weergaven | Items + subitems |
|---|---|---|---|---|
| Campagneplanning | 6 | 12 / 9 | 7 | ca. 254 |
| Content & creatie | 14 | 24 / 9 | 7 | ca. 351 |
| OKR | 6 | 8 / 5 | 3 | ca. 27 |
| Project LP's en PDP's | 6 | 6 / 4 | 1 | ca. 150 |
| CRO – Meta – E-mail | 15 | 10 / 5 | 4 | ca. 124 |
| Zwembad categoriepagina | 1 | 7 / 5 | 5 | 1 item met subitems |
| Business Automation Tasks | 16 | 20 / 14 | 10 | ca. 201 |

- Het grootste bord heeft zo'n 350 regels. Het dashboard Planning & opvolging telt er samen ongeveer 900.
- De eis "1000 rijen binnen 1 seconde" (R26) dekt dus alles ruim. R5 blijft nodig voor live samenwerken, maar
  snelheid bij grote aantallen is geen risico.
- Er zijn geen exotische kolomtypes. De types die gebruikt worden:
  - naam, subitems, datum, periode (van–tot), status, personen, keuzelijst (meerdere keuzes);
  - link, bestanden, tekst, lange tekst, getal;
  - item-ID, spiegel en formule.

  Homebase heeft ze allemaal: een datum met einddatum, een samentelling voor de spiegel, een formule en een id.
  *Priority* is gewoon een statuskolom.

**Subitems met eigen kolommen zijn een harde eis (R6)**
- Bij Campagneplanning, Content & creatie en Business Automation Tasks hebben subitems **andere kolommen** dan de
  items. Een paar voorbeelden:
  - *Publicatiedatum*, *Com-kalender* en *Wie?* staan alleen bij subitems;
  - Business Automation heeft 14 kolommen bij subitems.
- De spike uit R6 hoeft dus niet meer te kiezen *of* subitems eigen kolommen krijgen, alleen *hoe*.

**Eén set statussen in plaats van vijf varianten (R59)**
- De statussets per bord lijken op elkaar, maar verschillen:
  - in de labels (*Wijzig status* naast *Wijzig Status*);
  - in de taal (Engels bij OKR en sommige subitems);
  - in de opties (*Klaar voor [persoon]*, *Design af*, *Briefing bij bureau*).
- **Voorstel:** één standaardset voor de borden van Marketing, gekoppeld aan de statusgroepen (R22). Een bord mag
  extra labels toevoegen.

| Statusgroep | Labels |
|---|---|
| nog niet gestart | Nog niet gestart |
| bezig | In de maak, Feedback nodig, Herzien, Vastgelopen, Klaar voor lancering, Doorlopend |
| klaar | Live, Volledig afgerond |
| gesloten | Geannuleerd |

- *Wijzig status* is in Monday het lege label. In Homebase wordt dat "Geen status" (R38).
- Of *Live* als klaar telt, is vraag 49.
- **Gebouwd (versie 1.35.0):** deze set is de standaard voor elk nieuw bord en voor nieuwe subitems. Er is een vierde
  statusgroep **Gesloten** (R22): niet open en niet klaar, dus niet in Mijn werk, herinneringen of grafieken van open
  werk. *Live* telt als klaar (advies bij vraag 49). Het filter "is niet klaar" heet nu "is nog open".

**Opschonen bij de import, niet overnemen**
- Weergaven die naar verdwenen kolommen of groepen verwijzen:
  - de Gantt *Productieperiode* in Waterval;
  - *Advertenties*;
  - *(OUD) Communicatie Kalender*;
  - de groepenlijst van de dashboardkalender.
- *Com-kalender* is een statuskolom die als kanaalkeuze wordt gebruikt. Dat wordt een **keuzeveld**, met één
  optielijst op alle borden. Nu wijkt Content-subitems af: *Google Bedrijfsposts* en geen *Nieuws*.
- Placeholder-opties zoals *Option 3*, *New option* en *Dup. of Status* gaan niet mee.
- Groepen met een persoonsnaam, de dubbele groep *Overig*, en groepen die eigenlijk een status zijn (*Backlog*,
  *Afgerond* per stroom bij CRO – Meta – E-mail) ruimen we op (vraag 52).
- **Uren:** de formules (item + subitem) en de som op het dashboard doen hetzelfde. In Homebase wordt het één
  samentelling: *Totaal uren* = eigen uren + de som van de subitems. De grafiek telt rijen van items en subitems.

**Weergaven die nodig zijn**
- **Tabel, kanban, tijdlijn/Gantt** (subitems onder hun item, met een lijn voor vandaag en weekenden), **kalender**
  en **formulier**.
- **Your view:** Eigenaar = ik, ook op subitems. Dit is *Mijn weergave* in het plan.
- **Groeperen op een kolom**, bijvoorbeeld Prioriteit of Tijdlijn.
- **Filteren op groepen**, zoals de weergaven per stroom bij CRO – Meta – E-mail.
- **Waterval** is in Monday een weergave met drie widgets: twee Gantts en een grafiek. In Homebase is een bord ook
  een pagina. Daar zetten we gewoon een tijdlijnblok en een grafiekblok in. Een apart weergavetype is niet nodig.

**Dashboard Planning & opvolging**

| Widget | Wat Homebase moet kunnen |
|---|---|
| Communicatie kalender | Kalenderblok over borden. Kies **per bord** de datumkolom (hier de Publicatiedatum van subitems) en **welke groepen** meedoen. Kleur en label per eigenaar |
| Werkoverzicht intern (deadlines) | Kalenderblok over drie borden, elk met een eigen deadlinekolom (*Deadline* of *Volgende deadline*), plus de subitems. Subitems krijgen de kleur van hun item |
| Takenlijst per persoon | **Lijstblok over borden**, gegroepeerd op eigenaar en gesorteerd op deadline, met kolommen die je kunt verbergen. Het team-Mijn-werk; dat gebruikt de werkindex (R11) |

- Het dashboard is openbaar binnen het bedrijf; alleen de eigenaren passen het aan. In Homebase: een pagina in de
  ruimte van Marketing, alleen bewerkbaar voor de eigenaren.

**Dealeraanvraag**
- Aanvragen komen nu in *Content & creatie*, groep *Dealeraanvragen*. Daardoor heeft dat bord 24 kolommen, waarvan
  er ongeveer 13 alleen voor dealeraanvragen zijn. Voorbeelden: Soort aanvraag, Formaat video, Resolutie afbeelding
  en Land/regio.
- Bij elk nieuw item in die groep, of een item dat erheen verplaatst wordt, krijgen twee vaste collega's een melding.
  - Homebase kan dat al: de triggers *item gemaakt* en *groep gewijzigd*, met een voorwaarde op de groep.
- Nieuwe items krijgen standaardwaarden: Status *Nog niet gestart*, Prioriteit *Normaal*.
  - Homebase heeft standaardwaarden per weergave. Een **standaardwaarde per kolom** is klein werk en hoort bij
    mijlpaal B.
- Na het insturen kan de invuller zijn aanvraag **bekijken en aanpassen**. In Homebase ziet de invuller zijn
  inzending nu niet; dat lost R51 op met een lijst "Mijn verzoeken".
- *Afgerond* bij Prioriteit hoort niet in het formulier. Een formuliervraag krijgt daarom de optie om **keuzes te
  verbergen**.
- Er staat een tweede formulier op het bord (*Advertentie formulier*), plus een weergave die niets meer toont
  (vraag 51).
- **Voorstel:** maak er in Homebase een eigen bord **Verzoeken Marketing** van (R51), met de dealerkolommen.
  *Content & creatie* houdt dan zo'n 11 kolommen over (vraag 50).

**Business Automation Tasks en het ontwikkelbureau (R60)**
- De externe partner is één account, met de rol *Assigned contributor*:
  - **Zichtbaar:** alleen items waar hij in de kolom *Person* of *[bureau]* staat, of die hij zelf maakte, met hun
    subitems.
  - **Alle kolommen** ziet hij, ook uren en prioriteit.
  - **Mag:** die items en subitems bewerken, updates plaatsen en bestanden uploaden.
  - **Mag niet:** items maken, verplaatsen of verwijderen, en kolommen, groepen, weergaven of automatiseringen
    beheren.
- Homebase kan nu per **kolom** en per **groep** afschermen (`src/lib/board-model.ts`), maar niet per **rij**. Dat
  is het ontbrekende stuk.
- **R60. Rijen alleen voor wie erop staat.** Een bordregel *"ziet alleen rijen waar hij in kolom X of Y staat, of die
  hij zelf maakte"*. De regel geldt voor een persoon of een groep personen, en de subitems gaan mee. Daarbij hoort
  het recht *"geen nieuwe rijen"*.
  - De afscherming werkt op de server, op dezelfde plek als de bestaande regels: schema, rijen, API, zoeken en taken.
  - Hoort bij de mijlpaal van Business Automation. Isabel bepaalt de details.
- **Let op bij vraag 44:** het account van het bureau heeft een **e-mailadres op ons eigen domein**. Dan staat het
  waarschijnlijk al gewoon in jullie Entra, en kan het nu al inloggen in Homebase. Een gastuitnodiging is dan niet
  nodig. Wel moet Homebase het account dan als **extern** kunnen aanmerken: een beheerder zet dat met de hand
  (R58), of het gebeurt via een Entra-groep "Extern".

**Meldingen per mail**
- Die staan bij Ricardo aan voor:
  - @-vermeldingen;
  - updates op items die hij bezit;
  - antwoorden in een gesprek;
  - toegewezen worden;
  - meldingen uit automatiseringen.

  Updates op items die hij alleen volgt, staan uit. Dat is precies het standaardpakket voor Homebase (R12, R53).
- Een bord **dempen** (geen meldingen van dit bord) wordt gebruikt, bij Business Automation Tasks. Dat hoort erbij.

**R&D**
- In Monday is er geen watervalbord dat Ricardo kan zien. De map R&D is leeg.
- R&D plant dus vermoedelijk buiten Monday, zoals in Instagantt (vraag 54).
- Mijlpaal E wacht daarom op een gesprek met Jeroen. Tot dan bouwen we geen mijlpalen, basislijn of kritieke pad,
  alleen afhankelijkheden (die zijn er al).

## 3. Taken: één taak, twee gewichten (de middenweg)

### 3.1 Het probleem
- **Monday is zwaar voor kleine dingen.** Voor "Dirk inlichten" moet je een bord kiezen, een groep, een status en
  kolommen. Dat doet niemand, en dan verdwijnt het in een notitie.
- **TickTick is licht, maar staat los.** Een to-do weet niet bij welk project hij hoort. Zie je project, dan zie je je
  kleine stappen niet, en andersom.
- **Alles op één hoop is ook niet goed.** Zet je alle to-do's op borden, dan worden de borden vol ruis en voelt het
  zwaar. Houd je ze los, dan valt het werk uit elkaar. Allebei willen we niet.

### 3.2 De middenweg
Er is **één soort taak**, in **twee gewichten**. Ze delen een vaste kern en zijn met drie bruggen verbonden.

| | **To-do** (licht, TickTick) | **Item** (zwaar, Monday) |
|---|---|---|
| Voor | Eén handeling, voor jezelf | Een project of werk waar anderen op wachten of meekijken |
| Waar | Je takenlijsten (Postvak In, Persoonlijk, Werk…) | Een bord in een ruimte, in een groep |
| Velden | Alleen de kern | De kern plus alle kolommen van het bord |
| Wie ziet het | Alleen jij | Iedereen met toegang tot het bord |
| Extra | Snel invoeren, herhalen, herinneren | Updates, subitems, automatiseringen, rechten, tijd, tijdlijn |

**De taakkern** is voor beide hetzelfde en betekent overal hetzelfde: titel, klaar, deadline (met tijd), eigenaar,
prioriteit, herinnering en herhalen.
- Mijn werk, Overzicht, herinneringen, de samenvatting per mail, Focus en de API lezen allemaal alleen de kern.
- Daardoor tonen ze een to-do en een item op dezelfde manier en vink je ze op dezelfde manier af.
- Op een bord zijn deadline, eigenaar en prioriteit **gekozen kolommen** (zie 5.2). Er wordt niet meer gegokt op "de
  eerste datumkolom".
- Herinnering en herhalen worden ook op items mogelijk. De herinnering is **persoonlijk**: jij krijgt het seintje, je
  collega niet.

### 3.3 De drie bruggen
1. **Ophangen ("hoort bij").** Een to-do kan bij een item horen, zonder zelf een item te worden.
   - *"Dirk inlichten over periode na kerst"* hoort bij het item *Kerstcampagne 2026*.
   - In Mijn werk staat onder de to-do een klein label: `↳ Kerstcampagne 2026`.
   - In het itempaneel staat een tabblad **Mijn stappen (1/3)** met jouw to-do's voor dit item. Alleen jij ziet ze.
   - Zo zie je je kleine stappen bij het grote werk, zonder het bord te vervuilen.
2. **Promoveren ("Maak er een item van").** Een to-do die groeit, maak je met één klik een item.
   - Een to-do groeit als iemand anders erop moet wachten, of als hij langer duurt dan een dag.
   - Je kiest een bord en een groep. Titel, datum, prioriteit, tekst en geschiedenis gaan mee.
   - Het is dezelfde rij met hetzelfde id, dus links en @-verwijzingen blijven werken.
   - Hangt de to-do al bij een item, dan stelt Homebase voor er een **subitem** van te maken.
   - Andersom kan ook: *Zichtbaar maken* bij een stap maakt er een subitem van, zodat het team hem ziet.
3. **Afsplitsen ("+ Stap voor mij").** Vanuit een item maak je met één regel een to-do die eraan hangt.
   - Voorbeeld: je bent eigenaar van *Fotoshoot Linea*. Je typt in het paneel "Locatie bellen ma" en dat wordt een
     to-do voor maandag, opgehangen aan de fotoshoot.

Twee seintjes houden het in balans. Homebase doet dit niet automatisch; jij beslist:
- Zijn al je stappen bij een item afgevinkt? Dan vraagt het paneel: *"Alles afgevinkt. Item op Klaar zetten?"*
- Is een item klaar terwijl jij er nog open stappen bij hebt? Dan zie je in Mijn werk: *"Kerstcampagne is klaar. Je
  hebt nog 2 stappen open: afvinken of loskoppelen?"*

### 3.4 Vuistregels (Homebase toont ze één keer als hulp, daarna bij twijfel)
| Vraag | Ja → |
|---|---|
| Wacht iemand anders hierop, of moet iemand de status zien? | **Item** |
| Doen meerdere mensen eraan mee? | **Item** |
| Duurt het langer dan een dag, of heeft het meerdere stappen? | **Item**, met to-do's eraan |
| Is het één handeling, alleen voor jou? | **To-do** (eventueel opgehangen aan een item) |
| Twijfel? | **To-do**. Promoveren kan altijd nog met één klik |

### 3.5 Hoe het eruitziet: Mijn werk in de stijl van TickTick, met Monday erin
Het huidige scherm Notities & taken wordt **twee schermen in dezelfde TickTick-stijl** (drie kolommen, dezelfde
sneltoetsen):
- **Mijn werk**: je to-do's en je items samen;
- **Notities**: je notitielijsten en mappen.

```
┌ Mijn werk ────────────────┬─────────────────────────────────────────────────┬ Detail ──────────────────────────┐
│ ☀ Vandaag            5    │ Vandaag                         [+ T  snel in]  │ Kerstcampagne 2026     ↗  ☆  ✕  │
│ 📅 Volgende 7 dagen  12   │ ▾ Te laat                                       │ Campagnes › Deze week            │
│ 📥 Postvak In         3   │  ○ Q1 campagnes volgens AO en 3H   ! 4 dec      │ ● Mee bezig  👤 Ricardo  6 dec   │
│ ⏳ Wacht op anderen   4   │ ▾ Vandaag                                       │ ─ Mijn stappen (1/3) ─────────── │
│ ───────────────────────── │  ○ USP teksten naar Luca           !!           │ ✓ Briefing naar Liv              │
│ TO-DO'S                   │  ○ Dirk inlichten na kerst                      │ ○ Dirk inlichten na kerst  vand. │
│   Persoonlijk         2   │      ↳ Kerstcampagne 2026                       │ ○ Pop-ups Activate checken  wo   │
│   Werk                6   │  ■ Kerstcampagne 2026  Campagnes ● Mee bezig 💬2│ [+ Stap voor mij…]               │
│ BORDEN (ik ben eigenaar)  │  ■ Briefing kerstcarousel  Contentpl. ● Bezig   │ ─ Updates (2) ────────────────── │
│   Campagnes           2   │ ▸ Morgen (3)  ▸ Deze week (6)  ▸ Later (4)      │ 💬 Liv: hook aangepast  👍       │
│   Contentplanning     3   │                                                 │ [Schrijf een update…]            │
└───────────────────────────┴─────────────────────────────────────────────────┴──────────────────────────────────┘
  ○ = to-do (rond vinkje)     ■ = item (vierkant, met bord en status)
```
- **Snel invoeren** (`T`, ook via een globale sneltoets in de desktop-app). De standaard is een to-do in Postvak In.
  - `#Campagnes` maakt er een item op dat bord van.
  - `^Kerstcampagne` hangt de to-do aan dat item.
  - `!!`, `morgen 10:00` en `elke week` werken zoals nu.
- **Afvinken** werkt voor beide hetzelfde. Bij een item zet dat de status op de eerste "klaar"-status van het bord, en
  automatiseringen draaien gewoon mee.
- **Wacht op anderen** toont items die jij hebt gemaakt of volgt, maar waarvan een ander eigenaar is. Dat is de plek
  voor "Robert op de hoogte stellen" zodra dat een item is.
- **Detail rechts**: bij een to-do zijn dat de TickTick-velden plus "Hoort bij". Bij een item is het het itempaneel
  (4.2).

### 3.6 Wat er verandert ten opzichte van versie 1 van dit plan
- Er komt **geen** persoonlijk bord "Mijn taken". To-do's blijven in de takenlijsten (rijen in je database
  "Notities", met de bestaande velden Deadline, Klaar, Prioriteit, Herinnering en Herhalen).
- De oude databases To Do en Kalender en taken gaan op in die takenlijsten. Daar wees versie 1.28 al naartoe.
- Actiepunten uit notities worden **standaard een to-do**. Met `@collega` of `#bord` wordt het een item.

### 3.7 Afwegingen
- **Risico: twee plekken.** Tegenmaatregelen:
  - één lijst in Mijn werk;
  - één kern met dezelfde betekenis;
  - promoveren met één klik;
  - de vuistregels.
- **Risico: privé stappen die het team mist.** "Zichtbaar maken" zet een stap om in een subitem. Je ziet bovendien bij
  een item dát een collega stappen heeft ("Liv: 2 stappen"), maar niet welke. Dat laatste is een vraag (vraag 2).
- **Waarom niet alles een item?** Dan is snel invoeren altijd zwaar (welk bord, welke groep) en worden borden
  rommelig. Met deze opzet blijven borden over werk gaan en lijsten over jouw dag.

---

## 4. Overige onderdelen (UX/UI)

### 4.1 De rangorde
```
Werkplek
├── Mijn werk            ← to-do's én items, je dagelijkse startplek                (TickTick-vorm, Monday-inhoud)
├── Inbox                ← updates, @, toewijzingen, automatiseringen; antwoorden    (Monday)
├── Notities             ← vastleggen in lijsten en mappen                           (TickTick)
├── Focus · Uren         ← werken áán een to-do of item
├── Privé (ruimte)                                                                   (Notion)
└── Teamruimte, bijv. Social Media Hub                                               (Notion)
    ├── Hub (pagina) ── toont live: "Open items van deze hub" (gefilterd bord-blok)
    ├── Contentplanning (bord)                                                        (Monday)
    │   └── Groep → Item → Subitem
    │        └── Updates · Notities (de itempagina) · Bestanden · Activiteit · Tijd · Mijn stappen
    └── Notulen teamoverleg (pagina's) ── actiepunten worden to-do's of items
```

### 4.2 Itempaneel (overal hetzelfde)
Monday-kaart rechts in beeld, te openen vanuit het bord, Mijn werk, de Inbox, een pagina of een notitie.
- Tabbladen:
  - **Updates**;
  - **Notities** (de itempagina: Notion ín het Monday-item);
  - **Subitems**;
  - **Mijn stappen** (3.3);
  - **Bestanden**;
  - **Activiteit** (4.6).
- De URL wordt `?item=<id>`, zodat je het paneel kunt delen en de terugknop werkt.
- **Gebouwd (versie 1.36.0):** het paneel opent met `?item=<id>` op elke pagina, vanaf het bord (klik op de titel) en
  vanaf Mijn werk. Het toont waar het item staat (bord en groep), het hoofditem, alle velden, de subitems (met
  toevoegen) en de updates. *Openen als pagina* opent het document van het item. Nog niet gedaan: de tabbladen
  Notities, Mijn stappen, Bestanden en Activiteit.
- **Gebouwd (versie 1.39.0):** tabbladen **Updates**, **Document** (de tekst van het item, met de gewone editor;
  het tabblad heet Document en niet Notities, zie R16) en **Subitems** (alleen bij een item op een bord). Daaronder
  **Notities**: pagina's en notities waarin het item staat (4.4). Een knop maakt het paneel groot (tot 1000 px);
  tabblad en breedte onthoudt de browser. Nog niet: Mijn stappen (3.3), Bestanden en Activiteit (4.6).

### 4.3 Borden ín pagina's
- **Een bord-blok toont de hoofdtabel van het bord.**
- **Elk blok krijgt zijn eigen gekoppelde weergave**, met een eigen filter, groepering en zichtbare kolommen.
  Voorbeeld: de hubpagina toont "Open items deze week".
- **Bord maken en invoegen:** `/bord` maakt een echt bord, en `/bord koppelen` voegt een bestaand bord in.
- **Bord-weergaven:** kanban, kalender, tijdlijn, grafiek en workload, opgeslagen in het bordschema.

### 4.4 Notities → to-do's en items
- **Actiepunt maken.** Kies op een checkbox-regel in een notitie of notulen *Maak taak* (`Ctrl+Enter`). Zonder
  verdere aanwijzing wordt het een to-do. Met `@persoon` of `#bord` wordt het een item. De regel wordt een live chip.
- **Alles in één keer.** *Actiepunten uit deze notitie* zet alle open checkboxen tegelijk om (R41).
- **Gekoppelde notities.** Een notitie kan bij een item horen. Het item toont hem onder Notities.
- **Itemchips en to-do-chips met `@`.** In de editor vindt `@` ook to-do's en items, met hun status.
- **Gebouwd (versie 1.39.0):**
  - Op een regel met een vinkje maakt `Ctrl+Enter` (of `/taak`) er een taak van. Zonder bord een to-do voor jezelf;
    met een bord (`#` opent een lijst met borden waar je in mag schrijven, `@bord` werkt ook) een item op dat bord,
    met de genoemde collega's als eigenaar. Op zo'n regel toont `@` alle collega's (zij krijgen geen melding van de
    notitie zelf, wel "toegewezen" van het bord). "morgen", "vrijdag", "12-12" en "!hoog" werken als bij snel invoeren.
    Een collega zonder bord kan niet: dan zegt Homebase dat er een bord bij moet.
  - De regel wordt een **live chip** (verwijzing van soort `task`): vinkje, titel, status en deadline, zoals het nu
    is. Afvinken kan in de chip; klik op de titel opent het itempaneel. Alle chips halen hun stand samen op
    (`taskChips`), opnieuw bij focus en elke minuut.
  - `/Actiepunten uit deze tekst` zet alle open vinkjes in één keer om. Ook via de API en de MCP:
    `convert_action_items` (pagina) en `create_action_item` (één regel). Code: `src/lib/action-items.ts`.
  - `@` vindt ook taken en items; die komen erin als chip.
  - Gekoppelde notities: het itempaneel toont onder **Notities** de pagina's en notities waarin het item staat.

### 4.5 Inbox en notificaties
- **Inbox** met de tabbladen *Alles*, *Ik ben genoemd*, *Toegewezen* en *Bewaard*. Je antwoordt direct, markeert
  gelezen of bewaart.
- **Een bord volgen** kan in drie standen: *Alles*, *Alleen @ en toewijzingen* of *Niets*.
- **Voorkeuren per soort melding en per kanaal**: Homebase, desktop, e-mail en eventueel Teams (zie 4.12).
  Standaard krijg je een mail bij:
  - een @-vermelding;
  - een antwoord op jouw update;
  - een nieuwe update op een item waar jij eigenaar van bent;
  - een toewijzing.

  Alles is per soort uit te zetten, of te verplaatsen naar de samenvatting per mail.
- **Deadlineherinneringen als persoonlijke instelling.** Je stelt in: *"Herinner mij 3 dagen voor de deadline en op de
  dag zelf"*, en via welke kanalen. Je hoeft er dus niet per bord een automatisering voor te maken.
  - Het werkt voor alles wat jij als eigenaar hebt: to-do's, items en subitems. Het leest de deadlinekolom uit de
    werkindex (5.4).
  - Hiermee vervalt de vaste regel "vandaag en morgen" in `digest.ts`.
  - Wie het voor een heel bord anders wil, maakt nog steeds een automatisering "datum komt eraan".
- **Leden van een bord** (2.2) volgen het bord standaard op *Alleen @ en toewijzingen*.
- **Updates krijgen meer mogelijkheden**:
  - opmaak en bijlagen;
  - 👍;
  - zien wie de update gelezen heeft;
  - een update vastzetten;
  - @team.
- **Op desktop opent een melding het itempaneel.**
- **Gebouwd (versie 1.39.0): de inbox.** Een eigen scherm **Inbox** (`/inbox`, in de zijbalk onder Mijn werk, en via
  *Alle meldingen in de inbox* onderaan het belletje) met de tabbladen *Alles*, *Ik ben genoemd*, *Toegewezen* en
  *Bewaard*, elk met het aantal ongelezen, plus *Alleen ongelezen* en *Alles gelezen*. Per melding: openen, gelezen of
  weer ongelezen maken, bewaren (ster), en bij een update meteen antwoorden zonder de pagina te openen. Een melding
  over een item opent nu het bord met het item in het itempaneel (ook vanuit het belletje en de pushmelding).
  Kolom `notifications.saved_at`. API en MCP: `list_notifications` (met tab, unreadOnly en before) en
  `update_notification` (gelezen en bewaard). Nog niet: een bord volgen in drie standen en voorkeuren per soort en
  kanaal.
- **Gebouwd (versie 1.39.0): betere updates.** Onder elke update een **duim omhoog** (met in de tooltip wie) en
  **Gezien door** (wie de updates van die pagina of dat item opende na het schrijven, zonder de schrijver). Wie mag
  bewerken, kan een gesprek **bovenaan vastzetten** ("Vastgezet door …"). **@team**: typ @ en de naam van een gedeelde
  ruimte waar je zelf in zit; alle leden die de pagina kunnen openen, krijgen een melding ("… noemde @Social in een
  update"), zonder dubbele meldingen. Tabellen `comment_likes` en `update_reads`, kolommen `comments.team_mentions`,
  `pinned_at` en `pinned_by`. API en MCP: `add_comment` met `mentionTeams`, `like_comment`, `pin_comment`, en
  `list_comments` geeft likedBy, seenBy, teams en pinnedAt.
- **Gebouwd (versie 1.39.0): opmaak en bijlagen in updates.**
  - **Opmaak**: knoppen onder het tekstvak voor vet, cursief, opsomming en link, plus ⌘B en ⌘I. Het is een klein,
    veilig stukje Markdown (`**vet**`, `*cursief*`, `~~doorgehaald~~`, `` `code` ``, `[tekst](https://…)`, regels met
    `- ` of `1. ` worden een lijst). Er komt geen HTML in de pagina: `src/lib/comment-format.ts` maakt er een boom
    van die het scherm als tekst tekent, en alleen http(s)-links worden klikbaar. Meldingen, mails en de
    Excel-export krijgen platte tekst.
  - **Bijlagen**: een bestand uploaden (paperclip, of een screenshot plakken) of een link naar Box of SharePoint
    toevoegen, tot 10 per update. Afbeeldingen staan als kleine voorvertoning in de update, de rest als chip. Een
    update mag alleen een bijlage hebben ("📎 naam" in de melding). Uploaden kan met *Kan reageren*: het bestand hoort
    bij de pagina en is te zien voor wie de pagina mag lezen. Een bestand van een andere pagina kan geen bijlage zijn.
    Kolom `comments.attachments`.
  - API en MCP: `add_comment` en `edit_comment` met `attachments` (https-links, of `bestand-id/naam` van een bestand
    dat al bij de pagina hoort; uploaden kan alleen in de app), en `list_comments` geeft ze terug.
- **Gebouwd (versie 1.39.0): volgen en voorkeuren.**
  - **Een bord volgen in drie standen**, boven het bord naast de eigenaar: *Meldingen: alles* (elke update en
    wijziging op elk item), *alleen @ en toewijzingen* (de standaard, ook voor leden) en *niets* (geen meldingen over
    dit bord, behalve als iemand je persoonlijk met @ noemt; een @team telt dan niet). Kolom `page_follows.level`.
  - **Per soort en per kanaal**: in *Instellingen* een tabel met per soort *Push en desktop* en *E-mail*. In de inbox
    komt altijd alles. Push geldt voor telefoon en browser én de systeemmeldingen van de desktop-app (de app krijgt
    per melding `silent`; oudere apps tonen alles zoals voorheen). Herinneringen staan erbij voor push; hun mail staat
    bij Herinneringen. Kolom `users.notification_push`, standaard alles aan.
  - API: `follow_board`, en `notificationPush` in `get_settings` en `update_settings`.
  - Nog niet: "naar de samenvatting per mail verplaatsen" per soort, en de deadlineherinnering met eigen dagen en
    kanalen (de deadlinemails van R53 en de herinneringen dekken het grootste deel).

### 4.6 Activiteitenlog
Een tabel `item_activity` legt elke kolomwijziging vast: wie, wat, van, naar en wanneer.
- Hij wordt gevuld op de plek waar `updateRow` nu al automatiseringen en volgers aanroept.
- Hij voedt het tabblad Activiteit, het log per bord, ongedaan maken en dashboards over tijd.
- Verborgen kolommen blijven verborgen, ook in het log en voor externen.
- **Gebouwd (versie 1.39.0):** tabel `item_activity`, gevuld in `createRow`, `updateRow`, `deleteRow` en
  `restoreRow` (dus ook voor wijzigingen via de API, de MCP, notities en automatiseringen; die laatste met de naam van
  de automatisering erbij). Eén regel per veld met van en naar; dezelfde persoon die binnen twee minuten hetzelfde
  veld nog eens aanpast, krijgt geen nieuwe regel, en wie het terugzet naar de oude waarde, laat de regel verdwijnen.
  In het itempaneel het tabblad **Activiteit**, en boven het bord de knop **Activiteit** met het log van het hele
  bord. Per gewijzigd veld een knop **Terugzetten** (met dezelfde rechten als zelf aanpassen). Afgeschermde kolommen
  en groepen blijven verborgen. API en MCP: `get_activity` en `revert_activity`. Nog niet: dashboards over tijd en
  opruimen van heel oude regels.

### 4.7 Automatiseringen
**Nieuwe triggers:**
- er komt een update bij;
- er komt een formulier binnen;
- alle subitems zijn klaar;
- het item waar dit op wacht is klaar;
- een externe wijzigt iets.

**Nieuwe acties:**
- het hoofditem op klaar zetten;
- een notitie of to-do koppelen;
- een bericht naar Teams (4.12);
- een Outlook-afspraak maken;
- een webhook aanroepen.

Daarnaast komt er een **galerij met recepten** voor de hele werkplek.

**Gebouwd (versie 1.40.0): de nieuwe acties.** Teams stond er al (4.12); erbij kwamen:
- **Zet het item op klaar**: de status naar de eerste optie in de groep Klaar (of het vinkje Klaar). Bij een
  automatisering op subitems ook *bij het hoofditem*, dus "als een subitem klaar is, zet het hoofditem op klaar".
- **Maak een to-do**: in de Notities van de ontvangers (personen uit een kolom, de maker, wie het startte of vaste
  collega's), alleen voor wie het item mag zien. Met de datum uit een datumkolom, vandaag + een aantal dagen, of
  zonder datum. In de to-do staat een link naar het item, dus het item toont hem onder Notities (alleen voor de
  eigenaar van de to-do). Kan ook zonder item (elke week een to-do).
- **Stuur een uitnodiging voor Outlook**: een mail met een echte uitnodiging (iCalendar, *Accepteren* in Outlook) op
  de datum van een kolom. Met tijd en eindtijd, met tijd en een duur, of de hele dag (bij een periode meer dagen).
  Per automatisering en item is het dezelfde afspraak: draait hij opnieuw met een andere datum, dan schuift de
  afspraak mee. Gaat via de mailbox van Homebase (Graph met Mail.Send, als MIME-bericht; of SMTP), dus er is geen
  extra recht in Azure nodig. De organisator is de mailbox van Homebase.
- **Roep een webhook aan**: een POST met JSON (bord, item met zijn kolommen als tekst, wie het startte, een bericht)
  naar een https-adres op internet, voor Power Automate, Zapier of Make. Met een geheime sleutel staat de
  HMAC-handtekening in de kop `X-Homebase-Signature`. Kolommen die de eigenaar van de automatisering niet ziet, gaan
  niet mee. Tegen misbruik van de server: alleen https op poort 443, geen interne adressen (ook niet via DNS: het
  opgezochte adres wordt gecontroleerd én gebruikt), geen omleidingen, 10 seconden. Adres en sleutel zijn alleen te
  zien voor wie de automatisering mag wijzigen.
- Via de API en MCP: `complete`, `todo`, `meeting` en `webhook` in `save_board_automation`.
- *Een notitie koppelen* is vervallen: een notitie die naar een item verwijst, staat al bij dat item onder Notities.

**Gebouwd (versie 1.41.0): de nieuwe triggers.**
- **Als er een update bij komt**: een nieuwe update van iemand op het item. Een antwoord in een gesprek telt niet,
  en een update die een automatisering zelf schrijft ook niet (anders start hij zichzelf).
- **Als er een formulier binnenkomt**: alleen items die via een formulier van het bord binnenkomen. *Als een item
  gemaakt wordt* gaat daarbij ook af, zoals voorheen.
- **Als alle subitems klaar zijn**: zodra het laatste open subitem op klaar gaat, één keer, en draait op het
  hoofditem. Samen met *Zet het item op klaar* is dat de Monday-regel "als alle subitems klaar zijn, zet het item op
  klaar". Alleen bij een automatisering op items, op een bord met subitems.
- **Als alles waar een item op wacht klaar is**: met de kolom *Wacht op* (afhankelijkheden in de tijdlijn). Gaat af
  op het wachtende item als het laatste waar het op wacht klaar is. Met *Stuur een melding* of *Zet een kolom op een
  waarde* weet de volgende dan dat hij kan beginnen.
- Beide "klaar"-triggers kijken naar dezelfde regel als de rest van Homebase: de status staat in de groep Klaar (of
  het vinkje Klaar staat aan).
- *Een externe wijzigt iets* is vervallen, net als fase 5 (zie 4.11).
- Via de API en MCP: `updateAdded`, `formSubmitted`, `subitemsDone` en `dependencyDone` in `save_board_automation`.

**Gebouwd (versie 1.42.0): de receptengalerij.** 21 recepten in zes groepen (opvolgen; herinneren en deadlines;
samenwerken; subitems en afhankelijkheden; opruimen en afronden; Outlook, Teams en andere apps), in
`src/lib/automation-recipes.ts`.
- Een recept past zich aan het bord aan (de status-, personen- en datumkolom en de groepen van dat bord) en staat er
  alleen bij als het bord het nodige heeft: subitems, de kolom *Wacht op* of een formulier.
- **Met één klik aan** (*Aanzetten*), of eerst aanpassen in de bouwer. Recepten met een link (Teams, webhook) gaan
  altijd via de bouwer. Een recept dat al aanstaat (ook als je hetzelfde zelf bouwde) staat er als *Staat aan*.
- **Op het bord**: Automatiseringen › Recepten, per groep.
- **Voor de hele werkplek**: de pagina *Recepten voor automatiseringen* (`/automatiseringen`, via Ctrl+K en via de
  link onder de recepten op een bord). Kies een bord en zet recepten aan; wat niet past, staat eronder met de reden.
- Via de API en MCP: `list_automation_recipes` (zonder bord de hele galerij, met bord wat past en wat aanstaat) en
  `add_automation_recipe`.

### 4.8 Dashboards zijn pagina's (Notion × Monday)
In Monday is een dashboard een apart soort ding. In Homebase wordt een dashboard **een gewone pagina met live
blokken**. Je bouwt *Planning & opvolging* dus zelf, zoals je een Notion-pagina bouwt. Je kunt er tekst, uitleg en
links naast zetten, en de pagina staat gewoon in de boom van je teamruimte.

Nieuwe blokken:

**1. Kalender over borden.** Hiermee bouw je de twee widgets uit 2.1 na, met dezelfde instellingen als in Monday
(2.2):
- **borden**: de borden van de pagina, of een keuze per blok;
- **groepen per bord**: alle, *de bovenste groep* (die meeschuift) of een eigen keuze; archiefgroepen standaard uit;
- **datumkolommen per bord en apart voor subitems**: een of meer, of een periode van begin tot eind;
- **kleur**: in één keer of per bord, op persoon, status, groep of bord; subitems *zoals het hoofditem*;
- **label per bord**: bijvoorbeeld de eigenaar of het hoofditem;
- **extra**: uren tonen, legenda, weekenden verbergen, itemnamen verbergen, alleen de laagste subitems, standaardduur;
- **filter**, en de keuze tussen maand en week.

Wat beter kan dan in Monday:
- Monday vraagt bij elke widget opnieuw welke kolom je bedoelt. Homebase stelt standaard de kolom voor die bij het bord
  als deadline is ingesteld (`board.dueProperty`).
- Een periode werkt in Monday alleen bij borden met twee datumkolommen. In Homebase is een datum al een periode (begin
  en eind), en de kolom *Looptijd* dus ook.

Daarbij:
- je klikt op een item en het itempaneel opent;
- je sleept een item om de datum te verzetten;
- met "+" maak je een item op die dag.

**Gebouwd (versie 1.39.0):** het blok *Kalender over borden* (`/kalender`).
- Per bord kies je de datumkolom van de items en apart die van de subitems (standaard de deadline van het bord;
  ook een samentelling zoals *Volgende deadline*, of een periode zoals *Looptijd*), en welke groepen meedoen: alle
  zonder archief, *de bovenste groep* (schuift mee) of een eigen keuze. Subitems horen bij de groep van hun hoofditem.
- Kleur per bord, persoon (of combinatie van personen), status of groep, met legenda; subitems krijgen de kleur van
  hun hoofditem. Achter de naam: niets, de eigenaar of het hoofditem. Maand of week, weekenden aan of uit, "+3 meer"
  op een volle dag.
- Klik opent het itempaneel, slepen verzet de datum (alleen met bewerkrecht op dat bord), "+" maakt een item op die
  dag (in de eerste groep die meedoet). Elk bord wordt opgehaald met jouw rechten.
- Via de API en MCP: een blok van type `calendar` in `write_page_content`.
- Extra's (ook gebouwd): *Tijden tonen* (met eindtijd op dezelfde dag, "10:00–11:30"), *Itemnamen verbergen* (alleen
  kleur en label, de naam als tip) en *Alleen de laagste subitems* (een item met subitems toont alleen die subitems).

**2. Grafiek over borden.** Het bestaande grafiekblok met meerdere borden als bron, en ook *over tijd* (uit het
activiteitenlog).

**Gebouwd (versie 1.43.0):** het grafiekblok telt over **meer borden** (tot 10). De kolommen van het eerste bord zijn
leidend; de andere borden doen mee met een kolom met dezelfde id of dezelfde naam (keuze en status tellen als
hetzelfde), zodat "Status" of "Eigenaar" over losse borden heen klopt. Een bord zonder die kolom telt niet mee en het
blok zegt welk. Nieuw bij *Per*: **Bord** en **Statusgroep** (te doen, bezig, klaar), die op elk bord bestaan. Staven
kunnen **per bord in stukjes**. Een gemiddelde over borden rekent met alle getallen samen. De grafiek telt items; een
kolom van de subitems telt subitems (voorheen telden subitems als "Leeg" mee).
- **Verloop per week** (nieuwe soort): open items aan het eind van elke week, nieuwe items per week, of items die die
  week klaar kwamen, over de laatste 8, 12 of 26 weken. Uit het activiteitenlog: alleen statuswijzigingen die van
  "niet klaar" naar "klaar" gaan (of terug) tellen; wat vóór het log gebeurde, telt als de stand van nu. Met jouw
  rechten: een verborgen statuskolom of items die je niet mag zien, tellen niet mee.
- De kopregel van de pagina kent de extra borden, en de gedeelde filters gelden ook hier.
- API en MCP: blok `chart` met de nieuwe props `boards`, `split`, `measure` en `weeks`; uitrekenen zonder blok met
  `get_board_chart`.

**3. Werkblokken.** Mijn werk voor een persoon of team, workload per persoon, statusbatterij per bord, deadlines deze
week en recente updates.

**Gebouwd (versie 1.43.0):** één bloktype *werkblok* met vijf soorten, elk in het /-menu, over de borden die je kiest
(tot 10) en met jouw rechten:
- **Werk van een persoon**: het open werk van *Ik (wie kijkt)* (iedereen ziet zijn eigen werk), een collega of een
  paar collega's samen (een team), per periode zoals Mijn werk (te laat, vandaag, morgen, deze week, volgende week,
  later, zonder datum). Subitems gaan voor hun hoofditem, net als in Mijn werk.
- **Workload per persoon**: open, te laat en de komende 7 dagen, als staaf (te laat in rood). Leeg = iedereen met werk
  op die borden.
- **Statusbatterij**: per bord hoeveel items te doen, bezig en klaar zijn, met het percentage klaar.
- **Deadlines deze week**: open items en subitems met een deadline van maandag tot en met zondag (de deadlinekolom van
  het bord), met wat te laat is erboven (uit te zetten).
- **Recente updates**: de nieuwste updates en antwoorden op items van die borden (5, 10 of 20).
- Klik op een item en het itempaneel opent. De gedeelde filters van de pagina gelden ook hier (niet voor updates).
- Nog niet: een team kiezen als geheel (nu kies je de personen).
- API en MCP: blok `work` (props kind, title, boards, people, overdue, limit); uitrekenen zonder blok met
  `get_board_work`.

**4. Kopregel van de pagina.** Bovenaan staan de **gekoppelde borden** van de pagina. Een nieuw bord kan meteen naar
alle blokken. Daaronder staan de gedeelde filters voor alle blokken: personen, een tekstfilter en een periode. Dat is
net als bij Monday.

**Gebouwd (versie 1.39.0):** zodra een pagina een live blok heeft (bord of database, grafiek of kalender), staat er
bovenaan een kopregel.
- **Borden op deze pagina**: de borden van alle blokken, als links. Wie de pagina mag bewerken, kan met *Bord
  toevoegen* een bord in één keer in alle kalenders van de pagina zetten (hoogstens 10 per kalender).
- **Gedeelde filters**: personen (uit de borden op de pagina), een tekstfilter (naam en tekstkolommen) en een periode
  (deze week, volgende week, deze maand, komende 30 dagen of een eigen periode). Ze gelden voor alle blokken tegelijk;
  een item blijft staan als een van zijn subitems voldoet, en de subitems van een item dat voldoet blijven erbij. De
  kalender springt naar het begin van de periode. Een blok laat zien dat het gefilterd is.
- Filteren is per persoon en per pagina (bewaard in de browser) en verandert niets voor anderen. Daarom is er geen
  API-tool voor; borden aan blokken koppelen kan via de API en MCP met `write_page_content`.

**Overzicht** wordt je persoonlijke versie hiervan: Mijn werk vandaag (af te vinken), je deadlines, recente updates en
focustijd.

**Gebouwd (versie 1.43.0):** Overzicht is je persoonlijke dashboard.
- Bovenaan een strook: te laat, vandaag, nog deze week en je focustijd van vandaag.
- **Vandaag**: wat te laat is en vandaag moet (to-do's en items, subitems gaan voor), af te vinken zoals in Mijn werk:
  bij een item eerst de vraag als afvinken anderen raakt of er subitems open staan, met *Ongedaan maken*.
- **Je deadlines**: de komende 7 dagen.
- **Updates op jouw werk**: de nieuwste updates van anderen op items waar jij bij staat of die je volgt (niet je eigen).
  API en MCP: `my_recent_updates`.
- **Focustijd**: deze week, per dag.
- Daaronder zoals voorheen: recent bewerkt, favorieten en gedeelde ruimtes.

### 4.9 Sjablonen: je eigen omgeving bouwen
- **Hubsjablonen**: een pagina met borden, automatiseringen en een formulier, als één geheel. Voorbeelden: Campagne,
  Contentplanning, Influencers, Fotoshoot, Productlancering.
- **Bord dupliceren**, met of zonder items, inclusief rechten en automatiseringen.
- **Een galerij** bij "Nieuw bord".

**Gebouwd (versie 1.43.0):** vijf hubsjablonen: **Campagne** (Campagneplanning en Campagne-aanvragen), **Contentplanning**,
**Influencers**, **Fotoshoot** (Shootplanning en Shotlist) en **Productlancering**. Elk bord krijgt eigen groepen en
kolommen, een kanban per status, een kalender, een formulier waar dat past, en recepten uit de receptengalerij die meteen
aan staan (herinnering, vastgelopen, to-do bij toewijzen, melding bij een formulier, weekplanning). De hubpagina toont
de deadlines van deze week en de stand van zaken over alle borden, de link naar het formulier, en de borden zelf.
**Nieuw bord** op Borden is een galerij: een leeg bord of een sjabloon, en bij een sjabloon *alleen het bord* of *de
hele omgeving*. **Dupliceren** boven elk bord: met of zonder items, met of zonder automatiseringen (ze draaien op de
kopie met de rechten van wie dupliceert), en met volledige toegang ook de rechten (afgeschermde kolommen en groepen, en
met wie het bord gedeeld is). Zonder items mag ook wie het bord met afgeschermde kolommen alleen deels ziet de opzet
kopiëren. Een pagina dupliceren neemt de automatiseringen van de borden eronder nu ook mee. API en MCP:
`list_hub_templates`, `create_from_hub_template`, en `duplicate_page` met `rows`, `automations` en `permissions`.

### 4.10 Zoeken en navigatie
- **Zijbalk:** Zoeken · **Mijn werk** · **Inbox** · Notities · Overzicht · Focus · Uren.
- **Zoeken en Ctrl+K** laten zien wat elk resultaat is (pagina, bord, item, to-do, notitie) en tonen de status.
- **Ctrl+K krijgt acties:** *Nieuwe to-do*, *Nieuwe notitie*, *Nieuw item op…*.

**Gebouwd (versie 1.43.0):** Ctrl+K, de zoekpagina en de API-tool `search_pages` tonen bij elk resultaat wat het is
(pagina, bord, database, item, subitem, to-do, notitie) en bij items en to-do's de status, alleen als je die kolom mag
zien. Items en to-do's openen in het zijpaneel. Ctrl+K heeft een blok **Maken**: *Nieuwe to-do* (met "morgen", "12 dec"
en "!!" zoals in Mijn werk), *Nieuwe notitie* (opent de notitie) en *Nieuw item op…* (kies een bord, typ de naam, het
item opent). Wat je al getypt hebt, kun je direct maken (*To-do maken: …*). Backspace in een leeg veld gaat terug naar
zoeken. Via de API bestonden deze acties al (`add_task`, `add_note`, `add_row`).
- **Borden als eigen plek (besluit 4 december 2026, gebouwd in 1.39.0).** Borden staan niet meer in de paginaboom van
  de zijbalk, maar hebben een eigen ingang **Borden**, direct onder Mijn werk. Dat scherm (`/borden`) toont al je
  borden per ruimte (gedeelde ruimtes, privé, en *Gedeeld met mij*), met zoeken, sorteren op naam of laatst
  bijgewerkt, je favoriete borden bovenaan en per bord het aantal open items, te late items en items van jou
  (afgeschermde kolommen en groepen tellen niet mee). **Nieuw bord** vraagt een naam en een ruimte. Een bord dat op een
  pagina staat, blijft daar gewoon zichtbaar; op Borden staat erbij op welke pagina. Ctrl+K kent *Borden* en *Nieuw
  bord*; de rondleiding en de gids wijzen het aan. API en MCP: `list_boards`.
- **Snel wisselen tussen borden (9 december 2026, gebouwd in 1.51.0).** **Borden** in de zijbalk klapt open tot een
  lijst zoals de werkruimtes in Monday: per ruimte (gedeelde ruimtes, Privé, Gedeeld met mij) de borden, en een pagina
  waar borden op staan als map (Marketing › CRO › Project LP's). Gearchiveerde borden staan er niet in. Het open bord is
  gemarkeerd en zijn mappen gaan open; wat je dichtklapt, onthoudt de browser. Vanaf 12 borden staat er een zoekveld
  boven. In de kop van een bord staat een wisselknop (eerst de borden van dezelfde ruimte, typen zoekt) en Ctrl+K toont
  zonder zoekterm je vijf recente borden. Navigatie alleen, dus geen nieuwe API-tool: `list_boards` bestond al.

### 4.11 Externen: meekijken en meewerken, standaard niets
> **Schaal van externen (5 december 2026, van Ricardo):** er komen **nooit** influencers of grote groepen externen bij.
> Het gaat letterlijk om **één persoon**. Alles over externen in dit plan (4.11, R29–R31, R35, mijlpaal D en fase 5) is
> daarom veel te groot opgezet. Als die ene persoon erbij komt, is een gewoon account met een gedeelde pagina of een
> gedeeld bord genoeg, met de rechten die er al zijn. Geen externe weergaven, aparte inlogcode, taakscherm of
> testset. Ook de licentievraag (R28) en de AVG-vraag (R31) worden daarmee klein.

**Uitgangspunt:** een externe ziet **niets**, behalve wat je expliciet met diegene deelt. Delen gebeurt altijd via
een **externe weergave**, nooit via een ruimte of een pagina.

**Wat leg je vast in een externe weergave?**

| Instelling | Voorbeeld (bord Influencers 2026) |
|---|---|
| Bord | Influencers 2026 |
| Welke groepen | Alleen "Lopende samenwerkingen" |
| Welke items | Alleen items waar *Influencer = deze persoon* (een filter met "is de bekijker") |
| Welke kolommen zichtbaar | Briefing, Deadline, Status, Content (bestanden) |
| Welke kolommen bewerkbaar | Status, Content |
| Mag items toevoegen | Nee (of: alleen in groep "Ideeën") |
| Updates | Alleen updates die zijn gemarkeerd als *zichtbaar voor extern* |
| Verloopt op | 31 januari 2027 |

Fee, contactgegevens van anderen, interne notities en alle andere items blijven onzichtbaar.

**Wat een externe nooit ziet of kan:**
- de zijbalk met ruimtes, andere borden, Notities, Mijn werk, Overzicht, Focus en Uren;
- de ledenlijst. Een externe ziet alleen de namen van mensen op zijn eigen items en in updates die voor hem zichtbaar
  zijn;
- zoeken buiten de weergave;
- `@` noemen van mensen buiten de weergave;
- automatiseringen;
- het activiteitenlog van verborgen kolommen;
- relaties, samentellingen en terugverwijzingen naar ander werk;
- exporteren;
- de API en MCP (externen krijgen geen tokens);
- iets delen of mensen uitnodigen.

**Updates en notities op items:**
- Op een bord met externe weergaven is elke update **standaard intern**. Wie schrijft, zet *Zichtbaar voor extern*
  aan. Zo'n update krijgt een oranje rand, zodat je ziet dat hij naar buiten gaat.
- De itempagina (interne notities) is nooit zichtbaar voor externen. Wat een externe moet lezen, staat in een eigen
  kolom (bijvoorbeeld *Briefing*).

**Hoe het voor de externe eruitziet:**
- een kaal scherm "Gedeeld met jou", met zijn weergaven;
- per weergave de tabel of het kanban-bord;
- het beperkte itempaneel;
- bestanden uploaden naar de toegestane kolommen.

Meldingen en mails aan externen gaan alleen over hun eigen weergave en noemen geen andere items.

**Inloggen.** Externen hebben geen account op het EXIT-dashboard. Er zijn drie mogelijkheden (vraag 5):
- **a. Inlogcode per e-mail.** Homebase beheert dit zelf, zonder wachtwoorden. De sessie duurt kort en de toegang is
  direct in te trekken.
- **b. Entra ID B2B-gast.** IT beheert de identiteit, maar het moederbedrijf moet dit toestaan.
- **c. Een account op het EXIT-dashboard met een externe rol.**
- **Advies:** a. Het is het minst afhankelijk van derden en het past bij "standaard niets".

**Beheer:**
- Per bord ziet de eigenaar **Wie heeft toegang van buiten**: per externe de weergave, de rechten, wanneer diegene
  voor het laatst langs was, en een knop **Intrekken**.
- Beheerders zien alle externen op één plek.
- Elke inlog en elke wijziging door een externe komt in het auditlog.

**Techniek:**
- `users.kind = 'extern'`.
- Externen krijgen nooit toegang via ruimtes of `page_grants`. Toegang loopt alleen via `external_views`.
- Elke route krijgt een filter op die weergave: pagina's, rijen, zoeken, meldingen, mail, samenvatting, `myTasks`,
  relaties, terugverwijzingen, bestanden en export. De bestaande `redactSchema`/`redactRows` met kolom- en
  groepregels zijn de basis. Een externe weergave wordt een strengere variant daarvan, met daarbovenop een filter
  per item.
- **Een eigen testset met elke route als "externe" is verplicht vóór livegang.** Laat daarna een tweede persoon
  (Sven) de rechten aanvallen. De repository is openbaar, dus fouten zijn makkelijk te vinden.

### 4.12 Teams
Met "meldingen in Teams" bedoel ik Microsoft Teams, dat jullie al de hele dag open hebben. Het kan op twee manieren:
1. **Persoonlijke meldingen.** Word je genoemd of toegewezen, of komt er een update bij iets wat je volgt? Dan stuurt
   Homebase je een chatbericht in Teams, met een knop naar het item. Dat komt naast of in plaats van de mail en de
   desktop-app. Het voordeel: wie Homebase niet open heeft (straks de collega's), mist niets.
2. **Berichten in een kanaal via een automatisering.** Bijvoorbeeld: *"Als de status Klaar wordt, zet dan een bericht
   in het kanaal Marketing: 'Kerstcarousel staat klaar om te plannen'."*

Monday heeft deze koppeling ook. Collega's die op dit moment Monday-meldingen in Teams krijgen, missen die dus bij de
overstap. Technisch loopt het via Microsoft Graph (de mail gaat daar al via) of via een Teams-workflow per kanaal. Of
het mag, hangt af van het beleid van het moederbedrijf voor de Teams-omgeving.

**Besluit (5 december 2026): alleen kanaalberichten.** Persoonlijke chatmeldingen via Graph komen er niet, want die
vragen extra rechten in Azure.

**Gebouwd (versie 1.39.0):** de actie *Stuur een bericht naar een Teams-kanaal* in automatiseringen.
- In Teams maak je bij het kanaal een workflow *Post to a channel when a webhook request is received* (⋯ → Workflows).
  De link daarvan plak je in de actie, met een naam voor het kanaal en het bericht (met `{item}`, `{bord}`, `{wie}`,
  `{kolom:Naam}` enzovoort).
- Het bericht is een kaart met de naam van het item en het bord, de tekst en een knop *Openen in Homebase*.
- Werkt ook bij terugkerende automatiseringen voor het hele bord en na *item verwijderd*.
- Veiligheid: de server post alleen naar https-links van Microsoft (`*.logic.azure.com`, `*.powerplatform.com`,
  `*.webhook.office.com`) en volgt geen omleidingen. De link is geheim: wie de automatisering niet mag wijzigen, ziet
  alleen de host. Geeft Teams een fout, dan staat die in het logboek van de automatisering.
- Via de API en MCP: actie `teams {url, channel?, message}` in `save_board_automation`.
