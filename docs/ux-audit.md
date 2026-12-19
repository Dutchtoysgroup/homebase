# UX-audit: waar Homebase staat ten opzichte van de noordster

Stand: 19 december 2026, Homebase 1.67.1 (eerste ronde per onderdeel, daarna een controleronde die elke bevinding
opnieuw heeft nagelopen).

## 1. Doel en aanpak

**Doel.** Vaststellen hoe ver Homebase is van de noordster: *"Homebase denkt een stap vooruit. Je hoeft nooit te
zoeken, nooit iets te onthouden en nooit te twijfelen wat je nu moet doen."* We meten tegen de zes principes (P1 tot
en met P6) en de zeven meetbare ambities (M1 tot en met M7), en zoeken bij elk probleem de oorzaak onder het symptoom.
Deze audit is de basis voor het Fundament: de gedeelde bouwstenen die meerdere schermen tegelijk beter maken.

| Principe | Kort |
|---|---|
| P1 | Vastleggen kost nul moeite (op de juiste plek, met de juiste datum) |
| P2 | De app kent je context (waar je bent bepaalt de standaardkeuzes) |
| P3 | Rust boven volledigheid (eerst wat nu telt) |
| P4 | Alles voelt direct en is terug te draaien (geen wachten, geen "weet je het zeker?") |
| P5 | Sneller voor wie dat wil (alles met de muis, sneltoetsen voor wie vliegt) |
| P6 | Pixel-strak (niets verspringt, alles lijnt uit, elke staat ontworpen) |

**Aanpak.**

- **Demodata.** De app draaide lokaal (`next dev`, poort 3000) met de demodata uit `scripts/demo`. Het vulscript is
  niet opnieuw gedraaid. Wat we zelf toevoegden, begint met "AUDIT" of "AUDIT2"; testwijzigingen in de Inbox zijn
  teruggezet.
- **Testaccounts.** Hoofdpersona Sanne (teams Marketing, B2C Webshops Paid en Stagiairs, beheerder, 54 open taken,
  17 meldingen) en Nieuwe Collega (eerste login, alleen in B2C Webshops Paid). Voor specifieke stromen ook Lotte,
  Sven en een testgebruiker zonder team via "Bekijk als".
- **Schermen.** Desktop op 1440 x 900 en mobiel op 390 x 844.
- **Werkwijze.** Playwright-scripts per onderdeel: klikken, typen, alleen het toetsenbord, tijden meten en
  screenshots maken. Daarnaast is de code gelezen om bij elk symptoom de oorzaak te vinden.
- **Layout shift.** Gemeten met de `layout-shift`-gegevens van de browser (CLS per scherm), plus eigen metingen van
  posities (x en y van datums en koppen) voor verschuivingen die de CLS-meting niet ziet, zoals verspringen bij hover,
  na scrollen of na het laden van een opgeslagen voorkeur.
- **Controleronde.** Een tweede reviewer heeft elke bevinding nagelopen: bevestigd, deels (dan staat hier de
  correctie) of weerlegd (dan is hij weggelaten). Gemiste bevindingen uit die ronde zijn toegevoegd en scores zijn
  bijgesteld waar de controle overtuigend was.
- **Geen aangeleverde screenshots.** De map `docs/ux-input/` met screenshots van gebruikers bestond niet. De bekende
  symptomen (verspringende deadline, nieuwe taak in "Zonder datum", borden en teams in de zijbalk, marketinglijsten en
  zoekgeraakte gedeelde notities) zijn daarom zelf gereproduceerd.

**Kanttekeningen.** Tijden zijn gemeten op de ontwikkelserver, die trager is dan productie. Getallen in
milliseconden zeggen daarom vooral iets over het patroon (wacht het scherm op de server of niet), niet over de exacte
snelheid op Azure. De bewijsscreenshots staan in [`ux-audit/`](ux-audit/); de meetscripts en overige opnames bleven in
de werkmap van de audit en zitten niet in de repository.

## 2. Samenvatting

Homebase is snel en rustig bij het laden: bijna elk scherm heeft een layout shift van 0, afvinken en een status
wijzigen voelen direct, en de nieuwe terugblik na afwezigheid is precies het soort "een stap vooruit denken" dat de
noordster vraagt. De bouwstenen voor de noordster zijn er bijna allemaal: datumherkenning, een offline-wachtrij,
ongedaan maken in toasts, een sterk bordraster, `defaultsFromView` voor standaardwaarden uit de context.

Het gat zit in de samenhang. Elk scherm vult dezelfde afspraak opnieuw zelf in, en vaak anders. Er zijn vijf manieren
om iets vast te leggen die elk andere regels volgen; geen ervan laat vooraf zien wat hij herkent en de meeste
negeren waar je bent. Daardoor verdwijnt een nieuwe taak zonder bevestiging in "Zonder datum". Er is geen gedeeld
rijraster, dus de deadline in Mijn werk staat per rij ergens anders. Ongedaan maken werkt per scherm anders: op het
bord draait Ctrl+Z na een statuswijziging zelfs een oudere stap terug. Sneltoetsen zijn eilanden (Notities en het
bordraster sterk, Mijn werk en Inbox vrijwel leeg) en Ctrl+K zoekt en maakt, maar voert geen acties uit. De zijbalk
toont elk team twee keer en kent het team niet als container. Een nieuwe collega krijgt het pakket van een
marketingstagiair, en wie zonder team inlogt krijgt het advies om zelf een team te maken.

Kortom: Homebase is technisch klaar voor de noordster, maar mist het Fundament dat de goede bouwstenen overal
hetzelfde laat werken. Van de zeven ambities is er geen enkele volledig gehaald; M2 en M4 zijn niet gehaald, de rest
deels.

### Scoretabel (0 = afwezig, 5 = voldoet aan de noordster)

| Onderdeel | P1 | P2 | P3 | P4 | P5 | P6 |
|---|---|---|---|---|---|---|
| Mijn werk (dagcockpit) | 2 | 2 | 2 | 3 | 1 | 2 |
| Inbox (naar nul) | 1 | 2 | 1 | 2 | 1 | 3 |
| Borden | 2 | 2 | 3 | 2 | 2 | 3 |
| Pagina's met blokken | 2 | 2 | 2 | 2 | 2 | 2 |
| Notities & taken | 2 | 2 | 2 | 3 | 4 | 3 |
| Navigatie, zijbalk en Ctrl+K | 3 | 2 | 2 | 3 | 2 | 2 |
| Mobiel (390 px) | 2 | 2 | 2 | 3 | 2 | 2 |
| Nieuwe collega en standaardinhoud | 3 | 2 | 2 | 3 | 3 | 3 |
| Fundament (dwars door de app) | 2 | – | 3 | 2 | 2 | 2 |
| **Gemiddeld (afgerond op halven)** | **2** | **2** | **2** | **2,5** | **2** | **2,5** |

Bijgesteld na de controle: P2 van 1 naar 2 bij Mijn werk, Borden, Navigatie en Nieuwe collega (de context wordt op
een paar plekken wel gebruikt); P4 van 4 naar 3 bij Notities (Snel vastleggen vraagt "weet je het zeker?" en een
getypte titel kan verloren gaan); P5 van 1 naar 2 bij Mobiel (snelkeuzes via het rijmenu); P6 van 3 naar 2 bij
Navigatie (valse lege staat in Ctrl+K). Bij het Fundament is P2 niet apart gescoord: dat zit in de onderdelen.

## 3. De meetbare ambitie M1 tot en met M7

| Ambitie | Stand | Bewijs |
|---|---|---|
| **M1** Taak met datum en plek = één regel typen + Enter, overal | **deels** | Werkt in Mijn werk, in de takenlijsten van Notities en in Ctrl+K (met pijl omlaag): `src/app/actions.ts:198-215` gebruikt `parseQuickAdd`. Werkt niet in Snel vastleggen (`src/lib/capture.ts:35` geeft altijd `day = null`, Enter is daar een nieuwe regel en de standaard is "Notitie", `src/app/vastleggen/Capture.tsx:12, 58`), niet op een bord (`src/components/board/AddItemInput.tsx:27-32` stuurt de ruwe tekst als titel) en niet in Notities > Alles of Postvak In (`useNotesController.tsx:204, 709-714`). Zonder datumwoord komt een taak in het ingeklapte "Zonder datum", zonder bevestiging ([screenshot](ux-audit/nieuwe-taak-zonder-datum.png)). De tip in Ctrl+K belooft "12 dec" en "!!", die niet werken (`src/lib/teksten.ts:544`). |
| **M2** Elke kernactie zonder muis; Ctrl+K voert acties uit | **niet** | Ctrl+K kent alleen navigeren en drie maakacties (`src/components/CommandPalette.tsx:37-49, 201-227`). Mijn werk en Inbox hebben geen eigen toetsen (t, n, /, j, ?, x doen niets). Status, datum en persoon op een bord kies je niet met het toetsenbord (`src/components/database/Popover.tsx:60-118`). Er is geen link "naar de inhoud": 65 tot 77 keer Tab tot de eerste taak (`src/app/(werkplek)/layout.tsx:47-54`). Wel goed: Notities en het bordraster. |
| **M3** Binnen 10 s na openen van Mijn werk zien wat je vandaag moet doen | **deels** | Vandaag staat na 0,45 tot 0,6 s in de pagina en de strook toont meteen "7 te laat · 5 vandaag". Welke taken het zijn, staat onder de vouw: Vandaag begint op 1080 px (desktop, venster 900) en 1448 px (mobiel, venster 844) ([desktop](ux-audit/mijn-werk-desktop.png), [mobiel](ux-audit/mijn-werk-mobiel.png)). De strook zegt "7 te laat", het vak "Te laat 8" (`src/lib/my-work-model.ts:145, 155-167`). |
| **M4** Inbox met alleen toetsenbord in een paar minuten naar nul | **niet** | 87 toetsaanslagen voor 7 meldingen, en na elke actie staat de focus op `body` ([screenshot](ux-audit/inbox-focus-kwijt.png)). Geen keydown-afhandeling in `src/components/Inbox.tsx:101-180`, geen "klaar" en geen echt "later". |
| **M5** Nul layout shift en nul spinners bij gewone acties | **deels** | CLS bij laden 0 op bijna alle schermen (borden, Mijn werk, Notities). Wel: pagina's met tekst 0,064 tot 0,068 op desktop bij elk bezoek en 0,217 op mobiel bij koud laden ([tijdens laden](ux-audit/pagina-laden.png), [geladen](ux-audit/pagina-geladen.png)); uitgestelde rijen in Mijn werk verspringen bij een snelle sprong; de zijbalk verspringt na herladen als je iets dichtklapte; Ctrl+K toont "Niets gevonden." voordat hij gezocht heeft. Na Enter in Mijn werk staat het invoerveld op alleen-lezen tot de server antwoordt, en wat je dan doortypt gaat verloren (`src/app/(werkplek)/mijn-werk/MyWork.tsx:65, 289-315`). Spinners bij een nieuwe pagina en bij maken in Ctrl+K. |
| **M6** Nieuwe collega doet binnen een minuut iets nuttigs, zonder lijsten van een ander team | **deels** | Goed: alleen de borden van het eigen team, en een eerste to-do met "morgen" staat na 1,6 s onder Morgen. Maar: marketinglijsten in Notities ([screenshot](ux-audit/nieuwe-collega-notitielijsten.png)), drie welkomstplekken, een rondleiding die alleen aanwijst, "Nog geen pagina's" onder het eigen team ([screenshot](ux-audit/zijbalk-nieuwe-collega.png)), en de eerste to-do verdwijnt in een dicht "Zonder datum 1" ([screenshot](ux-audit/nieuwe-collega-eerste-todo.png)). Zonder team: lege Borden en het advies "Team maken", wat tot dubbele teams leidt (`src/lib/spaces.ts:29-37`). |
| **M7** Gedeelde notities in max twee stappen terugvinden, zonder zoeken | **deels** | De zijbalksectie "Gedeeld met mij" bevat notities en pagina's en opent ze met één klik (`src/components/Sidebar.tsx:122-132`), maar staat onder alle teams op y ≈ 1137 px in een venster van 900 ([screenshot](ux-audit/zijbalk-sanne.png)). "Gedeeld" in Notities is een onvolledige deelverzameling met eigen gedeelde notities ertussen ([screenshot](ux-audit/notities-gedeeld.png)). Ctrl+K noemt een gedeelde notitie "Item · Privé" (`src/lib/search.ts:112, 216-227`). Backlinks staan ingeklapt onder de pagina. |

