# Homebase: integratieplan pagina's, notities en borden (concept)

Status: **concept van 2 december 2026, ter beoordeling.** Eerst onderzoek (hoofdstuk 1 en 2), dan een voorstel
(hoofdstuk 3 tot en met 6) en open vragen (hoofdstuk 7). Er is nog niets gebouwd.

De vraag: hoe krijgen de borden (Monday) een sleutelrol, zodat drie delen in de juiste rangorde samenwerken?

| Deel | Rol in Homebase | Voorbeeld uit het werk |
|---|---|---|
| **Pagina's** (Notion) | Je eigen omgeving bouwen: ruimtes, hubs, wiki, notulen, overzichten | Social Media Hub, Logboek, Merk & strategie |
| **Notities** (TickTick) | Vastleggen: snel, persoonlijk, ongeordend mag | "Kerst 2026", "Deno - wk actie", ideeën uit een overleg |
| **Borden** (Monday) | Werk bijhouden: wat, wie, wanneer, status, samen | Campagne Kerst 2026 met taken per persoon en een deadline |

---

## 1. Wat er nu is

### 1.1 Eén model onder alles (dat is de grote kracht)
- Alles staat in één tabel `pages`: pagina's, databases en rijen (`src/db/schema.ts`, `kind` = page/database/row).
- **Elke rij is ook een volledige pagina**, met een eigen tekst, reacties, terugverwijzingen en versies. Een
  bord-item heeft dus al een "Notion-pagina" als inhoud. Een notitie is ook gewoon een rij in je database "Notities".
- **Een bord is een database met één extra sleutel**, `board: { groupProperty }` (`src/lib/db-model.ts:263`). De
  groepen zijn de opties van één keuzeveld. `/p/[id]` toont `BoardView` als die sleutel er is, anders `DatabaseView`
  (`src/app/(werkplek)/p/[id]/page.tsx:174`).

Daardoor hoeft integratie niet over drie losse systemen te gaan. Het gaat vooral om **schermen, routes en
afspraken** bovenop één model.

### 1.2 De borden (Monday) vandaag
Wat er al is (README blok 5 en 6):
- groepen;
- 22 kolomtypes, waarvan 12 in het bordmenu;
- subitems (één niveau, dezelfde kolommen);
- "Wacht op"-afhankelijkheden;
- samentellingen onder een groep (statusbatterij, sommen, datumbereik);
- rechten per kolom en per groep, op de server afgedwongen;
- updates per item (draadjes, @, oplossen);
- automatiseringen: 9 triggers en 14 acties, met recepten, logboek en lusbeveiliging;
- formulier;
- tijdlijn;
- tijdregistratie;
- itemsjablonen;
- grafiekblokken (per database);
- API en MCP.

Bord-weergaven: alleen **Hoofdtabel, Tijdlijn en Formulier** (`BoardView.tsx:83-99`). Welke je kiest, onthoudt alleen
je eigen browser. Een gewone database heeft er acht (tabel, kanban, kalender, tijdlijn, lijst, galerij, formulier,
ticktick).

### 1.3 Waar kom je Monday nu tegen? (de reis van een gebruiker)
| Plek | Wat je ziet | Probleem |
|---|---|---|
| Zijbalk | Een bord is een pagina met een Kanban-icoon tussen andere pagina's | Werk heeft geen eigen plek; borden zijn "een soort pagina" |
| Bord maken | Alleen de knop **Bord** op een lege pagina, of de API | `/bord` in de editor maakt **geen** bord maar een gewone database (alias in `PageEditor.tsx:313`) |
| Bord in een pagina | Database-blok | Een bord in een pagina krijgt de Notion-weergaven, **niet** de Monday-hoofdtabel (`DatabaseBlock.tsx`) |
| Item openen | Je gaat naar `/p/{item}` | Je verlaat het bord; er is geen zijpaneel zoals de itemkaart in Monday |
| Notities & taken | Lijst "Toegewezen aan mij" (als `showAssigned` aan staat) | Alleen-lezen-achtige kopie: geen prioriteit, herinnering of herhaling, nooit "voltooid" |
| Overzicht | Widget "Vandaag" mengt notitietaken, To Do en bord-items | Geen "Mijn werk" over borden heen, niet afvinken vanaf het overzicht |
| Bel | Toegewezen, updates, automatiseringen, @ | Er is geen Inbox om op updates te antwoorden; meldingen kun je niet per soort instellen |
| Focus / Uren | Je kunt een bordtaak kiezen; uren per item | Focustijd en uren zijn twee losse administraties |

### 1.4 Hoe het echt gebruikt wordt (jouw eigen werkplek, 2 december)
- **152 notities in 16 lijsten, 4 persoonlijke taken, 1 bord zonder items.** De borden worden dus nog niet gebruikt.
- In de notities staan veel verborgen actiepunten, vaak voor collega's: "Dirk inlichten over periode na kerst",
  "Robert op de hoogte stellen", "Gijs aanpassen", "bord aanmaken taken aan hangen" (notitie *mid-topfunnel in
  monday*). Dat werk heeft nu geen eigenaar, geen datum en geen status.
- Die collega's werken waarschijnlijk in het echte monday.com. Dat raakt besluit B3 (zie 7.1).
- De monday.com-koppeling (MCP) was niet te bekijken: de beheerder van jullie monday-account moet "Public Hosted
  MCP" aanzetten.

### 1.5 Dingen die nu al niet kloppen (los van het plan op te lossen)
1. `/bord` en `/kalender` maken een gewone database, geen bord (aliases op alle database-sjablonen,
   `PageEditor.tsx:313`).
2. Een bord in een pagina toont `DatabaseView` in plaats van `BoardView`.
3. "Is dit een taak?" wordt op twee plekken anders bepaald.
   - Op het scherm Notities (`notes-model.ts:145`): een item in een notitielijst blijft een notitie, ook met een
     deadline.
   - In `myTasks` (`databases.ts:727-736`): een deadline maakt het een taak.
   - Gevolg: notities met een deadline staan wél in Overzicht "Vandaag", in herinneringen en in de samenvatting
     per mail, maar níet in Vandaag op het scherm Notities.
4. Bij een bord-item kiest Notities de **eerste** datumkolom als deadline (`notes-model.ts:90`). Met twee
   datumkolommen kan verzetten in de verkeerde kolom belanden.
5. Een tekstkolom met de naam "Herhalen" op een bord laat afvinken vanuit Notities stilletjes kopieën maken
   (`notes.ts:428`).
6. Bij toegewezen items denkt het scherm dat je altijd mag bewerken (`TickTickView.tsx:302`). Zonder rechten krijg
   je pas een foutmelding na de actie.
7. `myTasks` zoekt toegewezen items met `props::text LIKE '%id%'` en kijkt naar maximaal 3000 rijen
   (`databases.ts:743-750`). Prima voor nu, maar het past niet bij borden als hoofdrol.
8. De kop van `notes-model.ts:8` zegt nog "Teamtaken (borden) komen hier (nog) niet".
9. Focussessies (`focus_sessions`) en uren (`time_entries`) zijn niet gekoppeld.

---

## 2. Wat Monday doet dat ertoe doet (en wat Homebase mist)

Getoetst aan de onderdelen die je noemde.

| Onderdeel | monday.com | Homebase nu | Gat |
|---|---|---|---|
| **Mijn werk** | Eén scherm met al je items over alle borden: te laat, vandaag, deze week, volgende week, later, zonder datum | Gedeeltelijk: de lijst "Toegewezen aan mij" en Overzicht "Vandaag" | **Groot** |
| **Itemkaart** | Zijpaneel met updates, bestanden en activiteit; je blijft op het bord | Je gaat naar een losse pagina | **Groot** |
| **Updates** | Opmaak, bijlagen, 👍, "gezien door", vastzetten, antwoorden per mail, @team | Platte tekst (5000 tekens), draadjes, @persoon, oplossen | Middel |
| **Inbox** | Alle updates van items die je volgt; je antwoordt er direct | Bel met een lijst meldingen | **Groot** |
| **Notificaties** | Per soort en per kanaal instelbaar; een bord volgen | Bel, desktop, samenvatting per mail; je kunt een heel bord niet volgen; geen voorkeuren per soort | Middel |
| **Activiteitenlog** | Elke kolomwijziging per item en bord | Niet opgeslagen (alleen versies van de tekst) | Middel |
| **Weergaven** | Tabel, kanban, kalender, Gantt, workload, grafiek, kaart, formulier; opgeslagen per bord | Bord: tabel, tijdlijn en formulier, onthouden per browser | **Groot** |
| **Dashboards** | Widgets over meerdere borden (batterij, workload, grafieken, getallen) | Grafiekblok per database op een pagina | Middel |
| **Automatiseringen** | Recepten, integraties (Teams, Outlook, mail, webhooks) | Sterk binnen één bord; niets buiten Homebase behalve e-mail | Middel |
| **Externen** | Gasten op bepaalde borden, deelbare alleen-lezen-links, openbare formulieren | Niets: alleen accounts via de inlog van het EXIT-dashboard; R06 staat op "Niet nu" | **Groot** (als het nodig is) |
| **Bord koppelen** | Connect boards en mirror-kolommen | Relatie en samentelling bestaan; geen gebruiksvriendelijke "spiegel" | Klein |
| **Sjablonen** | Een galerij met bord-sjablonen | Eén bordsjabloon | Middel |
| **Mobiel** | Volwaardige app, push | Niet nu (R87) | Bewust |