## 4. De bekende symptomen en hun oorzaak

### 4.1 "In Mijn werk verspringt de deadline als er een statuslabel bij staat"

Gereproduceerd ([screenshot](ux-audit/deadline-verspringt.png)). De rechterrand van de deadline staat bij items op
x = 907 en bij to-do's op x = 943; statuslabels beginnen op 13 verschillende x-posities; rijen zijn 61, 62, 65 of
105 px hoog.

**Oorzaak: er is geen rijraster.** Een rij in Mijn werk is een flexbox met wrap zonder vaste kolommen
(`src/app/globals.css:2717`). De statuschip mag tot 30% breed zijn (`globals.css:2721`), de datum heeft alleen een
minimumbreedte van 56 px (`globals.css:2757`), items hebben een extra knop "to-do erbij" die to-do's niet hebben
(`MyWork.tsx:479`), en onzichtbare knoppen (opacity 0) nemen wel ruimte in (`globals.css:2762, 3603`). Een raster
bestaat alleen in een smalle container onder 570 px (`globals.css:2735`).

**Hetzelfde symptoom, nu ook in de tijd.** In 1.67.1 worden rijen buiten beeld pas later volledig opgebouwd. De
tijdelijke rij toont een kale datum (12,5 px) zonder knoppen, de klare rij een knop met `font: inherit` (15 px) plus
drie knoppen (`MyWork.tsx:76-85, 465-501`; `globals.css:2757, 3607`). Bij een snelle sprong verschuift de deadline
70 tot 107 px. Het bord gebruikt dezelfde uitsteltechniek (`src/components/board/Group.tsx:207`) zonder te
verspringen, omdat het een tabel met vaste kolommen is. **Les:** het raster bouwen, niet de snelheidswinst
terugdraaien.

### 4.2 "Toevoegen is niet herkenbaar en een nieuwe taak verdwijnt in Zonder datum (46)"

Gereproduceerd ([screenshot](ux-audit/nieuwe-taak-zonder-datum.png)): na Enter wordt het veld leeg, er komt geen
toast, alleen de tellers veranderen, en de taak staat helemaal onderaan in een dicht vak.

**Oorzaken (drie lagen):**

1. **De plek bepaalt de standaard niet.** Zonder datumwoord geeft `quickAddMyWork` `day = null` door
   (`src/app/actions.ts:202-207`), dat wordt "none" (`src/lib/my-work-model.ts:76`) en dat vak staat standaard dicht
   (`my-work-model.ts:150`). Op Mijn werk (jouw dag) zou "vandaag" of "op Mijn dag" de logische standaard zijn.
2. **Geen terugkoppeling.** `addTodo` toont geen toast, klapt het doelvak niet open, scrolt niet en laat de nieuwe rij
   niet oplichten (`MyWork.tsx:289-315`). Ctrl+K doet dat wel (`CommandPalette.tsx:163`), dus de schermen verschillen.
3. **Wat werkt, is onzichtbaar en verschilt per ingang.** De herkenning van "morgen" bestaat al, maar de placeholder
   is een schrijftip zonder datumvoorbeeld (`src/lib/teksten.ts:405`) en er zijn geen chips die laten zien wat
   herkend is (besluit R18, `docs/plan/productontwerp.md:50-56`). Snel vastleggen leest helemaal geen datum
   (`src/lib/capture.ts:35`). Daardoor groeit "Zonder datum" uit tot een vergaarbak van eigen to-do's, ingeschoten
   taken en teamitems die bewust geen datum hebben.

Hetzelfde patroon zit op het bord: een nieuw item neemt het Persoon-filter of "Mijn weergave" niet over en verdwijnt
meteen uit beeld ([screenshot](ux-audit/bord-nieuw-item-weggefilterd.png)), terwijl `defaultsFromView`
(`src/lib/db-model.ts:1022-1041`) in de Kanban-, kalender- en tijdlijnweergave van hetzelfde bord wel wordt gebruikt.

### 4.3 "In de zijbalk is niet duidelijk welk bord bij welk team hoort"

Gereproduceerd bij Sanne ([screenshot](ux-audit/zijbalk-sanne.png)) en bij de nieuwe collega
([screenshot](ux-audit/zijbalk-nieuwe-collega.png)).

**Oorzaak: het team is geen container meer.** Sinds borden een eigen lijst kregen (`BoardNav`), staan ze per team
onder "Borden", en daaronder staan dezelfde teams nog eens als paginasectie met `withoutBoards`
(`src/components/Sidebar.tsx:33-39, 63, 100-117`). Gevolgen: elk team staat twee keer in de zijbalk; een team met
borden toont "Nog geen pagina's" (`src/components/PageTree.tsx:235`); met precies één team laat `BoardNav` de
teamkop weg (`src/components/BoardNav.tsx:166-168`), zodat de nieuwe collega borden zonder team ziet; en de volgorde
verschilt (bij borden Privé na de teams, bij pagina's ervoor). Dezelfde splitsing geldt voor "Gedeeld met mij":
gedeelde borden staan onder Borden, gedeelde pagina's en notities onderaan (`src/lib/board-nav-model.ts:124-141`).
De zijbalk is voor Sanne daardoor 1545 px hoog.

### 4.4 "Nieuwe collega's krijgen marketinglijsten en gedeelde notities raken zoek"

**Marketinglijsten.** `provisionWorkspace` kent alleen het gebruikers-id (`src/lib/databases.ts:1714-1745`) en maakt
voor iedereen dezelfde Notities-database uit één vast sjabloon met de lijsten Taken, Algemeen, Instagram, TikTok,
Fotoshoots, School en Vergadering (`src/lib/db-templates.ts:112-122`). Drie daarvan (Instagram, TikTok, Fotoshoots)
zijn echt marketing; School en stagedoelen passen bij stagiairs in het algemeen. Er is één startchecklist voor
iedereen (`src/lib/onboarding.ts:14-28`) en teams kunnen geen eigen startpakket meegeven. De sjabloonteksten komen
uit de oude Notion-werkplek en noemen nog Monday, "Overzicht" en "To Do" (`src/components/editor/templates.ts:49,
80-90, 177`; `src/lib/onboarding.ts:20-22`; gids in `src/lib/teksten.ts:33`).

**Gedeelde notities raken zoek.** Er zijn twee lijsten met bijna dezelfde naam en een andere inhoud: "Gedeeld" in
Notities neemt alleen notities en to-do's van collega's mee plus wat jij zelf deelde (`src/lib/notes.ts:213-219`,
`src/lib/notes-model.ts:281-282`), "Gedeeld met mij" in de zijbalk bevat alles maar staat onder alle teams
(`Sidebar.tsx:122-132`). Ctrl+K labelt een gedeelde notitie als "Item · Privé" en opent hem op een andere plek dan
de zijbalk (`src/lib/search.ts:112, 206-227`). Op mobiel staat "Gedeeld" in Notities op x = 890 in een strook van
16 knoppen (`globals.css:2320-2330`).

## 5. Per onderdeel

Ernst: **hoog** = raakt de noordster direct of kost werk; **middel** = merkbaar en terugkerend; **laag** = klein of
zeldzaam. Bevindingen die in de controle deels klopten, staan hier in gecorrigeerde vorm.

### 5.1 Mijn werk (dagcockpit)

**Samenvatting.** Sinds 1.65 is Mijn werk sneller (Vandaag in 0,45 tot 0,6 s in plaats van 2,0 tot 2,6 s) en is de
hydration-mismatch weg. De terugblik, de zijkolom met updates en opgeslagen prioriteit zijn erbij gekomen. Aan hoe
het scherm aanvoelt is bijna niets veranderd: een nieuwe taak verdwijnt in "Zonder datum", de rij heeft geen raster,
Vandaag staat onder de vouw en er zijn geen sneltoetsen. Nieuw is dat uitgestelde rijen bij een snelle sprong
verspringen en dat snel doortypen na Enter tekst kost.

**Wat al goed is (moet blijven).**

- CLS 0 bij het laden, desktop en mobiel, voor beide personas; geen consolefouten meer
  (`src/lib/my-work-model.ts:60-65`, periodelabel zonder Intl).
- Afvinken is direct, met Ongedaan maken in de toast en een offline-wachtrij (`MyWork.tsx:214-232`).
- Hoverknoppen gebruiken opacity, dus bij hover verspringt niets (`globals.css:2761-2762, 3603-3604`).
- Het afrondpaneel voor items legt open subitems uit en sluit met Escape (`MyWork.tsx:767-838`). Dat is een bewuste
  keuze tussen statussen die echt verschillen (R38), geen "weet je het zeker?".
- Een to-do onder een item toevoegen: veld onder het item, voorbeeld in de placeholder, veld blijft open
  (`MyWork.tsx:336-367`); de to-do blijft aan het item gekoppeld (`forItemId`).
- De terugblik bundelt gewijzigde deadlines, besluiten en vragen aan jou per bord, met "Op Mijn dag zetten"
  (`ReturnSummary.tsx:82-97`; [screenshot](ux-audit/terugblik.png)).
- Verzetten via Vandaag / Morgen / Volgende week met uitleg dat de deadline voor het hele team verandert
  (`MyWork.tsx:465-474`).
- De regels zitten in pure, testbare functies (`my-work-model.ts`, `day-plan-model.ts`).

**Bevindingen.**

- **MW-1 · hoog · P1 P2 P4 — Een nieuwe taak verdwijnt zonder bevestiging in het ingeklapte "Zonder datum".**
  *Wat je ziet:* veld leeg, geen toast, alleen de tellers veranderen; ook de eerste to-do van de nieuwe collega
  belandt in een dicht vak. *Oorzaak:* geen standaarddatum (`actions.ts:202-207` → `my-work-model.ts:76, 150`) en
  geen terugkoppeling (`MyWork.tsx:289-315`). *Bewijs:* [screenshot](ux-audit/nieuwe-taak-zonder-datum.png),
  [nieuwe collega](ux-audit/nieuwe-collega-eerste-todo.png).
- **MW-2 · hoog · P1 P4 — Snel achter elkaar invoeren: wat je na Enter typt, gaat verloren.** *Wat je ziet:* na
  Enter blijft de oude tekst staan tot de server antwoordt (0,2 tot 0,4 s); wat je in die tijd typt, komt niet aan en
  is weg, zonder melding. *Oorzaak:* het veld staat op readOnly zolang `busy` waar is en wordt pas na de server leeg
  (`MyWork.tsx:65, 292-300`); geen optimistische rij, terwijl afvinken die wel heeft. *Bewijs:* code plus test met
  "AUDIT2 snel een".
- **MW-3 · hoog · P1 P5 — De snelle invoer herkent maar een deel van wat je typt en laat niet zien wat hij
  herkende.** *Wat je ziet:* "Banner checken morgen 14:00" wordt "Banner checken 14:00" zonder tijd; "Stand-up elke
  maandag" wordt "Stand-up elke"; "vr", "3 januari" en "eind van de week" geven geen datum; "#campagne" en "!!" blijven
  in de titel; prioriteit wordt opgeslagen maar nergens getoond. *Oorzaak:* `parseQuickAdd` kent geen tijd,
  maandnamen, "eind van de week" of "!!" (`src/lib/notes-model.ts:371-420`; losse "vr" is een bewuste keuze, want "do"
  en "ma" zijn ook woorden, `notes-model.ts:368-369`); labels en herhalen ontleedt alleen Notities
  (`useNotesController.tsx:709-712`); de chips uit R18 ontbreken.
- **MW-4 · hoog · P6 — De rij heeft geen vast raster.** Zie 4.1. *Bewijs:* `globals.css:2717, 2721, 2735, 2757`;
  `MyWork.tsx:452-500`; [screenshot](ux-audit/deadline-verspringt.png). Op mobiel duwt "Vandaag 15:00" de knoppen
  naar links en is elke to-do 94 px hoog.
- **MW-5 · hoog · P3 — Wat vandaag moet, staat onder de vouw.** *Wat je ziet:* begroeting met landschap, strook,
  "Terug na afwezigheid", twee tabrijen met hetzelfde getal (54), invoerveld en een leeg Mijn dag-blok met uitleg; dan
  Te laat; Vandaag op 1080 px (mobiel 1448 px). *Oorzaak:* decoratie en navigatie boven de inhoud
  (`MyWork.tsx:521-559, 604, 614`), Te laat vóór Vandaag (`my-work-model.ts:51`). *Bewijs:*
  [desktop](ux-audit/mijn-werk-desktop.png), [mobiel](ux-audit/mijn-werk-mobiel.png).
- **MW-6 · middel · P6 P4 — Uitgestelde rijen verspringen bij een snelle sprong (nieuw in 1.67.1).** *Wat je ziet:*
  bij End, de schuifbalk of zoeken in de pagina schuift de deadline 70 tot 107 px en groeit de tekst van 12,5 naar
  15 px (CLS 0,026). Bij gewoon scrollen gebeurt dit buiten beeld, omdat rijen 420 px vooraf worden opgebouwd.
  *Oorzaak:* zie 4.1 (`MyWork.tsx:76-85, 475-478`; `globals.css:3607`).
- **MW-7 · middel · P1 P2 — Snel vastleggen slaat een to-do op zonder datum.** *Oorzaak:* `capture()` roept
  `quickAddTask(user, title, null, markdown)` aan zonder ontleding (`src/lib/capture.ts:33-35`). Er zijn nu vier
  invoerplekken met vier gedragingen.
- **MW-8 · middel · P2 P3 P5 — Mijn dag is elke ochtend leeg en vullen kost per taak een muisactie.** *Oorzaak:*
  `planIdsFor` geeft voor een nieuwe dag een lege lijst (`src/lib/day-plan-model.ts:25-27`; bewust, zie
  modulecommentaar regel 3), alleen "overnemen van gisteren" (`:30-33`), geen voorstel uit Te laat en Vandaag, geen
  bulk. Op mobiel zijn zonnetje en greep verborgen (`globals.css:3617, 3620`).
- **MW-9 · middel · P4 — Ongedaan maken ontbreekt bij een datum zetten op een taak zonder datum, bij naam wijzigen en
  bij toevoegen; van Mijn dag halen geeft geen bevestiging.** *Oorzaak:* `reschedule` geeft alleen een undo als er al
  een datum was (`MyWork.tsx:255-258`), `rename` en `addTodo` hebben er geen (`263-271, 289-315`), `unplan` toont
  niets (`173-178`).
- **MW-10 · middel · P5 — Geen sneltoetsen; elke rij kost 5 à 6 Tab-stops.** *Oorzaak:* geen keydown-afhandeling in
  `MyWork.tsx`; elke rijactie is een losse knop (`MyWork.tsx:415-500`); Notities heeft wel N, T, j en k
  (`useNotesController.tsx:911-923`).
- **MW-11 · middel · P3 P5 — Te laat en Zonder datum hebben geen triage.** Alles per rij (ook "Naar morgen" via ⋯,
  `MyWork.tsx:725-729`), geen "alles naar vandaag", geen selectie; Zonder datum telt 26 à 27 rijen van verschillende
  soorten (`my-work-model.ts:76, 129-152`).
- **MW-12 · middel · P1 P2 P6 — Een to-do met datum die je onder een item typt, verdwijnt daar meteen.** "AUDIT
  Moodboard maken vrijdag" (precies het voorbeeld uit de placeholder, `teksten.ts:434`) staat na Enter als losse rij
  ver buiten beeld. *Oorzaak:* `nestTodos` zet een to-do met eigen datum altijd los (`my-work-model.ts:105-122`,
  regel 112, bewust vastgelegd), en de tekst spoort juist aan tot een datum.
- **MW-13 · middel · P3 P4 — Op mobiel staan "Updates op jouw werk" (vragen aan jou) helemaal onderaan.** Op 3913 px
  van 4875 px. *Oorzaak:* de zijkolom valt onder 880 px terug op één kolom na de hele lijst
  (`globals.css:2726-2727`, `MyWork.tsx:637`).
- **MW-14 · laag · P3 P2 — Een nieuwe start toont nullen, een tour en "Terug na afwezigheid".** *Oorzaak:* strook,
  tabbladen en filters staan er altijd (`MyWork.tsx:528-559`); de knop van de terugblik ook
  (`ReturnSummary.tsx:66-70`).
- **MW-15 · laag · P6 P3 — De strook ("7 te laat") en het vak ("Te laat 8") tellen anders.** *Oorzaak:* twee
  telregels: `myWorkCounts` slaat taken zonder eigen dag over (`my-work-model.ts:155-167`), het vak telt de to-do's
  onder een item mee (`:145`). De strook beweegt ook niet mee met Mijn dag.
- **MW-16 · laag · P3 P6 — Open/dicht per vak wordt niet onthouden, en de strook ("3 nog deze week") en het vak
  ("21–26 dec") bedoelen een andere week.** 14 dagen open is een vastgelegde regel (R38); alleen het niet onthouden is
  een echt gemis (`MyWork.tsx:97`).
- **MW-17 · middel · P1 — De tip in Ctrl+K belooft "12 dec" en "!!".** Getest: "AUDIT palet offerte 12 dec !!" komt
  zonder datum en prioriteit in Zonder datum (`teksten.ts:544`, `CommandPalette.tsx:333`).

**Eerste kansen.** De rij als CSS-grid met vaste kolommen, ook voor de tijdelijke rij (lost MW-4 en MW-6 samen op).
Invoer op Mijn werk krijgt standaard "vandaag" of komt op Mijn dag; na Enter klapt het doelvak open, licht de rij op
en komt er een toast "Staat op vr 25 dec · Ongedaan maken"; de rij verschijnt optimistisch. Eén gedeelde invoerdienst
met live chips. Mijn dag elke ochtend voorvullen als voorstel. Vandaag boven de vouw: compacte kop, één tabrij,
terugblik alleen na echte afwezigheid, Te laat als één triageregel. Sneltoetsen gelijk aan Notities plus rijtoetsen.
Een "Nu"-kaart met één taak.

### 5.2 Inbox (naar nul)

**Samenvatting.** De code van de Inbox is sinds 1.48.2 niet veranderd. Het is een rustige leeslijst met goed direct
antwoorden, maar geen werklijst: geen "klaar", geen echt "later", geen groepering per item en geen sneltoetsen.
Nieuw gevonden: "gelezen" staat los van wat je echt doet, waardoor je ook mails krijgt over wat je al op het bord
las. De terugblik (1.66) groepeert dezelfde vragen wel per bord en item en heeft wel een "later"; die bouwstenen
bestaan dus al.

**Wat al goed is (moet blijven).**

- Direct antwoorden in de rij, met focus in het veld, Ctrl/Cmd+Enter en een toast (`Inbox.tsx:148-168, 184-224`).
- Een melding opent het bord met het item in het paneel, ook vanuit bel en push (`src/lib/notification-text.ts:9-19`).
- Geen bevestigingsvragen (`Inbox.tsx:65-84`); zichtbare focusring, goede aria-rollen (`Inbox.tsx:104-110, 149-158`).
- Rechten kloppen en worden in één ronde gecontroleerd (`src/lib/notifications.ts:139-163`); minder ruis bij de bron
  (`notifications.ts:31-53`); alles ook via API en MCP (`src/lib/api/tools.ts:1868-1898`).
- De nieuwe collega ziet een schone Inbox met één relevante melding.

**Bevindingen.**

- **IB-1 · hoog · P5 P4 — De Inbox heeft geen toetsenbordmodel.** Geen actieve rij, j, k, e, h, r of ?; geen
  Inbox-acties in Ctrl+K (`Inbox.tsx:101-180`, `CommandPalette.tsx:37-49`). Los daarvan heeft de hele app geen
  skip-link en geen `<main>`-landmark (`src/app/(werkplek)/layout.tsx:47-54`); daardoor de 68 Tabs tot de eerste
  melding (zie FU-6).
- **IB-2 · hoog · P4 P5 P6 — Na afhandelen zijn focus en plek kwijt.** Met "Alleen ongelezen" verdwijnt de rij pas na
  een serverronde en staat de focus daarna op `body`; 87 toetsaanslagen voor 7 meldingen. *Oorzaak:* `setRead`
  wacht op de server en laadt daarna de hele lijst opnieuw, zonder focusbeheer en zonder terugdraaien bij een fout
  (`Inbox.tsx:65-73`). *Bewijs:* [screenshot](ux-audit/inbox-focus-kwijt.png).
- **IB-3 · hoog · P3 P4 P2 — "Gelezen" staat los van wat je echt doet.** Een update lezen of beantwoorden in het
  itempaneel, via "Updates op jouw werk" of "Bijgelezen" in de terugblik laat de melding ongelezen. *Oorzaak:*
  `markUpdatesSeen` schrijft alleen `update_reads` (`src/lib/comments.ts:187-194`); alleen Inbox, bel, desktop en API
  zetten meldingen op gelezen (`src/app/actions.ts:1448-1452`). *Bewijs:*
  [screenshot](ux-audit/inbox-gezien-maar-ongelezen.png) ("Gezien door Sanne", bel nog op 10).
- **IB-4 · hoog · P3 — Je krijgt na 10 minuten een mail over meldingen die je al op het bord las of beantwoordde.**
  *Oorzaak:* de meldingsmail en de dagelijkse samenvatting kijken alleen naar `notifications.readAt`
  (`src/lib/notification-mail.ts:43-47`, `notification-mail-model.ts:51`, `src/lib/digest.ts:118-120`). Zelfde
  oorzaak als IB-3, maar het reikt tot je mailbox.
- **IB-5 · hoog · P3 P6 — "Afgehandeld" bestaat niet; de Inbox wordt nooit leeg.** Alleen `read_at` en `saved_at`
  (`notifications.ts:75-92`); "Alleen ongelezen" staat niet in de URL (`Inbox.tsx:31, 56-63`). Kleine
  inconsistentie: "Bewaard" telt het totaal, de andere tabs ongelezen (`notifications.ts:183-195`).
- **IB-6 · hoog · P1 P3 — "Later" is een ster zonder tijd die nooit terugkomt.** Bewaren is alleen een vlag
  (`notifications.ts:167-175`, `Inbox.tsx:75-84`), terwijl de tekst "bewaar iets voor later" belooft
  (`teksten.ts:1182`) en de terugblik wel "Op Mijn dag zetten" heeft (`ReturnSummary.tsx:93-95`).
- **IB-7 · hoog · P3 P2 — Geen groepering per item en geen context in de rij.** "Black Friday nabeschouwing
  schrijven" staat er 4 keer; een rij toont geen bord of deadline. *Oorzaak:* platte lijst op `createdAt`
  (`notifications.ts:106-138`); `digest.ts:80` maakt per taak een melding; de groepering per bord en item bestaat al
  in `src/lib/return-summary.ts:75-89`.
- **IB-8 · middel · P3 P4 P6 — Bel, Inbox, "Updates op jouw werk" en de terugblik lopen uit de pas.** Geen gedeelde
  bron voor ongelezen: de bel loopt tot 45 s of tot een focuswissel achter (`NotificationBell.tsx:16, 35-45`); de
  bel heeft vaste teksten buiten `t()` (`NotificationBell.tsx:71, 78, 97, 109`); de zijbalk heeft geen teller bij
  Inbox (`Sidebar.tsx:67-69`). Vanaf Mijn werk opent "9 ongelezen meldingen" de bel, "Naar Inbox" staat bij Updates
  op jouw werk (`Side.tsx:34`).
- **IB-9 · middel · P2 P4 P5 — Openen = de Inbox verlaten; terug = plek en filter kwijt.** `open()` doet
  `router.push`, de Inbox houdt scroll en filter niet vast (`Inbox.tsx:86-90, 51-54`).
- **IB-10 · middel · P4 P6 — Skelet bij elk bezoek en een verspringende werkbalk.** De pagina geeft geen eerste lijst
  mee (`src/app/(werkplek)/inbox/page.tsx:8-19`); na "Alles gelezen" krimpt de werkbalk van 262 naar 128 px
  (`Inbox.tsx:118-122`). CLS bij laden 0,0011.
- **IB-11 · middel · P4 — Nergens ongedaan maken, ook niet bij "Alles gelezen".** De Toast kan het wel
  (`Toast.tsx:11-12`), maar de Inbox gebruikt het niet (`Inbox.tsx:67-97`); `markRead` zonder id's werkt op alles
  (`notifications.ts:207-213`).
- **IB-12 · middel · P6 P3 — Een zelfgezette herinnering heet "Morgen is de deadline".** Twee tekstfuncties:
  `describe()` kent alleen "today" (`NotificationText.tsx:30`), `notificationText()` kent "set" wel
  (`notification-text.ts:37, 70`).
- **IB-13 · middel · P4 — Na "Meer laden" klapt de lijst bij elke actie terug naar de eerste 40.** `load()` zonder
  `before` vervangt de lijst (`Inbox.tsx:45, 72, 96`).
- **IB-14 · laag · P5 P4 — Antwoorden zonder hint, Escape of nazorg** (`Inbox.tsx:160-168, 212-217`).
- **IB-15 · laag · P6 P5 — Mobiel: knoppen 27 x 26 px, tab "Bewaard" half weg, 3 meldingen in beeld**
  (`globals.css:727-731, 3135-3139`). Wel is er "Alles gelezen" voor één tik naar nul.
- **IB-16 · laag · P3 P6 — De nul-staat is één grijze regel zonder volgende stap** (`Inbox.tsx:99, 131`).
- **IB-17 · laag · P1 — Een melding die om een actie vraagt ("Archiveren?") kun je in de Inbox niet afhandelen**
  (`NotificationText.tsx:44-45`, `Inbox.tsx:147-159`).

**Eerste kansen.** Een toetsenbordmodel met actieve rij (j/k, e = klaar, h = later, r = antwoorden, u = ongedaan
maken) en focus die vanzelf naar de volgende gaat. Een staat "klaar" naast "gelezen", met optimistisch wegglijden en
Ongedaan maken. Gelezen laten volgen wat je doet (zien, antwoorden, bijgelezen), ook voor de mail. Later = snoozen op
de bestaande herinneringen en Mijn dag. De groepering van de terugblik hergebruiken. Eén bron voor ongelezen voor bel,
zijbalk, Mijn werk en terugblik. De eerste pagina op de server meegeven.

### 5.3 Borden (Monday, maar sneller)

**Samenvatting.** Er is veel bijgekomen (privékolommen, items op meer borden, fotoaanvragen, Excel vergelijken,
sneller laden), maar de kern van de interactie is niet veranderd: een nieuw item neemt niets mee uit de context,
status, datum en persoon kies je niet met het toetsenbord, een celwijziging kun je niet ongedaan maken, en Ctrl+K
kent het bord niet. Ernstiger dan gedacht: Ctrl+Z draait na een celwijziging een oudere stap terug, en ongedaan maken
na het verwijderen van een item met subitems zet alleen het hoofditem terug. De nieuwe functies vullen de afspraken
per stuk opnieuw in.

**Wat al goed is (moet blijven, dit is het Monday-gevoel).**

- Gekleurde groepen met teller en voortgangsbalk, statuslabels als gekleurd vlak, batterij onder de groep,
  Persoon-filter met avatars, "+ item toevoegen" onder elke groep, subitems, archief per bord.
- Snel en stabiel: eerste cel na 720 ms, CLS 0, virtualisatie van grote groepen (`useTableWindow.ts`).
- Celwijzigingen zijn optimistisch, met offline-wachtrij (`useDatabase.ts:231-259`).
- Het enige echte raster in de app: alle rijen 38 px, deadline op één x-positie; pijltjes, Shift-selectie,
  Ctrl+C/V uit Excel, Ctrl+D, Delete (`src/components/board/grid.ts:241-262`).
- Itempaneel rechts in 117 ms, zonder spinner, met Updates als eerste tab.
- Na Enter in "+ item toevoegen" blijft de focus in het veld, met waarschuwing voor dubbele items
  (`AddItemInput.tsx:25-26, 53-76`). Toevoegen bij wegklikken is ook Monday-gedrag en beschermt tegen verlies.
- Ongedaan maken bij archiveren, verwijderen, bulk en schemawijzigingen (`Group.tsx:225-239`,
  `BulkBar.tsx:67-92`). Itemmenu met "naar groep"; bulkbalk met "Fotoaanvraag bundelen".
- De naamkolom is versleepbaar, net als in Monday (`Group.tsx:100-127`).

**Bevindingen.**

- **BO-1 · hoog · P1 P2 P4 — Een nieuw item erft de context niet en verdwijnt ongemerkt uit een gefilterde
  weergave.** *Oorzaak:* `defaultsFromView` (`src/lib/db-model.ts:1022-1041`) wordt in Kanban, kalender en tijdlijn
  wel gebruikt (`src/components/database/views.tsx:123, 354, 385, 535`; `TimelineView.tsx:671`), maar niet in de
  hoofdtabel (`Group.tsx:514`, `BoardView.tsx:513`), en kent `view.mine` en het Persoon-filter niet. Daarna filtert
  de weergave het item weg zonder melding (`BoardView.tsx:289-303`). *Bewijs:*
  [screenshot](ux-audit/bord-nieuw-item-weggefilterd.png).
- **BO-2 · hoog · P4 — Ctrl+Z draait een oudere stap terug in plaats van je laatste actie.** Item A verwijderd,
  status van B gewijzigd, Ctrl+Z: A komt terug, B blijft "Herzien". *Oorzaak:* alleen verwijderen en schemawijzigingen
  staan op de undo-stapel (`useDatabase.ts:79-85, 284, 319, 408-419`); celwijzigingen, toevoegen, verplaatsen,
  archiveren, plakken en bulk hebben hun undo alleen in de toast. *Bewijs:*
  [screenshot](ux-audit/bord-ctrlz-verkeerde-stap.png).
- **BO-3 · hoog · P4 — Ongedaan maken na het verwijderen van één item met subitems zet alleen het hoofditem
  terug.** *Oorzaak:* `onDelete` roept per subitem een eigen `removeRow` aan, elk met een eigen undo-stap; de knop
  draait er één terug (`BoardView.tsx:394-399`, `useDatabase.ts:276-288, 348-359`). Bulk verwijderen gaat wel goed
  (`BulkBar.tsx:82-95`).
- **BO-4 · hoog · P4 — Een gewone celwijziging is niet ongedaan te maken.** Geen toast, Ctrl+Z werkt niet
  (`useDatabase.ts:231-259`). Ook een ongewild toegevoegd item (bijvoorbeeld door wegklikken) kun je niet
  terugdraaien (`useDatabase.ts:261-274`).
- **BO-5 · hoog · P1 — Snel invoeren op een bord begrijpt geen datum of persoon.** "AUDIT 1.67 morgen klaar @Sanne"
  wordt letterlijk de titel (`AddItemInput.tsx:27-32`), terwijl `parseQuickAdd` en de @-herkenning uit
  `src/lib/action-items.ts` bestaan.
- **BO-6 · hoog · P5 P4 — Status, datum en persoon zijn niet met het toetsenbord te kiezen.** Enter opent het menu,
  maar de focus blijft op de cel; Pijl omlaag verplaatst de rasterselectie terwijl het menu open blijft; bij de
  persoon staat de focus wel in het zoekveld, maar pijltjes en Enter kiezen niemand. *Oorzaak:* `Popover.tsx:60-118`
  kent alleen Escape; `grid.ts:248-253` klikt en laat de focus staan; `PeopleCell` heeft geen `onKeyDown`
  (`src/components/board/cells.tsx:90-107`), terwijl `RelationPicker` het goede patroon al heeft
  (`database/cells.tsx:544-563`).
- **BO-7 · middel · P4 P3 — "Weet je het zeker?" groeit mee met nieuwe functies.** `confirm()` bij bulk verwijderen
  (daarna toch een undo-toast), privékolom verwijderen, bundeling opheffen, automatisering, sjabloon
  (`BulkBar.tsx:83`, `PrivateColumns.tsx:42`, `PhotoShots.tsx:26`, `AutomationsDialog.tsx:194`,
  `TemplateMenu.tsx:105`).
- **BO-8 · middel · P4 P6 — Toevoegen, archiveren en plaatsen wachten op de server.** `addRow` wacht op de server
  (`useDatabase.ts:261-274`), archiveren op de actie plus een volledige reload (`Group.tsx:228-229`), plaatsen ook
  (`Placements.tsx:92-103`). (Privécellen zijn kort geblokkeerd, maar de waarde blijft zichtbaar.)
- **BO-9 · middel · P1 P2 — "Nieuw item" maakt een naamloze rij onderaan die je zelf moet zoeken**
  (`BoardView.tsx:513`; geen focus, geen bewerkstand).
- **BO-10 · middel · P2 P5 P1 — Ctrl+K en Snel vastleggen kennen het bord en het item niet.** Het huidige bord staat
  als laatste in "Item maken op een bord" (`CommandPalette.tsx:93-94, 205-207`;
  [screenshot](ux-audit/ctrlk-huidig-bord-laatst.png)). Snel vastleggen vanaf een open item kiest "Privénotitie",
  krijgt geen context mee en "Annuleren" gaat naar Mijn werk (`Capture.tsx:12-13, 33-34`, `vastleggen/page.tsx:7-10`).
- **BO-11 · middel · P5 — Het raster is maar half een raster.** Knoppen in cellen blijven eigen tabstops, geen
  typ-om-te-bewerken, Spatie selecteert niet, geen toets om te openen; twee losse selectiemodellen
  (`grid.ts:226-262`).
- **BO-12 · middel · P6 P3 P4 — Een item van een ander bord is een samengevoegde rij die niet uitlijnt en niet
  meetelt.** Eigen rijtype met colSpan, grijze status, datum "13-12-2026" zonder te-laat-kleur, plaatsen met een
  getalveld, weghalen zonder undo (`Placements.tsx:66-77, 97-101, 116-117`). *Bewijs:*
  [screenshot](ux-audit/bord-geplaatst-item.png).
- **BO-13 · middel · P5 P4 P6 — Privékolommen staan los van het raster.** Losse inputs zonder `data-r`/`data-c`,
  `blur()` bij Enter, geen undo, sortering alleen in useState (`PrivateColumns.tsx:20, 118-137`).
- **BO-14 · middel · P6 P3 — Groepsvoet spreekt de kop tegen.** Kop "3 te laat", voet "4 verlopen" met notatie
  "15-12"; de voet telt afgeronde items mee en gebruikt een andere definitie van "vandaag" (`board/cells.tsx:148-161`
  tegenover `board-model.ts:164-176`).
- **BO-15 · laag (desktop) / middel (mobiel) · P6 P3 — Namen afgekapt.** Op desktop te verhelpen door de kolom te
  slepen; op mobiel krijgt de titel 66 tot 100 px van de naamkolom door altijd zichtbare iconen
  ([screenshot](ux-audit/bord-mobiel.png)).
- **BO-16 · laag · P1 P5 — De datumkiezer kent alleen "Vandaag"** (`database/cells.tsx:738-751`).

**Eerste kansen.** Eén regel "nieuw item = wat je ziet": `defaultsFromView` uitbreiden met `view.mine` en Persoon
en in de hoofdtabel gebruiken; anders "Toegevoegd, verborgen door filter · Toon". Elke wijziging op één undo-stapel,
`confirm()` weg. Eén toetsenbordafspraak voor alle celvensters. Geplaatste items met de gewone rijcomponent.
Toevoegen, archiveren en plaatsen optimistisch. Bordacties in Ctrl+K. Moet zoals Monday blijven: groepen, labels,
"+ item toevoegen", avatars, subitems, bulkbalk, itempaneel met Updates, archief per bord.

### 5.4 Pagina's met blokken

**Samenvatting.** De editor bewaart soepel, @-verwijzingen en live taakchips werken, en bord-, kalender- en
werkblokken maken van een pagina een dashboard. Het gat zit in de overgangen: na Enter in de titel staat de cursor
nergens, het slash-menu heeft 43 items in de volgorde van BlockNote met spookitems "Bord", er is geen `[[` en geen
voorvertoning, een taak vanaf een teampagina komt in je privé-Notities, en openen verspringt (CLS 0,064 tot 0,068 op
desktop bij elk bezoek).

**Wat al goed is (moet blijven).**

- "[] tekst morgen" + Ctrl+Enter wordt een live chip met datum; de chip verschijnt na ongeveer 0,2 s
  (`src/lib/action-items.ts:51`).
- Live taakchip met status, deadline en bord, gebundeld opgehaald (`TaskChip.tsx:28-43, 105-125`).
- @-menu reageert snel en toont op gedeelde pagina's meteen de collega's; # vindt borden.
- Backlinks worden bijgehouden met rechtencontrole (`src/lib/backlinks.ts:145-167`).
- Bordblok invoegen staat er na 0,6 s met inhoud; de Kalender over borden en het werkblok Deadlines zijn rijk en
  duidelijk (`CalendarBlock.tsx:140-250`).
- Robuust opslaan met versies en meebewerkers (`PageEditor.tsx:212-280, 625-644`); Nederlandse slash-teksten.

**Bevindingen.**

- **PB-1 · hoog · P6 — Laden verspringt: alles onder de tekst schuift omlaag zodra de editor er is.** Desktop CLS
  0,064 tot 0,068 bij elk bezoek, mobiel 0,217 bij koud laden. *Oorzaak:* de editor laadt alleen in de browser met een
  vast laadbeeld (`EditorLoader.tsx:11-23`), terwijl backlinks, updates, subpagina's en paginaknoppen meteen staan
  (`src/app/(werkplek)/p/[id]/page.tsx:220-287`); het bordblok toont altijd 4 skeletrijen
  (`DatabaseBlock.tsx:49-55`). *Bewijs:* [tijdens laden](ux-audit/pagina-laden.png),
  [geladen](ux-audit/pagina-geladen.png).
- **PB-2 · middel · P1 P5 — Na Enter in de titel staat de cursor nergens.** Wat je daarna typt, komt niet op de
  pagina. *Oorzaak:* `TitleEditor` doet alleen `blur()` (`src/components/TitleEditor.tsx:61-65`); de focusfunctie van
  de editor bestaat (`PageEditor.tsx:206-210`) maar wordt op `/p/[id]` niet doorgegeven.
- **PB-3 · middel/hoog · P1 P2 — Een taak vanaf een teampagina belandt in je privé-Notities.** Dat is het vastgelegde
  besluit "actiepunten worden standaard een to-do voor jezelf" (`docs/plan/productontwerp.md:878, 937-939`); op een
  privépagina klopt het. Op team- en notulenpagina's ziet het team de taak niet (`action-items.ts:56-76`). Een besluit
  om te herzien, geen fout.
- **PB-4 · middel · P1 P5 — Ctrl+Enter werkt alleen op een vinkjesregel en doet op een gewone regel stil niets**,
  terwijl het menu-item het wel kan (`PageEditor.tsx:403` tegenover `368-376`).
- **PB-5 · middel · P3 P5 P6 — Slash-menu: 43 items, eigen blokken onderaan, en spookitems "Bord".** `boardItem` en
  `dbItem('leeg')` heten allebei "Bord" (`PageEditor.tsx:421, 427`); door die dubbele React-sleutel blijven oude
  "Bord"-regels hangen bij elke zoekopdracht ("/lijst" eindigt met "Bord, Bord", "/bord" toont vier keer dezelfde
  regel). Ook "/taak → Bord, Bord" komt hierdoor, niet door aliassen. *Bewijs:*
  [screenshot](ux-audit/slash-menu-dubbel-bord.png).
- **PB-6 · middel · P5 — Geen slash-item voor een subpagina en geen synoniemen als "checklist" of "todo"** (alleen
  knoppen op een lege pagina, `page.tsx:245-267`).
- **PB-7 · middel · P2 P1 — @ op een vinkjesregel zet taken boven de collega** (`PageEditor.tsx:537-558`).
- **PB-8 · middel · P5 P2 P3 — Geen `[[`, geen hoverkaart, en @ zonder zoekwoord toont geen pagina's of "recent"**
  (op privépagina's ook geen collega's) (`src/lib/search.ts:128-129`, `PageEditor.tsx:63-80, 656-658`).
- **PB-9 · middel · P4 — Ctrl+Z draait een aangemaakte taak of bord niet terug**; een ingevoegd bord is ook een
  subpagina, zodat hij twee keer zichtbaar is (`PageEditor.tsx:357-363, 426-433`, `actions.ts:746-753`).
- **PB-10 · middel · P3 P6 — Paginavoet en filterbalk vragen aandacht die er niet hoort.** Delen, Verplaatsen en een
  rode prullenbakknop onder elke pagina (`page.tsx:276-287`); een filterbalk op "Mijn werkplek" alleen omdat het
  notitieblok als bord telt (`src/lib/page-filter.ts:115-145`).
- **PB-11 · laag · P4 — Fouten bij een taak maken komen als `window.alert`**, terwijl de app toasts heeft
  (`PageEditor.tsx:155, 371, 664-670`).
- **PB-12 · laag · P2 — @team werkt in updates maar niet in de pagina-editor** (`PageEditor.tsx:541-558` tegenover
  `Comments.tsx:235`).
- **PB-13 · laag · P3 — Backlinks ingeklapt onderaan** (`src/components/Backlinks.tsx:12-27`).
- **PB-14 · laag · P6 — Afwerking:** "1 borden" (`teksten.ts:265`), BlockNote-hoofdletters ("Uitklapbare Lijst"),
  CTRL-ALT-badges op mobiel, bord "To Do" in het Engels.

**Eerste kansen.** Het laadbeeld de hoogte van het opgeslagen document geven en de voet pas tonen als de editor
staat (CLS naar 0). Enter in de titel zet de cursor op regel 1. Ctrl+Enter op elke regel, met standaardplek uit de
context en een optimistische chip die Ctrl+Z echt terugdraait. @ en het slash-menu beginnen met "Recent" en de
EXIT-blokken; unieke titels. Een regel "Hoort bij" bovenaan elke pagina. Paginaknoppen naar het …-menu.

### 5.5 Notities & taken

**Samenvatting.** Voor wie het kent werkt Notities goed: in takenlijsten herkent snel toevoegen "morgen" en
"!hoog", de cursor blijft in het veld, alles is ongedaan te maken en er is volledige toetsenbordbediening. Het gat zit
in de standaardkeuzes en de indeling: het startscherm "Alles" leest geen datums, gedeelde dingen staan verspreid,
iedereen krijgt de marketinglijsten, en Notities is een tweede Mijn werk geworden met andere woorden.

**Wat al goed is (moet blijven).**

- Datum en prioriteit herkennen in een takencontext, met de melding "Deadline: vr 25 dec"
  (`useNotesController.tsx:706-715`).
- De lijst bepaalt de standaard: Vandaag geeft vandaag, een lijst die lijst, een label dat label
  (`useNotesController.tsx:715, 724-735`). Dat is P2 zoals het hoort.
- Na Enter in een takenlijst blijft de cursor in het veld (`notes-model.ts:430`).
- Overal ongedaan maken in Notities zelf, geen `confirm()` (`useNotesController.tsx:464-512, 644-652, 687-697`).
- N, T, /, j/k, spatie, Esc met een zichtbare legenda (`useNotesController.tsx:899-933`, `NotesApp.tsx:204-209`).
- CLS 0; "Gedeeld" verschijnt pas als er iets gedeeld is; afzender zichtbaar ("Van Nikki"); de laatst gekozen
  lijst wordt per browser onthouden (`useNotesController.tsx:92-98`).

**Bevindingen.**

- **NT-1 · hoog · P1 P2 — In "Alles" en Postvak In worden datums genegeerd.** "Box bellen morgen !hoog" wordt een
  notitie met "morgen" in de titel. *Oorzaak:* het gedrag hangt af van de open lijst (`isTaskContext`,
  `useNotesController.tsx:204, 709-714`; `notes-model.ts:382`), niet van wat je typt; subtaken lezen datums wel
  altijd (`:661`). "Alles" is de start bij het eerste bezoek en op een nieuw apparaat, dus precies voor nieuwe
  collega's.
- **NT-2 · hoog · P1 — Snel vastleggen bewaart een to-do altijd zonder datum.** Ook de MCP-tool `quick_capture`
  (`src/lib/api/tools.ts:1265-1270`). Daarbij is de standaard "Notitie" en is Enter een nieuwe regel
  (`Capture.tsx:12, 58`).
- **NT-3 · hoog · P2 P3 — Iedere nieuwe collega krijgt marketinglijsten.** Zie 4.4 (`db-templates.ts:112-121`,
  `notes.ts:85-93`). *Bewijs:* [screenshot](ux-audit/nieuwe-collega-notitielijsten.png).
- **NT-4 · middel/hoog · P3 P2 — Twee lijsten met bijna dezelfde naam en een andere inhoud.** "Gedeeld" in
  Notities mist gedeelde pagina's (`notes.ts:213-219`); de volledige lijst "Gedeeld met mij" staat onder de vouw
  (`Sidebar.tsx:100-132`). *Bewijs:* [screenshot](ux-audit/notities-gedeeld.png).
- **NT-5 · middel · P3 — "Gedeeld" mengt "met mij" en "door mij" gedeeld** (`notes-model.ts:281-282`).
- **NT-6 · middel · P3 — "Alles" is een tweede Mijn werk.** Bord-items standaard erin (`notities/page.tsx:42`,
  `personal.ts:16-17`), onder de kop "Notities" (`useNotesController.tsx:269`), met andere tellers dan Mijn werk.
- **NT-7 · middel · P1 P5 — In Alles en Postvak In springt de cursor na Enter naar de editor**, behalve als je
  direct doortypt (`notes-model.ts:428`, `notes-parts.tsx:76-77`). Voor een verzamelbak past dat slecht.
- **NT-8 · middel · P3 — Woorden lopen door elkaar:** "Taak toevoegen" en lijst "Taken" tegenover "to-do" elders;
  "Postvak In" naast "Inbox". Deels hard in de code (`notes-model.ts:63-71, 430`, `NotesSide.tsx:74-98`), deels in
  `teksten.ts` zelf ("Nieuwe taak", `teksten.ts:105`).
- **NT-9 · middel · P6 P1 — Toegewezen aan mij belooft wat hij niet doet.** De lege staat zegt "Typ hierboven…" maar
  er is geen veld (`NotesList.tsx:113-114, 168-185`), en N maakt een item dat meteen naar Postvak In verdwijnt
  (`useNotesController.tsx:910-912, 716-735`).
- **NT-10 · middel · P1 P4 — Een nieuwe titel wordt alleen bij blur of Enter bewaard.** Herladen of het venster
  sluiten laat "Naamloos" achter (`notes-parts.tsx:237-266`).
- **NT-11 · middel · P4 — Snel vastleggen vraagt "weet je het zeker?" bij annuleren** (`Capture.tsx:31-35`). Het
  beschermt wel tegen verlies; beter is een bewaard concept met Ongedaan maken.
- **NT-12 · laag · P6 — Hydration-mismatch op de tijd bij een notitie in dev en buiten de Nederlandse tijdzone**
  (`notes/shared.tsx:32-36`). In productie staat `TZ=Europe/Amsterdam` (`infra/main.bicep:150`).
- **NT-13 · middel · P3 P6 — Mobiel: alle lijsten in één strook van 2074 px**, met Gedeeld en eigen lijsten ver
  buiten beeld.
- **NT-14 · laag · P3 — Ctrl+K toont gedeelde notities als "Item · Privé"** (`CommandPalette.tsx:119`).
- **NT-15 · laag · P6 — Afgekapte placeholder en kop** ("…\"Box bellen morge", "Toegeweze…").
- **NT-16 · laag · P6 — De onthouden lijst wordt pas na het laden hersteld**, dus eerst "Alles" van de server en
  dan een sprong (`useNotesController.tsx:92-111`).

**Eerste kansen.** Eén vastlegdienst voor alle ingangen, met "zit er een datum in, dan is het een to-do" overal en
chips vóór Enter. Starten op Postvak In of Vandaag, met invoer die in het veld blijft. Eén "Gedeeld met mij" over
alle soorten, gegroepeerd per afzender, en apart "Door mij gedeeld". Standaardlijsten per team. Rolverdeling: Mijn
werk = wat moet ik doen, Notities = wat heb ik bewaard. Woordenlijst doorvoeren via `teksten.ts`.

### 5.6 Navigatie, zijbalk en Ctrl+K

**Samenvatting.** De bouwstenen zijn er: bordenlijst per team met actieve markering, kruimelpad, bordwissel in de
kop, en een Ctrl+K die laat zien wat elk resultaat is en dingen kan maken. Het gat zit in de opbouw: twee indelingen
naast elkaar in de zijbalk, een Ctrl+K die niet weet waar je bent en geen acties uitvoert, en weinig steun voor wie
met het toetsenbord vliegt.

**Wat al goed is (moet blijven).**

- Het open bord is gemarkeerd en zijn team en mappen klappen vanzelf open; dichtgeklapt blijft dicht
  (`BoardNav.tsx:65-81`).
- Eerlijk kruimelpad: "Privé van Sven Bakker › Werkwijze Google Ads" (`p/[id]/page.tsx:128-145`).
- Ctrl+K toont type en status bij elk resultaat, opent items in het zijpaneel, werkt volledig met het toetsenbord en
  herkent "morgen" (`CommandPalette.tsx:218-235, 295-301`); recente borden bovenaan zonder het huidige bord.
- Bordwissel met eerst de borden van hetzelfde team (`BoardSwitcher.tsx:13-53`).
- Het teamoverzicht toont eerst hoe het werk ervoor staat.
- Mobiel menu klapt dicht na navigeren; zijbalkbreedte via cookie (`layout.tsx:41-47`).

**Bevindingen.**

- **NAV-1 · hoog · P3 P2 P6 — Elk team staat twee keer in de zijbalk.** Zie 4.3. *Bewijs:*
  [screenshot](ux-audit/zijbalk-sanne.png).
- **NAV-2 · middel · P2 P3 — Met één team verdwijnt de teamnaam boven de borden** (`BoardNav.tsx:168`). *Bewijs:*
  [screenshot](ux-audit/zijbalk-nieuwe-collega.png).
- **NAV-3 · hoog · P5 P2 — Ctrl+K voert geen acties uit en mist vaste schermen, teams en mensen.** "instellingen",
  "focus", "gids", "archief", "uitloggen" en "status" geven "Niets gevonden." (`CommandPalette.tsx:37-49`);
  `quickSearch` zoekt alleen pagina's (`actions.ts:1357-1362`), terwijl `mentionTargets` mensen en teams kent
  (`search.ts:126-161`).
- **NAV-4 · middel · P2 P1 — Ctrl+K weet niet waar je bent.** Op een bord staat dat bord als laatste
  (`CommandPalette.tsx:204-216`; [screenshot](ux-audit/ctrlk-huidig-bord-laatst.png)), terwijl de bordwissel het al
  goed doet (`BoardSwitcher.tsx:39-52`). Op een bord is "+ Nieuw item" wel een tweede weg.
- **NAV-5 · middel · P1 P5 — Typen en Enter maakt niets.** Volgorde altijd resultaten, ga naar, maken
  (`CommandPalette.tsx:235`); zelfs "Contentkalender" + direct Enter gaat naar `/zoeken`.
- **NAV-6 · middel · P6 P5 — Ctrl+K zegt "Niets gevonden." voordat hij gezocht heeft, en de lijst verspringt als de
  treffers binnenkomen.** *Oorzaak:* 160 ms wachten plus een serveractie (`CommandPalette.tsx:104-130`); de lege staat
  kijkt alleen naar `!pending && hits.length === 0` (`:329`); de borden en pagina's die de client al kent, worden
  niet lokaal getoond.
- **NAV-7 · middel · P1 P4 — De tip belooft "!!" en "12 dec"** (`teksten.ts:544` tegenover
  `notes-model.ts:372-409`); er is geen voorvertoning van wat herkend wordt (R18).
- **NAV-8 · middel · P3 P2 — Gedeelde notities heten "Item · Privé" en openen anders dan via de zijbalk**
  (`search.ts:112, 213-227`, `Sidebar.tsx:128`).
- **NAV-9 · middel · P6 — De zijbalk verspringt bij elke paginalading als je iets dichtklapte** (Notities van 485
  naar 202 px, CLS 0,023). *Oorzaak:* open/dicht staat alleen in localStorage; de server rendert de standaard
  (`BoardNav.tsx:17-18, 51`; `PageTree.tsx:55, 75-87`), terwijl de breedte al via een cookie gaat.
- **NAV-10 · middel · P5 — In de web-app is Ctrl+K de enige navigatiesneltoets.** De desktop-app heeft er een paar
  in het Ga-menu (`desktop/src/main.ts:536-546`), maar die zie je nergens in de web-app. Geen overzicht voor de hele
  app, alleen per scherm (Notities). "Ctrl K" staat vast in de knop, ook op een Mac en een telefoon
  (`CommandPalette.tsx:345`), terwijl `isMac()` bestaat (`PageMenu.tsx:46-49`). Geen skip-link.
- **NAV-11 · middel · P1 P3 — Snel vastleggen en Productinformatie vergelijken zijn in de web-app alleen via Ctrl+K
  te vinden** (`CommandPalette.tsx:38-39`; de gids verwijst ernaar, `teksten.ts:64, 69`). Daarom staan ze bovenaan
  de lege Ctrl+K, ook voor een nieuwe collega.
- **NAV-12 · middel · P6 P3 — Teampagina zonder actieve staat en zonder topbar met kruimelpad; de teamnaam in het
  kruimelpad is geen link** (`Sidebar.tsx:104`, `p/[id]/page.tsx:133-134`).
- **NAV-13 · laag · P6 P3 — De actieve link kan buiten beeld staan** (geen `scrollIntoView`).
- **NAV-14 · laag · P2 P3 — Hints bij items noemen het team, niet het bord** (`actions.ts:1361`).
- **NAV-15 · laag · P6 — Mobiel menu: logo en bel dubbel**, door een CSS-regel die sinds de `brand-row` niets meer
  raakt (`globals.css:1072`, `Sidebar.tsx:49-55`).
- **NAV-16 · laag · P3 — De zijbalk heeft 7 vaste knoppen en 6 voetlinks**, terwijl R17 er 4 wilde
  (`docs/plan/productontwerp.md:36-48`, `besluiten.md:45`).

**Eerste kansen.** Het team als container: één sectie per team met borden, pagina's en wat in dat team gedeeld is,
ook met één team. Open/dicht via cookie. Eén commandoregister dat zijbalk, desktopmenu, Ctrl+K, sneltoetsen en een
"?"-overzicht voedt, inclusief mensen en teams. Ctrl+K met context: eerst het huidige bord, acties op het open item,
Enter = maken als er geen sterke treffer is, lokale treffers direct. Snel vastleggen een vaste plek in de navigatie.

### 5.7 Mobiel (PWA, 390 px)

**Samenvatting.** Op 390 px werkt Homebase: niets scrolt horizontaal, CLS is 0, het itempaneel is schermvullend, de
Android-terugknop sluit het, en afvinken heeft Ongedaan maken. Maar het is een verkleinde desktop: geen veeggebaren,
alle bediening bovenin, te kleine tikdoelen voor de meest gebruikte acties, Vandaag onder de vouw en bordnamen
afgekapt.

**Wat al goed is (moet blijven).**

- Geen horizontaal scrollen van de pagina; CLS 0 op alle mobiele schermen.
- Afvinken met toast en Ongedaan maken; snelle regel in Mijn werk begrijpt datums.
- Itempaneel schermvullend, terugknop sluit het (`ItemPanel.tsx:29-35`).
- Invoervelden 16 px (geen zoom op iOS); menu klapt dicht na navigeren.
- Rijmenu met Vandaag / Morgen / Volgende week, "Uitstellen naar morgen" en "Op Mijn dag zetten".
- In het menu is de bordenboom duidelijk per team gegroepeerd; "Alles gelezen" in de Inbox.
- Manifest met standalone, start op `/mijn-werk` en maskable icoon (`src/app/manifest.ts:8-19`).

**Bevindingen.**

- **MOB-1 · hoog · P6 — Te kleine tikdoelen voor de meest gebruikte acties.** Het vinkje is 17 x 17 px (onder de
  WCAG-ondergrens van 24), titellinks 22 px hoog, iconknoppen 26 px naast elkaar. *Oorzaak:* geen mobiele maat voor
  interactieve elementen: `.icon-btn` 26 px (`globals.css:727-729`), `.tt-check` 17 px (`globals.css:2178`). Ruime
  knoppen van 40 tot 42 px zijn in orde.
- **MOB-2 · middel · P6 — De menuknop zelf is 40 x 26 px** door de cascade: `.menu-btn` op `globals.css:353` verliest
  van `.icon-btn` op `globals.css:727`.
- **MOB-3 · hoog · P6 P3 — Bord op mobiel: namen afgekapt tot 66 px, na opzij vegen is de naam weg.** Bewuste
  afweging (`globals.css:3274-3289`), maar het gevolg is status zonder naam. Ook de bordkop is een rij iconen
  ("Google A…") en werkbalk en tabs lopen zonder hint buiten beeld. *Bewijs:* [screenshot](ux-audit/bord-mobiel.png).
- **MOB-4 · middel/hoog · P3 — Wat je vandaag moet doen staat onder de vouw.** De tellers en de eerste te-late taak
  (y ≈ 730) staan in beeld, de lijst van vandaag op y ≈ 1448 (`globals.css:2731-2748`, `MyWork.tsx:529-558`).
  *Bewijs:* [screenshot](ux-audit/mijn-werk-mobiel.png).
- **MOB-5 · hoog · P1 P2 — Snel vastleggen heeft op de telefoon geen knop, geen duimzone en geen datum.** Drie tikken
  via menu, Zoeken, "Snel vastleggen"; geen manifest-shortcut of `share_target` (`manifest.ts:4-21`); geen datum
  (`capture.ts:34`).
- **MOB-6 · middel · P5 — Geen veeggebaren of lang indrukken als snelle route in Mijn werk en Inbox.** De sleepgreep
  is op touch verborgen (`globals.css:3620`); de enige pointer-handlers zijn voor kolombreedte, tijdlijn en
  zijbalkbreedte.
- **MOB-7 · middel · P3 P5 — Mijn dag vullen kan op de telefoon alleen via ⋯, en de uitleg verwijst naar slepen en
  een zonnetje die daar niet bestaan** (`teksten.ts:622`, `globals.css:3616-3620`).
- **MOB-8 · middel · P6 P3 — Mobiel menu: logo en bel dubbel, 1758 px lang, sluitknop buiten de duimzone, "Ctrl K"
  op een telefoon** (`globals.css:1068-1076`).
- **MOB-9 · middel · P1 — De opvallende knop "+ Nieuw item" maakt een naamloos item.** De regel "+ item toevoegen"
  onderaan elke groep vraagt wel een naam, maar valt minder op (`BoardView.tsx:513`, `Group.tsx:506-523`).
- **MOB-10 · middel · P1 P6 — Een nieuwe to-do verdwijnt buiten beeld, zonder bevestiging** (zie MW-1).
- **MOB-11 · middel · P6 P3 — Tellers spreken elkaar tegen: "7 te laat" boven "Te laat 8"** (zie MW-15).
- **MOB-12 · laag/middel · P3 — Gedeelde notities op x = 890 in een rij van 16 knoppen.** Wel bereikbaar via menu,
  "Gedeeld met mij" (na ruim 1000 px scrollen) en in "Alles" met "Van Sven".
- **MOB-13 · middel · P3 — De Inbox laat drie meldingen tegelijk zien en afhandelen gaat per melding** (tabs op
  `globals.css:3136-3137`).
- **MOB-14 · laag · P6 — De toast bedekt de inhoud en wordt tot vier regels geperst** (`globals.css:1176-1180`).
- **MOB-15 · laag · P4 P2 — Snel vastleggen: confirm() bij annuleren en altijd terug naar Mijn werk**
  (`Capture.tsx:40-44`).
- **MOB-16 · laag · P4 — Sluiten met X laat een dode stap in de geschiedenis** (`ItemPanel.tsx:29-42`); offline is
  de PWA leeg (bewuste keuze, `public/sw.js:1-4`).
- **MOB-17 · laag · P2 — De rondleiding wijst op de telefoon zes van de acht keer naar de menuknop en noemt Ctrl+K**
  (`Tour.tsx:15-24`, `teksten.ts:78`).

**Eerste kansen.** Eén token voor tikdoelen bij `pointer: coarse` (raakvlak 44 px, uiterlijk gelijk). Een vaste
onderbalk (Mijn werk, Inbox met teller, grote +, Notities, Menu) met de + als invoersheet die dezelfde invoerdienst
gebruikt. Manifest-shortcuts en `share_target`. Veeggebaren als vaste taal, altijd met Ongedaan maken. Mijn werk op
mobiel herschikken met Vandaag als eerste blok. Een bord als kaartlijst per groep, met de tabel als tweede weergave.

### 5.8 Nieuwe collega en standaardinhoud

**Samenvatting.** De techniek onder de eerste login is goed: privacy kost één klik, sjablonen worden op de server
gevuld, er verspringt niets en een eerste to-do met "morgen" staat binnen twee seconden onder Morgen. Inhoudelijk mist
de eerste minuut de noordster: Homebase weet in welk team de collega zit, maar doet daar niets mee.

**Wat al goed is (moet blijven).**

- Bestaande accounts blijven ongemoeid als de standaardinhoud verandert (`databases.ts:1716-1717`,
  `onboarding.ts:64`). Standaardinhoud voor nieuwe gebruikers aanpassen kan dus zonder risico.
- Kort, eerlijk privacyscherm; daarna direct Mijn werk (`src/app/privacy/page.tsx:14-29`).
- Sjablonen en checklist op de server, beschermd tegen dubbel aanmaken (`access.ts:94-102`, `onboarding.ts:65-72`).
- De knop in de lege staat gaat naar het eigen teamoverzicht (`mijn-werk/page.tsx:32-33`); alleen borden van het
  eigen team; de melding legt uit waarom je dit team ziet.
- De rondleiding houdt je niet tegen (Esc, Overslaan, opnieuw starten in de Gids) en blijft staan bij navigeren
  binnen de app.
- CLS 0 op alle schermen van de nieuwe collega; teambord met team in het kruimelpad.

**Bevindingen.**

- **NC-1 · hoog · P2 P3 — Standaardinhoud is voor een marketingstagiair.** Zie 4.4. Drie van de zeven lijsten zijn
  marketing; stagedoelen en "Zelfvertrouwen" passen bij stagiairs, niet bij vaste medewerkers die van Monday komen
  (`databases.ts:1714-1745`, `db-templates.ts:112-160`, `onboarding.ts:14-28`).
- **NC-2 · hoog · P2 P6 P3 — In de zijbalk staan de teamborden los van het team, met "Nog geen pagina's" eronder.**
  Zie 4.3. *Bewijs:* [screenshot](ux-audit/zijbalk-nieuwe-collega.png).
- **NC-3 · hoog · P2 P3 — Wie inlogt vóór een teamlead hem toevoegt, krijgt een lege app en het advies "Team
  maken".** *Oorzaak:* bij inloggen wordt aan geen team gekoppeld (`src/lib/access.ts:39-103`), een teamlead kan pas
  iemand toevoegen na diens eerste login (`ruimte/[id]/page.tsx:146`), de lege staat raadt een team maken aan
  (`teksten.ts:579`, `Side.tsx:114`) en iedereen mag een team maken zonder controle op dubbele namen
  (`src/lib/spaces.ts:29-37`). De demo verbergt dit, omdat het vulscript de collega direct toevoegt. (Getest met een
  testgebruiker via "Bekijk als".)
- **NC-4 · middel · P3 P2 — De startchecklist staat op een losse pagina, niet in Mijn werk.** Mijn werk zegt "Nog
  niets aan jou toegewezen" terwijl er acht startstappen zijn (`onboarding.ts:55, 58-75`). De checklist is wel
  vindbaar (zijbalk, Recent bewerkt).
- **NC-5 · middel · P3 — Verouderde uitleg: Monday, "Overzicht", "To Do", "Kalender en taken".** Sterkste geval: de
  gids zegt "onder Overzicht" (`teksten.ts:33`) terwijl `/overzicht` alleen doorstuurt. Het privacyscherm is
  voorwaardelijk en klopt; de Monday-vertalingen in de rondleiding zijn bewust.
- **NC-6 · middel · P1 P3 — Drie plekken zeggen elk iets anders over waar je eerste taak hoort** (Welkom: Notities &
  taken; checklist: weekplanning in Notities & taken; Mijn werk: hierboven) (`templates.ts:173`, `onboarding.ts:23`,
  `teksten.ts:424`).
- **NC-7 · middel · P3 — Drie welkomstplekken en zeven privépagina's op dag één**; "Mijn werkplek" noemt zich nog
  "je startpunt voor elke dag" (`templates.ts:36`), terwijl R17 Mijn werk het enige startscherm maakte.
- **NC-8 · middel · P3 P5 P6 — De rondleiding van acht stappen wijst alleen aan.** Het kaartje van stap 1 ligt over
  het invoerveld, pijltjes werken ook in een invoerveld (`Tour.tsx:83-87`), na herladen begint hij weer bij 1.
- **NC-9 · middel · P1 — Snel vastleggen en de desktop-app komen in de eerste minuut nergens voor**, en stap 4 noemt
  Ctrl+K alleen "zoeken" (`teksten.ts:74-83`).
- **NC-10 · middel · P3 P6 — De lege Mijn werk toont nullen en knoppen die nog niet gelden** (`MyWork.tsx:542-569`),
  en de placeholder noemt geen datumwoord (`teksten.ts:405`). *Bewijs:*
  [screenshot](ux-audit/nieuwe-collega-eerste-todo.png).
- **NC-11 · laag · P3 — "Recent bewerkt" toont automatisch aangemaakte pagina's die de collega nooit opende**
  (`access.ts:557-577`).
- **NC-12 · laag · P3 — Ruimte of team: de woorden lopen door elkaar**, en stap 6 wijst de verkeerde sectie aan
  (`teksten.ts:77, 80`, `Tour.tsx:20`).
- **NC-13 · laag · P2 P4 — Eén startchecklist voor iedereen, en uitdelen vraagt `window.confirm`**
  (`onboarding.ts:30-53`, `GiveOnboarding.tsx:16`).

**Eerste kansen.** De lege staat wordt de rondleiding: drie doe-stappen in Mijn werk die zichzelf afvinken. De
checklist als to-do's met datums over de eerste week. Een startpakket per team (lijsten, welkomstpagina, checklist),
gelezen zodra iemand lid wordt van een team; het basispakket wordt Taken en Algemeen. Eén welkomstplek. Eerste login
zonder team: "Bij welk team hoor je?" als verzoek aan de teamlead, in plaats van "Team maken". Alle sjabloonteksten
naar `teksten.ts`, met een test op verwijzingen naar schermen die niet bestaan.

### 5.9 Fundament (dwars door de app)

**Samenvatting.** Technisch sterker dan het oogt: afvinken en status wijzigen zijn direct, CLS is bijna overal 0,
er zijn nette skeletten en een Nederlandse foutpagina, en bord en Mijn werk delen al een offline-wachtrij
(`src/lib/sync-queue.ts`). Wat ontbreekt is één gedeeld systeem voor rijen, ongedaan maken, sneltoetsen,
bevestigingen en optimistisch aanmaken.

**Wat al goed is (moet blijven).**

- Het bord is het model voor een rijraster (vaste hoogte, vaste kolommen); het mobiele grid van Mijn werk
  (`globals.css:2735`) is al een begin.
- Optimistisch afvinken (75 ms tot de rij weg is) en status op het bord (113 ms).
- Gedeelde offline-wachtrij `src/lib/sync-queue.ts` (gebruikt door `useDatabase.ts:22`, `MyWork.tsx:17`,
  `ConnectionBar.tsx:5`) en `save-queue.ts` voor de editor. Uitbreiden, niet opnieuw bouwen.
- Notities als model voor sneltoetsen met legenda.
- Navigeren met prefetch en een dunne voortgangsbalk in plaats van een spinner (`Preload.tsx:23-33`); route-skeletten
  bewust alleen waar nodig, zodat er bij snel laden niets flitst.
- Eén vormtaal voor skeletten die "minder beweging" respecteert; foutpagina in gewoon Nederlands die na een uitrol
  vanzelf herlaadt (`src/app/(werkplek)/error.tsx`).
- `TZ=Europe/Amsterdam` in productie (`infra/main.bicep:150`).

**Bevindingen.**

- **FU-1 · hoog · P6 P3 — Geen gedeeld rijsysteem.** Zie 4.1. Elke lijst heeft eigen klassen (`.mw-row`, `.tt-note`,
  `.inbox-item`, `.hit`, `.archive-table`), een eigen plek voor meta en een eigen datumnotatie ("21 dec",
  "ma 21 dec", "Morgen", "4 uur geleden", "13-12-2026", "15-12"); twee datumhelpers naast elkaar
  (`src/lib/away-model.ts:4`, `notes-parts.tsx:39-44`).
- **FU-2 · hoog · P4 — Ongedaan maken is per scherm anders.** De toast heeft één plek die bij elke melding wordt
  overschreven (`src/components/Toast.tsx:15-21`), Ctrl+Z bestaat alleen op bord, database en Notities
  (`BoardView.tsx:117`, `DatabaseView.tsx:68`, `NotesApp.tsx:68`) en draait daar een oudere stap terug (BO-2). In
  "Vandaag klaar" kun je niets terugzetten (`MyWork.tsx:842`). Het desktopmenu "Herstel" belooft een undo die alleen
  voor tekstvelden werkt (`desktop/src/main.ts:534`).
- **FU-3 · hoog · P5 — Sneltoetsen zijn eilanden.** Eigen keydown-handlers per component, geen register, geen
  "?"-overzicht, geen gedeelde letters (snel invoeren is T in Notities, niets in Mijn werk), geen skip-link (77 Tabs
  tot de eerste taak). Plan 3.5 vraagt "dezelfde sneltoetsen" (`docs/plan/productontwerp.md:838-863`). Mijn werk is
  in de desktop-app wel bereikbaar met Ctrl+Shift+H (via "Werkplek", `main.ts:538`); de paginaboom heeft Ctrl+D en
  Ctrl+Shift+R (`PageMenu.tsx:52-60`).
- **FU-4 · middel · P5 P1 — Ctrl+K zoekt en maakt, maar voert geen acties uit, en Enter kiest zoeken.** Zie NAV-3 en
  NAV-5.
- **FU-5 · middel · P4 P6 — Nog 11 native `confirm()`-dialogen en 5 tweeklikbevestigingen.** Ongeveer vier staan bij
  acties die al terug te draaien zijn (bulk verwijderen, prullenbak, versie terugzetten, weergave verwijderen:
  `BulkBar.tsx:83`, `ArchiveList.tsx:186`, `VersionHistory.tsx:94`, `menus.tsx:996`). Bij vier andere moet eerst undo
  komen (`Comments.tsx:668`, `TimeControls.tsx:36`, `TemplateMenu.tsx:105`, `AutomationsDialog.tsx:194`). De
  waarschuwing in Snel vastleggen beschermt tegen verlies van tekst en mag blijven, in huisstijl.
- **FU-6 · middel · P4 P1 P6 — Geen gedeeld patroon voor optimistisch aanmaken.** Toevoegen in Mijn werk (readOnly),
  nieuwe pagina (spinner, `SubmitButton.tsx:10-15`, `Sidebar.tsx:93`), Ctrl+K maken (spinner), Snel vastleggen
  (formulier uit, `Capture.tsx:86`), Inbox (lijst leeg bij elke tabwissel, `Inbox.tsx:51-54`). `useOptimistic` staat
  in twee bestanden.
- **FU-7 · middel · P6 — Staten niet per scherm ontworpen.** Inbox heeft geen foutstaat: bij een fout blijft het
  skelet staan (`Inbox.tsx:40-54, 126`). Er is geen checklist leeg / laden / fout / vol per scherm.
- **FU-8 · laag · P6 — 21 clientformatters zonder vaste tijdzone** (onder meer `notes/shared.tsx:31-35`,
  `NotificationText.tsx:13`, `Comments.tsx:84-85`). In productie gaat het goed door `TZ`, maar de correctheid hangt
  aan een omgevingsvariabele.

**Eerste kansen.** Zie de dwarsdoorsnede hieronder; daar staan de bouwstenen voor het Fundament.

## 6. Dwarsdoorsnede: oorzaken die in meerdere onderdelen terugkomen

Dit zijn de oorzaken onder de meeste bevindingen. Ze vormen samen de basis voor het Fundament. Wie ze per symptoom
oplost, bouwt dezelfde afspraak opnieuw zeven keer, en anders.

1. **Geen gedeeld rijsysteem.** Elke lijst heeft een eigen layout, eigen plek voor status en datum en een eigen
   datumnotatie. Gevolg: de deadline verspringt in Mijn werk (rij en uitgestelde opbouw), het geplaatste item op het
   bord lijnt niet uit, de groepsvoet gebruikt een andere notatie, privécellen zien eruit als invoervakken, rijen in
   Notities, Inbox en Zoeken lijnen elk anders. Het bord laat zien dat een raster met vaste slots werkt, ook met
   uitgesteld opbouwen. *Raakt:* MW-4, MW-6, BO-12, BO-13, BO-14, FU-1, MOB-3.

2. **Geen gedeelde invoerdienst.** Vijf ingangen (Mijn werk, Ctrl+K, Notities, bord, Snel vastleggen) plus pagina's
   ontleden tekst elk anders of helemaal niet, laten niet zien wat ze herkennen, maken niet optimistisch aan en geven
   per scherm andere of geen terugkoppeling. De tips beloven invoer die niet bestaat. *Raakt:* MW-1, MW-2, MW-3, MW-7,
   MW-17, BO-5, PB-4, NT-1, NT-2, NAV-5, NAV-7, MOB-5, FU-6.

3. **De plek en het team bepalen de standaard niet.** Waar je bent, telt zelden mee: invoer op Mijn werk krijgt geen
   "vandaag", een nieuw item op een gefilterd bord geen eigenaar (terwijl `defaultsFromView` bestaat), een taak vanaf
   een teampagina gaat naar je privélijst, Ctrl+K zet het huidige bord als laatste, Snel vastleggen weet niet waar je
   vandaan komt, en het team stuurt noch de zijbalk noch het startpakket. *Raakt:* MW-1, BO-1, BO-10, PB-3, NAV-1,
   NAV-4, NC-1, NC-2, NC-3.

4. **Geen centrale ongedaan-maken.** Er is geen app-brede stapel: de toast heeft één plek, Ctrl+Z werkt maar op drie
   schermen en draait op het bord een oudere stap terug, celwijzigingen, toevoegen, plannen en "Alles gelezen" zijn
   niet terug te draaien, ongedaan maken verliest subitems, en daardoor blijven elf `confirm()`-dialogen nodig.
   *Raakt:* MW-9, IB-11, BO-2, BO-3, BO-4, BO-7, PB-9, NT-11, FU-2, FU-5.

5. **Geen centraal commando- en sneltoetsenregister.** Sneltoetsen, Ctrl+K, het desktopmenu en de zijbalk hebben elk
   een eigen lijst. Daardoor voert Ctrl+K geen acties uit, mist hij schermen, teams en mensen, hebben Mijn werk en
   Inbox geen toetsen, zijn celvensters niet met het toetsenbord te bedienen, is er geen "?"-overzicht en geen
   skip-link. *Raakt:* MW-10, IB-1, BO-6, BO-11, NAV-3, NAV-10, FU-3, FU-4.

6. **Geen eenduidige bron per begrip (tellingen, gelezen, gedeeld).** Hetzelfde begrip wordt op twee plekken anders
   berekend: "te laat" in strook en vak, in groepskop en groepsvoet; "gelezen" in de Inbox los van "gezien" op het
   bord (met mails als gevolg); "gedeeld" als twee lijsten met een andere inhoud; bel, Inbox, Updates op jouw werk en
   terugblik met elk een eigen telling. *Raakt:* MW-15, IB-3, IB-4, IB-8, BO-14, NT-4, NAV-8.

7. **Staten worden niet per scherm ontworpen en UI-voorkeuren pas na het laden toegepast.** Lege staten tonen nullen
   of verwijzen naar velden die er niet zijn, laadbeelden hebben niet de hoogte van de inhoud (pagina's), voorkeuren
   uit localStorage verspringen na hydration (zijbalk, gekozen lijst in Notities), Ctrl+K toont een valse lege staat,
   en de Inbox heeft geen foutstaat. *Raakt:* MW-14, IB-10, IB-16, PB-1, NT-9, NT-16, NAV-6, NAV-9, NC-10, FU-7.

8. **Mobiel is een verkleinde desktop.** Geen maat voor tikdoelen, geen onderbalk of duimzone, geen veeggebaren,
   geen eigen weergave voor borden en lijsten; teksten verwijzen naar slepen, hover en Ctrl+K. *Raakt:* MOB-1 tot en
   met MOB-8, MOB-13, IB-15, MW-13.

## 7. Bijlage: screenshots

Alle bestanden staan in [`docs/ux-audit/`](ux-audit/). Desktop is 1440 x 900, mobiel 390 x 844.

| Bestand | Wat het laat zien |
|---|---|
| [mijn-werk-desktop.png](ux-audit/mijn-werk-desktop.png) | Mijn werk bij openen: kop, strook, twee tabrijen, lege Mijn dag; Vandaag onder de vouw (MW-5, M3) |
| [deadline-verspringt.png](ux-audit/deadline-verspringt.png) | Deadlines op verschillende x-posities, met hulplijnen (4.1, MW-4) |
| [nieuwe-taak-zonder-datum.png](ux-audit/nieuwe-taak-zonder-datum.png) | Nieuwe en vastgelegde to-do's in "Zonder datum" (4.2, MW-1, MW-7) |
| [terugblik.png](ux-audit/terugblik.png) | Terugblik na afwezigheid met "Op Mijn dag zetten" (wat al goed is) |
| [nieuwe-collega-eerste-todo.png](ux-audit/nieuwe-collega-eerste-todo.png) | Eerste to-do van de nieuwe collega in een dicht "Zonder datum 1" (M6, NC-10) |
| [inbox-focus-kwijt.png](ux-audit/inbox-focus-kwijt.png) | Inbox direct na "gelezen": focus en plek kwijt (IB-2, M4) |
| [inbox-gezien-maar-ongelezen.png](ux-audit/inbox-gezien-maar-ongelezen.png) | Update gelezen op het bord ("Gezien door Sanne"), bel nog op 10 (IB-3) |
| [bord-nieuw-item-weggefilterd.png](ux-audit/bord-nieuw-item-weggefilterd.png) | Nieuw item verdwijnt bij "Mijn items" (BO-1) |
| [bord-ctrlz-verkeerde-stap.png](ux-audit/bord-ctrlz-verkeerde-stap.png) | Ctrl+Z na een statuswijziging zet een eerder verwijderd item terug (BO-2) |
| [bord-geplaatst-item.png](ux-audit/bord-geplaatst-item.png) | Item van een ander bord als samengevoegde rij (BO-12) |
| [pagina-laden.png](ux-audit/pagina-laden.png) | Merk & strategie tijdens het laden: voet staat al onder het laadbeeld (PB-1) |
| [pagina-geladen.png](ux-audit/pagina-geladen.png) | Dezelfde pagina geladen: alles eronder is omlaag geschoven (PB-1) |
| [slash-menu-dubbel-bord.png](ux-audit/slash-menu-dubbel-bord.png) | Slash-menu met herhaalde "Bord"-regels (PB-5) |
| [notities-gedeeld.png](ux-audit/notities-gedeeld.png) | "Gedeeld" in Notities, met eigen gedeelde notitie ertussen (NT-4, NT-5, M7) |
| [nieuwe-collega-notitielijsten.png](ux-audit/nieuwe-collega-notitielijsten.png) | Marketinglijsten bij de nieuwe collega (4.4, NC-1, NT-3) |
| [zijbalk-sanne.png](ux-audit/zijbalk-sanne.png) | Volledige zijbalk van Sanne: teams twee keer, "Gedeeld met mij" onderaan (4.3, NAV-1, M7) |
| [zijbalk-nieuwe-collega.png](ux-audit/zijbalk-nieuwe-collega.png) | Borden zonder teamkop, team met "Nog geen pagina's" (NAV-2, NC-2) |
| [ctrlk-huidig-bord-laatst.png](ux-audit/ctrlk-huidig-bord-laatst.png) | Ctrl+K op Campagneplanning: dat bord staat als laatste (NAV-4, BO-10) |
| [mijn-werk-mobiel.png](ux-audit/mijn-werk-mobiel.png) | Mijn werk op 390 px (MOB-4, MOB-7, MOB-11) |
| [bord-mobiel.png](ux-audit/bord-mobiel.png) | Bord op 390 px met afgekapte namen en bordtitel (MOB-3, BO-15) |