---

## 3. Voorstel: de rangorde

### 3.1 Het kernidee in één zin
**Pagina's bepalen *waar* iets hoort, borden bepalen *wat er moet gebeuren, door wie en wanneer*, en notities
bepalen *wat je denkt en vastlegt*.** Werk stroomt van notitie naar bord-item. Het bord-item leeft binnen een
pagina in een ruimte, en jij voert het uit vanuit Mijn werk.

```
Vastleggen  ──►  Organiseren  ──►  Uitvoeren  ──►  Samenwerken  ──►  Terugkijken
 Notities         Bord-item in        Mijn werk,       Updates, Inbox,    Dashboard,
 (TickTick)       een pagina/ruimte   Focus, Uren      automatiseringen   Logboek
                  (Notion + Monday)   (Monday)         (Monday)           (Notion)
```

### 3.2 De hiërarchie
```
Werkplek
├── Mijn werk            ← al je items van alle borden + je persoonlijke taken      (Monday, persoonlijk)
├── Inbox                ← updates, @, toewijzingen, automatiseringen; antwoorden    (Monday)
├── Notities             ← vastleggen in lijsten en mappen                           (TickTick)
├── Focus · Uren         ← werken áán een item
│
├── Privé (ruimte)                                                                   (Notion)
│   ├── Mijn werkplek (pagina)
│   └── Mijn taken (bord) ← je persoonlijke taken; vervangt To Do en de takenlijsten
└── Social Media Hub (teamruimte)                                                    (Notion)
    ├── Hub (pagina) ── toont live: "Open taken van deze hub" (gefilterd bord-blok)
    ├── Contentplanning (bord)                                                        (Monday)
    │   └── Groep → Item → Subitem
    │        └── per item: Updates · Notities (de itempagina) · Bestanden · Activiteit · Tijd
    └── Notulen teamoverleg (pagina's) ── actiepunten worden items op een bord
```

Afspraken die daaruit volgen:
1. **Een taak is altijd een bord-item.** Ook je persoonlijke taken. Die staan op je eigen bord "Mijn taken" in
   Privé. Daarmee bestaat er één takenmodel, met één betekenis voor "klaar" (de statusgroep) en één deadline (een
   gekozen datumkolom).
2. **Een notitie is geen taak.** Een notitie kan actiepunten *bevatten* die je met één klik tot item maakt. Het
   actiepunt in de notitie wordt dan een live chip naar dat item.
3. **Een bord woont altijd in een ruimte, onder een pagina.** De pagina is de context (doel, briefing, links). Het
   bord is het werk. Zo blijft de Notion-boom de kaart van je omgeving.
4. **Mijn werk is de enige plek waar je dagelijks begint.** Overzicht wordt een dashboard (zie 4.8). Vandaag en
   Volgende 7 dagen verhuizen van Notities naar Mijn werk.

### 3.3 Wat dit betekent voor Notities & taken
Het scherm wordt **Notities**: lijsten, mappen, vastzetten, snel invoeren en een rustige schrijfruimte. De TickTick-
functies voor taken (prioriteit, herinnering, herhalen, slimme lijsten Vandaag en 7 dagen) verhuizen naar
**items**, zodat ze ook op elk bord werken:
- prioriteit wordt een gewone kolom;
- herhalen wordt een eigenschap van een item (zie 4.1);
- een herinnering wordt **persoonlijk per item** (jij krijgt een seintje, je collega niet).

Dit is de grootste keuze in het plan. Zie vraag 7.2.

---

## 4. Onderdelen (UX/UI)

### 4.1 Mijn werk (nieuw, vervangt de takenkant van Notities en de widget "Vandaag")
```
┌ Mijn werk ─────────────────────────────────────────────────────── [+ Taak  T] [Filter ▾] [Weergave: Lijst | Kalender | Bord] ┐
│ ▾ Te laat (2)                                                                                                                │
│   ○ Q1 Marketing campagnes volgens AO en 3H   Mijn taken          ● Te doen   4 dec  🔴                                     │
│ ▾ Vandaag (3)                                                                                                                │
│   ○ USP teksten vertalen en naar Luca sturen  Mijn taken          ● Bezig     vandaag  ▶ focus                               │
│   ○ Briefing kerstcarousel                    Contentplanning ·   ● Mee bezig vandaag  💬 2                                  │
│                                               Social Media Hub                                                              │
│ ▸ Deze week (5)   ▸ Volgende week (1)   ▸ Later (4)   ▸ Zonder datum (7)                                                     │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```
- De bronnen zijn je bord "Mijn taken" en elk item op elk bord waar jij in een personenkolom staat. Een opgeslagen
  filter kan ook "waar ik volger ben" meenemen.
- Status, datum en afvinken pas je direct in de rij aan. De wijziging gaat naar het bord en volgt de rechten en
  automatiseringen daar.
- Klik je op een rij, dan opent het itempaneel (4.2). Een rij slepen naar een andere dag verzet de datum.
- **Snel invoeren** (`T`, ook via een globale sneltoets in de desktop-app) gebruikt de bestaande `parseQuickAdd`.
  Nieuw is het doel: zonder doel komt de taak op "Mijn taken", met `#Contentplanning` op dat bord, met `@Liv` wordt
  Liv eigenaar.
- Herhalen: dezelfde regels als nu bij notities (`Herhalen`), maar als eigenschap van een item. Dan werkt het op elk
  bord en dubbelt het niet met de automatisering "elke week".

### 4.2 Itempaneel (nieuw, overal hetzelfde)
Monday-kaart rechts in beeld, vanuit het bord, Mijn werk, de Inbox, een pagina of een notitie:
```
┌ Briefing kerstcarousel ──────────────────────────── [↗ Als pagina] [☆ Volgen] [✕] ┐
│ Contentplanning › Deze week                                                        │
│ Status ● Mee bezig   Eigenaar 👤 Liv   Datum 4–6 dec   Prioriteit Hoog   ⏱ 1u20   │
├ Updates (2) │ Notities │ Subitems (3) │ Bestanden │ Activiteit ────────────────────┤
│ 💬 Ricardo: @Liv kun je de hook nog scherper maken?                    👍 1  ↩     │
│ ⚙ Automatisering "Klaar → naar groep Gepland" heeft dit item verplaatst            │
│ [ Schrijf een update… @ om iemand te noemen, sleep een bestand ]                   │
└────────────────────────────────────────────────────────────────────────────────────┘
```
- **Notities** is de bestaande itempagina (BlockNote/Yjs). Hier zie je hoe het Notion-deel ín het Monday-item
  leeft.
- **Activiteit** is nieuw: een log van kolomwijzigingen (zie 4.6).
- De URL wordt `?item=<id>`, zodat je het paneel kunt delen en de terugknop werkt.

### 4.3 Borden ín pagina's (Notion × Monday)
- Een bord-blok in een pagina toont de **hoofdtabel van het bord** (BoardView), niet de Notion-weergaven.
- **Gekoppelde weergave per blok**, met een eigen filter, groepering en zichtbare kolommen, opgeslagen in het blok
  en niet in de database. Voorbeeld: de hubpagina toont "Open items van deze week", de notulenpagina toont "Items
  uit dit overleg".
- `/bord` maakt een echt bord. Nieuw: `/bord koppelen` voegt een bestaand bord in met een eigen filter.
- **Weergaven op borden**: kanban, kalender, tijdlijn, grafiek en workload, opgeslagen in het bordschema (gedeeld)
  zoals bij databases. Persoonlijke filters blijven per persoon.

### 4.4 Notities ↔ items (TickTick × Monday)
- **Actiepunt maken**: in een notitie of op een notulenpagina zet je bij een checkbox-regel `@persoon` en een datum.
  Daarna kies je *Maak item* (knop of `Ctrl+Enter`) en een bord. De regel wordt een live itemchip met status en
  eigenaar. Vink je de chip af, dan wordt het item afgerond. Dit is R41 uit het bouwplan.
- **In één keer**: *Actiepunten uit deze notitie* zet alle open checkboxen in één venster om. Je kunt vooraf per
  regel bord en eigenaar kiezen.
- **Gekoppelde notities**: een notitie kan bij een item horen (relatie). Het item toont ze onder *Notities*; de
  notitie toont het item bovenaan.
- **Itemchips overal**: `@` in de editor vindt ook items, met icoon, status en eigenaar. Nu zie je die alleen als
  "pagina".

### 4.5 Inbox en notificaties
- **Inbox** (eigen scherm; de bel blijft de snelle ingang) met tabbladen *Alles*, *Ik ben genoemd*, *Toegewezen* en
  *Bewaard*. Je antwoordt direct in de Inbox, markeert gelezen of bewaart een melding.
- **Volgen per bord** met drie standen: *Alles*, *Alleen @ en toewijzingen*, *Niets*. Nu kun je een heel bord niet
  volgen.
- **Voorkeuren per soort en kanaal**: Homebase, desktop en e-mail (direct of in de samenvatting). Een @-vermelding en
  een toewijzing kunnen bijvoorbeeld direct een mail sturen.
- **Updates**:
  - opmaak (vet, lijst, link);
  - bijlagen via de bestaande bestandsopslag;
  - één reactie (👍);
  - "gezien door";
  - een update vastzetten;
  - @team (alle leden van een ruimte).
- Desktop: meldingen openen in het itempaneel. Daarvoor is een uitbreiding van `homebaseDesktop` nodig (zie hoofdstuk
  6).

### 4.6 Activiteitenlog
Een nieuwe tabel `item_activity`: wie, wat, van, naar en wanneer per kolomwijziging. Die wordt gevuld waar
`updateRow` nu al automatiseringen en volgers aanroept. Het log is de basis voor het tabblad Activiteit, een
bord-activiteitenlog, ongedaan maken en dashboards over tijd (doorlooptijd, burndown). Verborgen kolommen blijven
verborgen, ook in het log.

### 4.7 Automatiseringen (verder dan één bord)
Nieuwe triggers:
- er komt een update bij;
- een formulier wordt ingestuurd;
- alle subitems zijn klaar;
- het item waar dit item op wacht, is klaar;
- een actiepunt in een notitie wordt een item.

Nieuwe acties:
- het hoofditem op klaar zetten;
- een notitie maken of koppelen;
- een bericht in een **Teams**-kanaal zetten (via Microsoft Graph; de mail loopt al via Graph);
- een **Outlook**-agenda-item maken;
- een uitgaande webhook.

Verder een **receptengalerij** op werkplekniveau, met recepten die je in één klik op een bord zet.

### 4.8 Overzicht wordt een dashboard
Widgets over borden heen:
- Mijn werk vandaag (afvinkbaar);
- workload per persoon;
- statusbatterij per bord;
- deadlines deze week;
- recente updates;
- focustijd vandaag.

Het grafiekblok krijgt *meerdere borden* als bron en *over tijd* (uit het activiteitenlog).

### 4.9 Sjablonen: je eigen omgeving bouwen
- Een **hubsjabloon** is een pagina met borden, automatiseringen en een formulier in één pakket. Denk aan
  *Campagne*, *Contentplanning*, *Influencers*, *Fotoshoot* en *Productlancering*.
- **Bord dupliceren** kan met of zonder items, inclusief rechten en automatiseringen. Dat is nog niet gecontroleerd
  in `duplicate.ts`.
- Een **galerij** bij "Nieuw bord" vervangt de ene bordsjabloon.

### 4.10 Zoeken en navigatie
- De zijbalk bovenin wordt: Zoeken · **Mijn werk** · **Inbox** · Notities · Overzicht · Focus · Uren.
- Zoeken en Ctrl+K tonen het soort resultaat (pagina, bord, item, notitie) met status, en vinden ook updates en
  kolomwaarden.
- Ctrl+K krijgt acties: *Nieuwe taak*, *Nieuwe notitie* en *Nieuw item op…*.

### 4.11 Samenwerken met externen (afhankelijk van vraag 7.4)
Drie niveaus, van licht naar zwaar:
1. **Openbaar formulier**, zonder inloggen, met een bevestiging per mail. Geschikt voor influencers, scholen en
   aanvragen. Je ziet de inzendingen als items.
2. **Alleen-lezen-link** naar een bord of een gekoppelde weergave, met een vervaldatum, zonder updates of
   persoonsgegevens van collega's.
3. **Gastaccount** op één bord of één ruimte, met updates en het eigen werk aanpassen. Het voorstel is dit te doen via
   **Entra ID B2B-gasten**, zodat IT de identiteit beheert en Homebase geen eigen wachtwoorden krijgt. Een gast ziet
   alleen wat expliciet gedeeld is. Een @-vermelding ziet de gast niet in de ledenlijst van ruimtes waar die geen
   toegang toe heeft.

---

## 5. Techniek: wat er onder moet

1. **Werkindex** (tabel `work_items`, bijgewerkt bij elke rijwijziging). Per item: bord, ruimte, eigenaars
   (persoon-ids), deadline, statusgroep, klaar en prioriteit. Hij voedt Mijn werk, de Inbox, herinneringen, de
   samenvatting per mail, dashboards en workload. Hij vervangt de `LIKE`-zoekactie van 3000 rijen. De rechten per
   kolom en groep blijven bij het lezen gelden.
2. **Bordinstellingen in het schema**: `board.dueProperty` (welke datum de deadline is), `board.ownerProperty` (wie
   eigenaar is), weergaven en, per bord, standaardvolgers. Geen giswerk meer op "de eerste datumkolom".
3. **Eén definitie van klaar en taak**: een functie in `db-model.ts` die het scherm Notities, `myTasks` en de
   werkindex allemaal gebruiken. Daarmee verdwijnt punt 1.5.3.
4. **Persoonlijke laag per item**: een tabel `item_user` (herinnering, bewaard, volgniveau, gelezen tot) in plaats van
   kolommen op het item.
5. **Migratie**: de takenlijsten uit Notities, To Do en Kalender en taken gaan naar het bord "Mijn taken". Deadline,
   prioriteit, herhalen en herinnering gaan mee. De oude databases blijven alleen-lezen als archief.
6. **API/MCP** (afspraak in AGENTS.md): elke nieuwe functie krijgt een tool. Denk aan `my_work`, `get_inbox`,
   `reply_update`, `convert_action_items`, `follow_board`, `set_notification_prefs` en `get_item_activity`.
   `my_tasks` blijft bestaan als alias.

---

## 6. Fasering

Per fase een `minor`-versie. De desktop-app gaat mee volgens AGENTS.md. Grootte: S = dagen, M = 1–2 weken,
L = 3+ weken (één ontwikkelaar met Claude Code, ruwe schatting).

| Fase | Inhoud | Desktop-schil | Grootte |
|---|---|---|---|
| **0. Opruimen** | De punten uit 1.5, één definitie van taak en klaar, `board.dueProperty`, werkindex | n.v.t. | M |
| **1. Werk centraal** | Itempaneel, Mijn werk, bord "Mijn taken" met migratie, snel invoeren met doelbord, zijbalk | Globale sneltoets voor snel invoeren | L |
| **2. Borden in pagina's** | BoardView als blok, gekoppelde weergave per blok, `/bord` (en koppelen), weergaven op borden opslaan (kanban, kalender) | n.v.t. | M |
| **3. Notities ↔ items** | Actiepunt maken, in één keer omzetten, itemchips, gekoppelde notities | n.v.t. | M |
| **4. Samenwerken** | Inbox, bord volgen, voorkeuren per kanaal, updates met opmaak, bijlagen, 👍 en gezien, activiteitenlog | Melding opent het itempaneel; badge telt de Inbox | L |
| **5. Automatiseren en overzien** | Nieuwe triggers en acties, Teams/Outlook, receptengalerij, dashboard-widgets, workload, hubsjablonen | n.v.t. | L |
| **6. Externen** | Afhankelijk van 7.4: formulier, link of gast | Eventueel een inlogdomein in `IN_APP_HOSTS` | M–L |

Fase 0 kan meteen. Fase 1 en 3 leveren samen de meeste "harmonie" op. Fase 4 en 6 hangen af van je antwoorden.

---

## 7. Vragen aan jou

### 7.1 Homebase en het echte monday.com (de belangrijkste vraag)
Besluit B3 (26-11) zegt: **Monday blijft voor projecten waar collega's buiten de stagiairs op wachten.** In jouw
notities gaat veel werk juist naar die collega's (Dirk, Robert, Gijs, Luca). Wat wil je?
- **a.** Homebase vervangt monday.com voor de stagiairs; collega's kijken mee als lid of gast. B3 vervalt.
- **b.** Beide blijven. Homebase koppelt met monday.com, zodat een item op een gekoppeld bord in beide bestaat
  (twee kanten op, via de monday-API). Dat is technisch zwaar en het monday-account moet de API openzetten.
- **c.** Beide blijven, alleen een link. Mijn werk toont hooguit monday-items die aan jou zijn toegewezen,
  alleen-lezen.
- **Mijn advies:** begin met **c**, bouw fase 0–3, en beslis over **a** na een testperiode.

### 7.2 Persoonlijke taken worden bord-items
Akkoord dat To Do en de takenlijsten in Notities overgaan naar een bord "Mijn taken", en dat het scherm alleen
**Notities** heet? Of wil je de lichte TickTick-taken (zonder kolommen) houden naast items?

### 7.3 Wie werkt er op de borden?
Alleen stagiairs, of ook het marketingteam? Iedereen met een account van het EXIT-dashboard kan nu inloggen. Dat
bepaalt rechten, @team en hoe zwaar de Inbox moet worden.

### 7.4 Externen
Wie zijn "externen" voor jou? Influencers, bureaus, fotografen, school of stagebegeleider, Simba Dickie? En wat moeten
ze kunnen: alleen iets aanleveren (formulier), meekijken (link) of meewerken (gast)? Mag het via Entra B2B-gasten,
en wie bij IT moet daar akkoord op geven?

### 7.5 Notificaties buiten Homebase
Moeten meldingen ook in **Teams** komen (chat of kanaal), of zijn mail en de desktop-app genoeg? Wil je bij een
@-vermelding direct een mail, of alleen de samenvatting?

### 7.6 Actiepunten uit notities
Alleen met de hand (checkbox, @ en datum), of mag Homebase een taalmodel (Claude) laten voorstellen welke zinnen
actiepunten zijn? Dat kost per gebruik, en de tekst gaat dan naar een externe dienst. Daarvoor moet ook een
privacy-afspraak komen.

### 7.7 Focus en uren
Mag een focussessie op een item automatisch als uren op dat item tellen? Of blijft focus privé en zijn uren voor
het team?

### 7.8 Telefoon
R87 staat op "Niet nu". Monday leunt op pushmeldingen via de telefoon. Blijft het "Niet nu", of wil je voor de Inbox
en Mijn werk een lichte mobiele weergave (een PWA met pushmeldingen)?

### 7.9 Overzicht
Wordt Overzicht het dashboard (4.8) en Mijn werk de startplek? Of wil je dat `/` naar Mijn werk gaat in plaats van naar
je werkplekpagina?

### 7.10 Volgorde en tijd
Klopt de volgorde van de fases voor jou? Hoeveel tijd is er (nog steeds ongeveer 3 dagen per week)? Wil je fase 0
nu al als losse opruimronde?

---

## 8. Bronnen in de code
- Borden: `src/lib/board-model.ts`, `src/lib/boards.ts`, `src/components/board/BoardView.tsx`, `RulesDialog.tsx`,
  `AutomationsDialog.tsx`
- Automatiseringen: `src/lib/automation-model.ts`, `src/lib/automations.ts`, `src/background-jobs.ts`
- Notities en taken: `src/lib/notes.ts`, `src/lib/notes-model.ts`, `src/lib/databases.ts` (`myTasks`, r. 671–830),
  `src/components/database/TickTickView.tsx`
- Pagina's en blokken: `src/components/editor/PageEditor.tsx`, `src/components/editor/schema.tsx`,
  `DatabaseBlock.tsx`
- Meldingen: `src/lib/notifications.ts`, `src/lib/follows.ts`, `src/lib/digest.ts`, `src/lib/note-reminders.ts`,
  `desktop/src/meldingen.ts`
- Rechten: `src/lib/permissions.ts`, `src/lib/access.ts`
- Eerdere besluiten: `docs/bouwplan.md` (B3), `docs/beoordeling-eisen.html` (R06, R41, R87)
