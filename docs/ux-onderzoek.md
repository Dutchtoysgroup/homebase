# UX-onderzoek: wat andere apps goed doen, waar ze tekortschieten en wat Homebase beter kan

Stand: 19 december 2026 (tweede controleronde verwerkt).

## Doel

Homebase vervangt Monday.com voor de teams en stagiairs van EXIT Toys. De noordster is: **"Homebase denkt een stap
vooruit: nooit zoeken, nooit onthouden, nooit twijfelen wat nu."** De principes daaronder:

1. Vastleggen kost nul moeite.
2. De app kent je context.
3. Rust boven volledigheid.
4. Alles direct en terug te draaien (geen "weet je het zeker", wel ongedaan maken).
5. Sneller voor wie dat wil (sneltoetsen).
6. Pixel-strak.

Dit onderzoek kijkt per vraagstuk hoe vergelijkbare apps het oplossen, waar ze aantoonbaar tekortschieten, en wat
daaruit volgt voor een **eigen** oplossing in Homebase. Die oplossing is toegespitst op een Nederlands team van
ongeveer 20 tot 60 mensen, van wie de meesten net van Monday komen en een deel stagiair is. Het doel is niet om
een andere app na te bouwen, maar om de kandidaten voor de vlaggenschepen van Homebase scherp te krijgen.

## Aanpak

- **Apps.** Per vraagstuk vijf tot zeven apps: Monday.com (altijd, als referentie voor overstappers), Linear,
  Notion, Todoist, TickTick, Things 3, Superhuman, Raycast, Arc, Slack, GitHub, Airtable, Smartsheet, Obsidian,
  Roam Research, Craft, Coda (inmiddels Superhuman Docs), Apple Notes, Google Drive, Microsoft Loop/OneNote,
  Sunsama, Akiflow en Gmail, plus de grenzen van een PWA op iOS.
- **Alleen zoekresultaten.** Directe paginatoegang (pagina's openen en volledig lezen) was in deze omgeving
  geblokkeerd. Alles steunt op zoekopdrachten en de samenvattingen in de zoekresultaten: eerst gewoon zoeken, en
  uitgebreid zoeken als de resultaten dun, verouderd of naast het onderwerp waren. Er is gezocht in officiële docs
  en helpcentra, changelogs, reviews en forums met klachten.
- **Feitencontrole per vraagstuk.** Na het onderzoek is per vraagstuk een aparte controle gedaan op de claims waar
  de conclusies het zwaarst op leunen. Uitkomsten:
  - **bevestigd**: staat zo in de tekst hieronder;
  - **onjuist**: weggelaten of gecorrigeerd (dat staat er dan bij);
  - **niet te bevestigen**: alleen gehouden als het ertoe doet, en dan gemarkeerd met "(niet bevestigd)";
  - **gemist**: punten die de controle vond en het onderzoek niet, verwerkt waar ze relevant zijn.
- **Belangrijk voorbehoud.** Bij vijf van de negen vraagstukken (command bar, borden, pagina's, zijbalk en de
  dwarsdoorsnede gedrag) en deels bij inbox, notities en mobiel was het gedeelde zoekbudget van de eerste
  controleronde op voordat de controle kon draaien. Daar stonden veel claims op "niet bevestigd", niet omdat er
  tegenbewijs was, maar omdat ze niet waren nagekeken. De tweede controleronde hieronder heeft het grootste deel
  daarvan alsnog nagekeken.
- **Tweede controleronde (19 december 2026).** Een vervolgronde heeft 103 claims uit de hoofdstukken 2 tot en met 10
  nagekeken: vooral wat op "niet bevestigd" stond of onder "Nog te controleren". Ook deze ronde werkte alleen met
  zoekopdrachten (WebSearch); pagina's openen was weer geblokkeerd. Uitkomst:
  - **70 bevestigd**: "(niet bevestigd)" is weggehaald, de bron staat bij het hoofdstuk, en de claim is uit "Nog te
    controleren" gehaald. Waar de bron een nuance gaf, staat die er nu bij;
  - **10 onjuist**: gecorrigeerd, met bron, en ook de conclusies en ideeën die erop leunden zijn aangepast;
  - **23 niet te bevestigen**: staan er nog zoals ze stonden.

  De correcties die een conclusie veranderden: Monday laat nieuwe items in een gefilterde weergave niet meer zomaar
  verdwijnen (hoofdstuk 5); celinhoud is bij Monday 7 dagen terug te draaien via het activiteitenlog (hoofdstuk 5 en
  10); Monday heeft wel gedeelde documenten (workdocs, hoofdstuk 7); Superhuman veegt standaard links voor Klaar,
  andersom dan Homebase voorstelt (hoofdstuk 9); en "if no reply" is bij Superhuman echt de standaard (hoofdstuk 3).

  Wat dan nog openstaat, staat in elk hoofdstuk onder "Nog te controleren". Controleer dat voordat het in een
  ontwerpbesluit of naar buiten gaat.
- **Wat Homebase al heeft.** Bij een paar vraagstukken bleek Homebase al een deel van de voorstellen te hebben
  (bulkbalk met ongedaan maken, Ctrl+Z op borden, `revert_activity`, slimme lijsten, push). Dat is per hoofdstuk
  genoemd, zodat de ideeën voortbouwen op wat er is.
- **Bronnen.** Per hoofdstuk staan de bronnen genummerd onderaan; in de tekst verwijzen voetnoten [1], [2] daarnaar.
  Er staan alleen adressen in die in de zoekresultaten voorkwamen.

## Samenvatting: de kernlessen

1. **Context via de plek eerst, tekens als aanvulling.** De apps die vastleggen het beste doen, leiden de
   bestemming af uit waar je typt (Monday onder een groep, Linear in een project). Tekens als `#` en `@` in de zin
   zijn een versnelling daarbovenop, geen vervanging.
2. **Wat herkend wordt, moet zichtbaar en per stuk terug te draaien zijn.** Todoist en TickTick maken een herkend
   woord met één klik weer gewone tekst. Wie dat niet heeft, laat gebruikers kiezen tussen "altijd herkennen" en
   "nooit herkennen", en dan zetten mensen het uit.
3. **Monday heeft zelf inmiddels een knop "New item" in Mijn werk.** Het verschil voor Homebase zit dus niet in "een
   item maken zonder bord te openen", maar in vastleggen vanaf elke plek met één sneltoets en in gewone Nederlandse
   taal.
4. **Te laat hoort nooit dicht.** Monday klapte de te-laat-groep in Mijn werk standaard in en teams misten werk.
   Te laat staat altijd open, klein, met één actie voor alles en ongedaan maken.
5. **"Later" werkt alleen met een moment én een voorwaarde.** Linear laat een gesnoozed item terugkomen zodra er
   nieuwe activiteit is, Superhuman als niemand antwoordt. Een bewaarplek zonder moment van terugkomen wordt een
   plek om te vergeten.
6. **Klaar is niet weg.** Afhandelen kan zonder bevestiging omdat het afgehandelde terug te vinden is (Superhuman,
   GitHub). Bevestigingsvragen zijn een symptoom van ontbrekend ongedaan maken.
7. **Ongedaan maken in twee lagen.** Een melding met Ongedaan maken voor het moment zelf, en een geschiedenis voor
   later. Die moet ook celwaarden en bulkwijzigingen dekken, en eerlijk zijn als een collega intussen iets heeft
   veranderd.
8. **Een selectie moet altijd zichtbaar zijn.** Bij Monday werd een celbewerking stilletjes op alle geselecteerde
   items toegepast. Bulk moet zich als bulk aankondigen ("wordt toegepast op 12 items").
9. **Sneltoetsen leer je in context, niet uit een lijst.** De toets staat naast de actie (in het commandomenu en de
   tooltip), een tip volgt na een muisactie, nooit in een tekstveld en nooit verplicht. Coaching per persoon, zoals
   Superhuman deed, schaalt niet naar stagiairs.
10. **Groepeer per onderwerp, niet per gebeurtenis.** Eén regel per item in de inbox, één verzamellijst voor wat
    van jou is. Monday groepeert niet en krijgt daar de meeste klachten over.
11. **Stil verbergen breekt vertrouwen.** Monday's grens van 1000 items in Mijn werk en verdwijnende items maken
    gebruikers achterdochtig. Opruimen mag, maar altijd met een teller en een "toon"-link.
12. **Lidmaatschap bepaalt de zijbalk, en wie in één team zit, krijgt geen extra niveau.** De wisseldropdown voor
    werkruimtes in Monday levert al jaren klachten op; Linear en Notion tonen standaard alleen je eigen teams.

---

## 1. Vastleggen zonder moeite (snelle invoer met natuurlijke taal)

**Het vraagstuk.** Hoe haal je uit één regel ("Sven bellen vrijdag #Campagneplanning @Nikki") de datum, het bord
en de persoon? Hoe laat je zien wat herkend is en hoe draai je dat terug? Hoe neemt de invoer de context van de
huidige plek over, en hoe ga je om met Nederlandse datumwoorden en met wat misgaat?

**Wat Homebase al heeft.** `src/lib/notes-model.ts` heeft `parseQuickAdd` (vandaag, morgen, overmorgen, volgende
week, weekdagen, 3-12, prioriteit met `!hoog`) en `parseQuickLabels` (`#woord` wordt een label). Korte weekdagen
("do", "ma", "za") worden alleen herkend na "op". Een gedeelde parser voor borden en personen bestaat nog niet.
Let op: `#` betekent in Notities nu "label", terwijl het vraagstuk `#` als "bord" gebruikt.

| App | Goed | Tekort |
|---|---|---|
| Things 3 (Quick Entry) | Quick Entry opent overal op de Mac met Ctrl+Spatie; de variant met Autofill zet een link naar de pagina, mail of het bestand waar je naar kijkt in de notitie [1]. Natuurlijke taal in de datumvelden [2]. | Haalt geen datum, project of tag uit de titelregel; natuurlijke taal werkt alleen in de datumkiezers [2][3]. **Geen Nederlands**: de ondersteunde talen zijn Engels, Duits, Frans, Italiaans, Spaans, Russisch, Chinees en Japans [2]. Via het URL-schema moeten datums in het Engels [4]. Voor één persoon, Apple-only, niemand om aan toe te wijzen. |
| Todoist (Quick Add) | Eén regel met vaste tekens: `#` project, `@` label, `+` persoon, `p1`-`p4`, `!` herinnering, datum in gewone taal [5]. Herkende woorden worden gemarkeerd; klikken of direct Backspace maakt ze weer gewone tekst [6]. De Nederlandse help kent "morgen"/"mor", "volgende week" (standaard de volgende maandag, instelbaar), "volgend weekend" en "mor ochtend" [7]. | Toewijzen met `+` kan alleen in een gedeeld project dat je eerst met `#` aanwijst, en maar één persoon per taak [5]. Woorden in titels worden onbedoeld datums ("Create monthly report") [6]; "Finish mon…" wordt al tijdens het typen maandag [8]. Projectnamen met spaties vragen aanhalingstekens, en een typfout na `#` zou stilletjes een project maken [9] (niet bevestigd in de officiële help). Herkenning uitzetten is alles of niets [6]. |
| Linear (C) | C opent overal een venster om een issue te maken; in een projectweergave komt het issue in dat project [10][11]. "Create more" houdt het venster open en neemt labels en project mee [12]. Concepten blijven bewaard, en vooringevulde URL's maken vastleggen vanaf andere plekken mogelijk [10][13]. | In de titel wordt niets ontleed; alles via knoppen of sneltoetsen. Dat "Create more" vandaag nog precies labels en project meeneemt, komt uit een changelog van 2021 (niet bevestigd voor nu). Dat de + boven een bordkolom het issue in die kolom zet, is niet bevestigd. Het model (team, cycle, issue) past slecht bij het item/groep-denken van Monday. |
| TickTick (Smart Recognition) | Datum en tijd worden herkend bij typen en spreken; je kiest zelf of de datumtekst uit de titel verdwijnt [14]. Een dubbelzinnige tijd wordt altijd het eerstvolgende geldige moment [14]. Een blauw gemarkeerd woord maak je met een tik weer gewone tekst [15]. | Lijst en tag zijn twee tekens (`^` en `#`) [16]; dat moet je leren. TickTick zet tags inmiddels ook via een icoon, omdat `#` op mobiel onhandig is [24]. Een teken om een persoon toe te wijzen is niet gevonden. |
| Raycast | De Apple Reminders-extensie ontleedt een vrije zin met AI in tekst, datum, herhaling, lijst en prioriteit, en kent een instelling voor dag/maand of maand/dag [17]. Er bestaat een Monday-extensie voor snel toevoegen, wat de vraag laat zien [18]. | Elke extensie werkt anders; geen vaste syntaxis. AI-ontleding is minder voorspelbaar dan regels. De Monday-extensie zet items alleen op een vooraf ingesteld bord [18]. |
| Monday.com | Toevoegen is bekend: de rij "+ Item toevoegen" onder elke groep zet het item in de juiste groep; Shift+Enter maakt direct het volgende item. Mijn werk heeft nu een knop "New item" waarin je naam, bord, groep en datum kiest [22]. | Geen natuurlijke taal: datum, persoon en status vul je per kolom in. Geen sneltoets om vanaf elke plek een item te maken; gebruikers noemen het "by far the most valuable keyboard shortcut" [19][20][23]. De toevoegrij staat onderaan de groep; in lange groepen moet je scrollen [21]. Extensies en apps vullen de gaten. |

### Patronen

- **Twee scholen.** Todoist en TickTick ontleden de titelregel met tekens; Things, Linear en Monday ontleden niets
  en werken met knoppen, sneltoetsen of kolommen. Alleen de eerste school geeft "één regel, klaar". De tweede is
  voorspelbaarder maar kost meer handelingen.
- **Context via de plek wint.** Monday (rij onder de groep), Linear (C in een project) en Things (link naar de
  bron) doen dit het beste. Ontleden in de titel is een aanvulling.
- **Per herkenning terugdraaien zonder dialoog is de norm.** Todoist en TickTick doen het allebei [6][15]. Daarnaast
  bestaan alleen grove vangnetten: herkenning helemaal uit, of achteraf de datum wissen.
- **Datumwoorden in titels zijn de grootste foutbron** ("monthly report", "mon…"). Wie dat beperkt, gebruikt vaste
  regels (TickTick: eerstvolgend geldig moment) en een instelbaar datumformaat (Raycast: dag/maand). Homebase doet
  hetzelfde al door korte weekdagen alleen na "op" te herkennen.
- **Namen met spaties en onbekende namen na `#`** leiden tot aanhalingstekens, gemiste namen of stilletjes nieuwe
  projecten. Een keuzelijst bij `#` of `@` voorkomt het grootste deel daarvan.
- **Een persoon herkennen is ook een rechtenvraag**, niet alleen een taalvraag (Todoist `+` alleen in een gedeeld
  project).
- **Snel een reeks vastleggen** (Shift+Enter, "Create more") is overal; het risico zit in eigenschappen die
  ongemerkt meegaan naar het volgende item.
- **Bijgesteld na de controle.** Monday-gebruikers vroegen jaren om items direct in Mijn werk; dat is er nu, via een
  venster met expliciete keuze van bord en groep [22]. Een "create item"-dialoog is ook als SDK-methode voor apps
  beschikbaar [25]. Het verschil voor Homebase zit vooral in natuurlijke taal en vastleggen vanaf elke plek.

### Betere oplossing voor Homebase

**1. Eén invoerregel met chips en een zichtbare "zo begrijp ik het"-regel.** Herkende stukken (datum, bord en groep,
persoon, prioriteit) worden tijdens het typen een gekleurde chip. Daaronder staat één rustige zin: "Sven bellen ·
vr 20 dec · Campagneplanning › Deze week · Nikki". Klik op een chip, of Backspace direct erna, maakt hem weer
gewone tekst, alleen voor dit item. Na Enter: "Toegevoegd aan … · Ongedaan maken · Openen" (Ctrl+Z werkt ook).
Eén parser voor Notities, Mijn werk en borden: `parseQuickAdd` uitbreiden in plaats van opnieuw bouwen.
Het eigen van Homebase: de bestemming staat vóór Enter in gewone taal in beeld, iets wat Todoist en TickTick niet
doen, en er is een vangnet achteraf.
- Principe: 4 en 1.
- Risico voor Monday-overstappers: chips die "vanzelf" ontstaan voelen als magie of als fout. Elke chip moet ook
  gewoon via de kolom aan te passen zijn, en een regel zonder herkenning werkt precies zoals in Monday: titel,
  Enter, klaar.

**2. De plek bepaalt de standaardwaarden, tokens overschrijven die zichtbaar.** Onder een groep staan bord en groep
al vast (grijze chip). In Mijn werk ben jij de standaardpersoon, en in de dagkolom is "vandaag" de standaarddatum.
Op een pagina krijgt het nieuwe item een link terug naar die pagina. Een `#bord` in de zin vervangt de contextchip
met een korte animatie. Een stand "Meer toevoegen" (zoals Shift+Enter) houdt de context vast, maar nooit persoon of
datum van het vorige item tenzij die uit de context kwamen.
- Principe: 2 en 3.
- Risico: wie gewend is eerst bord en groep te openen, schrikt als een item "ergens" terechtkomt. De bestemming moet
  altijd zichtbaar zijn vóór Enter en met één klik te openen zijn erna.

**3. Vaste, Nederlandse en voorspelbare afspraken, met een keuzelijst in plaats van vrije tekst.**
- `@` is een persoon (sluit aan bij @-vermelden in Monday-updates). Meerdere `@`-namen worden meerdere
  toegewezenen; Homebase-borden kennen dat, Todoist niet [5].
- Voor bord of groep één teken dat niet botst met de `#`-labels in Notities. Kies bewust: óf `#` voor bord op borden
  en in Mijn werk en `#` voor labels in Notities met een tooltip die het verschil uitlegt, óf een ander teken voor
  bord.
- Bij `#` of `@` opent een keuzelijst met fuzzy zoeken op namen met spaties; een keuze wordt één ondeelbare chip.
  Een onbekende `#naam` blijft tekst en maakt nooit stilletjes een bord aan. Escape, of een spatie direct na het
  teken, houdt het teken als tekst ("#1 prio", "mail @ info").
- Datums alleen uit een witte lijst met Nederlandse woorden (vandaag, morgen, overmorgen, volgende week, weekdagen,
  "eind van de week", 20 dec, 20-12 als dag-maand). Korte en dubbelzinnige woorden (do, ma, za, "mei" midden in een
  zin) alleen met "op" of aan het eind. chrono-node heeft een nl-locale, maar welke woorden die dekt, is niet
  getest.
- Een persoon zonder toegang tot het bord krijgt een oranje chip "Nikki toegang geven?" in plaats van een fout.
- Principe: 6 en 1.
- Risico: Monday heeft geen tekens om te leren, en `#` dat in Notities iets anders betekent dan op een bord kan
  verwarren. Houd het bij twee of drie tekens, toon ze als hint in de lege invoer, en laat alles ook zonder tekens
  werken.

**4. Vastleggen vanaf elke plek met één sneltoets, plus een globale sneltoets in de desktop-app.** In de web-app
opent Q (of C) overal hetzelfde venster met de context van de huidige plek. In de Windows- en macOS-app een
systeembrede, aanpasbare sneltoets die het venster ook opent als Homebase op de achtergrond draait (uitbreiding van
`window.homebaseDesktop` en `desktop/src`). Op mobiel een vaste +knop met dezelfde invoerregel. Meerdere regels
plakken levert een voorstel op om losse items te maken, met één ongedaan maken voor de reeks.
- Principe: 5 en 1.
- Risico: een systeembrede sneltoets kan botsen met Teams of invoermethoden. Standaard uit met een uitnodiging in de
  onboarding, of aanpasbaar; een zichtbare knop "+ Nieuw" blijft.

**5. Herkenning die leert, maar rustig blijft.** Onthoud per gebruiker welke herkenningen vaak worden teruggedraaid
("maandag" in "maandagactie") en bied bij de tweede keer één regel aan: "Woord 'maandag' niet meer als datum
herkennen?". Borden en personen in de keuzelijst op recent en op team. Geen AI-ontleding als standaard; hooguit een
knop "Maak hier items van" voor geplakte notulen, met voorbeeld vooraf en één keer ongedaan maken.
- Principe: 3 en 2.
- Risico: gedrag dat onzichtbaar verandert, voelt onbetrouwbaar. Elke aangeleerde uitzondering staat zichtbaar en
  terug te draaien in de instellingen ("Woorden die ik niet als datum wil").

### Nog te controleren

- Of Microsoft To Do en Trello (veel gebruikt in een Microsoft 365-omgeving) dezelfde foutbron hebben en of daar
  uitzetten per gebruiker kan; dit is niet onderzocht.
- Of Monday sinds "New item" in Mijn werk ook een eigen snelle invoer met natuurlijke taal heeft.

### Bronnen

1. https://culturedcode.com/things/support/articles/2249437/
2. https://culturedcode.com/things/support/articles/9780167/
3. https://www.macstories.net/ios/things-automation-building-a-natural-language-parser-in-workflow/
4. https://culturedcode.com/things/help/url-scheme
5. https://www.todoist.com/help/articles/use-task-quick-add-in-todoist-va4Lhpzz
6. https://todoist.com/help/articles/205989121
7. https://www.todoist.com/nl/help/articles/introduction-to-dates-and-time-q7VobO
8. https://www.dandywithlens.com/dates-in-todoist/
9. https://www.usecarly.com/blog/how-to-use-natural-language-in-todoist/
10. https://linear.app/docs/creating-issues
11. https://linear.app/docs/projects
12. https://linear.app/changelog/2021-03-10-new-issue-creation-ui
13. https://linear.app/docs/create-new-issue-urls
14. https://help.ticktick.com/articles/7081924556310446080
15. https://blog.ticktick.com/2020/12/08/20-lesser-known-ticktick-features/
16. https://curtismchale.ca/2020/08/10/ticktick-quick-add-syntax
17. https://www.raycast.com/raycast/apple-reminders
18. https://www.raycast.com/freak4pc/monday-com.md
19. https://community.monday.com/t/shocked-no-shortcut-to-create-task/58510
20. https://community.monday.com/t/quick-add-for-items/28316
21. https://community.monday.com/t/move-add-item-to-the-top-of-a-group/50862
22. https://support.monday.com/hc/en-us/articles/360019300579
23. https://support.monday.com/hc/en-us/articles/115005339905-monday-com-Shortcuts
24. https://blog.ticktick.com/2018/05/18/newtagging/
25. https://developer.monday.com/apps/changelog/new-create-item-dialog-sdk-method

---

## 2. Dagcockpit en triage ("begin mijn dag en weet wat er moet")

**Het vraagstuk.** Hoe ziet iemand binnen 10 seconden wat vandaag telt? Wat doe je met werk dat te laat is of geen
datum heeft (plannen, parkeren of weg)? Welke groepen staan open of dicht, hoe voorkom je een eindeloze lijst, en
hoe combineer je eigen to-do's met toegewezen bord-items?

| App | Goed | Tekort |
|---|---|---|
| Things 3 | Scheidt "wanneer begin ik" (When) van "wanneer moet het af" (deadline). Taken met een toekomstige startdatum wachten in Upcoming en komen op die dag vanzelf in Today [1]. Someday is een echte parkeerplek: wat daar staat, komt niet in Anytime of Upcoming [1]. Geen rode te-laat-badge op gewone taken; alleen een deadline wordt rood [2] (alleen uit een gastblog). | Geen samenwerking, geen toewijzen; toegewezen teamwerk kan er nooit in [5]. Onafgemaakte taken blijven stil in Today staan: er is geen triagemoment, en Today loopt vol zonder signaal. Het advies om Today op 3 tot 7 items te houden komt uit een gids van derden, niet uit Things zelf. Things 3.23 (augustus 2026) heeft herhalende to-do's herzien [4]; hoe die zich nu in Today gedragen, is niet bevestigd. |
| Todoist | Today zet "Overdue" apart bovenaan met één knop Reschedule voor alles [6]. Een filter op toegewezen persoon toont teamwerk naast eigen taken [9]. | In filter- en labelweergaven verschijnt Reschedule alleen bij groeperen op datum [6]. Te laat is normaal: zo'n 70% van de actieve gebruikers had minstens één te-late taak (cijfer van Doist zelf, 2016) [7]. Todoists eigen blog raadt "to-do list bankruptcy" aan als uitweg [8]: er is geen goede parkeerplek. Toegewezen werk zie je alleen met de juiste filter. |
| Linear (My Issues, Triage, Snooze) | My Issues groepeert standaard op "Focus": eerst urgent, dan SLA, dan werk waarop anderen wachten; binnen een groep eerst prioriteit en gestart vóór niet-gestart [10]. Triage met sneltoetsen [11]. Snooze verbergt een item tot een moment, en vervalt eerder bij nieuwe activiteit [12]. Naast snooze bestaan herinneringen die een item niet verbergen. | Focus leunt op prioriteit als verplicht veld; dat geldt niet vanzelf voor Homebase-borden. Triage-regels en roulerende triage zitten alleen in Business en Enterprise, en de rotatie kijkt niet naar werklast [11]. Een "wat moet vandaag af"-beeld moet je zelf als filter bouwen. Jargon (cycles, SLA's) voor een marketingteam. |
| Monday (Mijn werk) | Vaste datumgroepen: Past dates, Today, This week, Next week, Later, Without a date [13]. Items zonder datum vallen niet weg. Dit is het mentale model van de overstappers. | Na een update klapte de te-laat-groep standaard in en meerdere teams misten taken [15]. Grens van 1000 items en 50 borden; subitems tellen niet apart mee, en bij de grens volgt een pop-up [14]. Boven die grens meldt een gebruiker dat juist te laat verdwijnt en "Later" overblijft [16]. Items zonder datum zijn niet te verbergen, alleen via hele borden [14]. Groepen zijn niet aan te passen [18]. Een item met meerdere verantwoordelijken verscheen bij een gebruiker pas toen het te laat was [19]. Geen parkeer- of snooze-actie. Een item staat alleen in Mijn werk als het in de laatste 4 maanden is bijgewerkt; een kleine wijziging haalt het terug. Gecorrigeerd na de tweede controle: dat staat niet alleen in communityberichten [17], maar ook in Monday's eigen help [14]. |
| Sunsama | Vast ritueel: terugkijken op gisteren ("Finished" en "Didn't get to"), beslissen over wat bleef liggen, plannen [20]. Een taak die meer dan vier dagen achter elkaar is doorgeschoven, wordt automatisch gearchiveerd; de drempel is in te stellen of uit te zetten, en terughalen kan door een dag te kiezen [21]. | Het ritueel kost volgens één vaste gebruiker 10 tot 20 minuten; de officiële help noemt nu 2 tot 4 minuten met de AI-planningsagent [20]. Een werklastwaarschuwing noemen reviews [22], de officiële tekst niet (niet bevestigd). Geen echte taakbeheerder; duur. |
| Akiflow | Eén inbox voor taken uit mail, Slack, Teams, Linear en meer; vanuit daar naar de agenda slepen [23]. | Plant niet zelf in. Een reviewer meldt dat koppelingen met Slack en ClickUp maar één kant op werken [24]: werk zit als kopie buiten het bord. |

### Patronen

- **Twee soorten datum.** De goede apps scheiden "wanneer pak ik het op" van "wanneer moet het af". Daardoor blijft
  Vandaag kort.
- **Te laat apart bovenaan, met één actie voor allemaal** (Todoist Reschedule, Sunsama "Didn't get to"). Monday laat
  zien wat er gebeurt als die groep dichtklapt.
- **Een echte parkeerplek** (Things Someday, Sunsama backlog, Linear snooze). Monday heeft die niet, dus daar is de
  datum op het gedeelde bord aanpassen de enige "triage".
- **Opruimen automatisch maar terug te draaien** (Sunsama, met instelbare drempel). Stil verbergen zonder spoor
  (Monday: grens van 1000 items, en items die na 4 maanden zonder wijziging uit Mijn werk vallen) zorgt voor
  wantrouwen.
- **Begrenzen met een signaal**, niet alles tonen. Te veel te-late items leidt tot vermijden van de app [8].
- **Volgorde op relevantie** (Linear: wat anderen ophoudt eerst) in plaats van alleen datum.
- **Eigen en toegewezen werk samenvoegen lukt zelden goed**: Things kent alleen eigen taken, Monday alleen bord-items,
  Todoist vraagt een filter, Akiflow werkt met kopieën.
- **Triage moet in seconden kunnen.** Een ritueel van een kwartier past niet; voorstellen doen (Sunsama's agent) of
  sneltoetsen (Linear) wel.

### Betere oplossing voor Homebase

**1. Vandaag in drie lagen, met te laat altijd open.** Bovenaan een compacte strook "Te laat (n)", standaard open en
niet in te klappen, met één knop "Alles naar vandaag / morgen / kies dag" en daarna een melding met Ongedaan maken.
Daaronder "Vandaag" met een zachte grens: boven ongeveer 7 items zegt de kop rustig "12 voor vandaag, dat is veel"
en stelt voor de rest naar morgen te zetten. Daaronder "Binnenkort" (deze en volgende week), ingeklapt met teller;
"Zonder datum" en "Ooit" onderaan, ook ingeklapt met teller.
- Principe: 3 (en 4).
- Risico: Monday-gebruikers verwachten zes zichtbare groepen. Gebruik dezelfde groepsnamen in het Nederlands, toon
  altijd de tellers, en bied "Alle datumgroepen tonen" dat per persoon onthouden wordt.

**2. Ochtendtriage in toetsen, niet als ritueel.** "Even doorlopen" (knop en sneltoets) toont alleen te-late items en
wat sinds gisteren nieuw aan jou is toegewezen, één voor één. Per item: V (vandaag), M (morgen), D (kies dag),
P (parkeren tot een datum of tot er iets gebeurt op het item) of W (weg: bij een eigen to-do afronden of
verwijderen, bij een bord-item "niet meer van mij" met een melding aan de eigenaar). Elke actie met Ongedaan maken.
In 20 tot 30 seconden klaar, nooit verplicht. Een alternatief om te testen: Homebase doet een voorstel ("zo zou ik
je dag indelen") dat je met één toets aanneemt, naar het voorbeeld van Sunsama's planningsagent.
- Principe: 5 (en 4).
- Risico: "triage" en "parkeren" bestaan niet in Monday; mensen zijn bang dat het bord verandert. Zeg bij elke knop
  wat er wel en niet op het bord gebeurt ("Op het bord verandert niets", zoals Homebase al doet bij "To-do voor
  mezelf"). Linear laat zien dat een herinnering die niets verbergt een veiliger eerste stap kan zijn dan parkeren.

**3. Een eigen plandag naast de deadline van het bord.** Bij een bord-item zet je "Ik pak dit op [dag]", alleen voor
jou zichtbaar; de bordatum verandert niet. Mijn werk sorteert op die plandag en toont de deadline als klein label
("deadline vr", rood als hij vandaag of voorbij is). Zonder plandag verschijnt het item een paar werkdagen voor de
deadline in "Binnenkort" met de vraag "Wanneer pak je dit op?".
- Principe: 2 (en 1).
- Risico: twee datums kunnen verwarren. De deadline van het bord blijft leidend en zichtbaar; de plandag is visueel
  ondergeschikt en heet nooit "datum".

**4. Opruimen met een spoor.** Een eigen to-do die vier keer is doorgeschoven, krijgt de vraag "Steeds
doorgeschoven. Parkeren in Ooit?" met één klik en ongedaan maken; de drempel is in te stellen of uit te zetten.
Bord-items worden nooit stil verborgen; wat niet getoond wordt, staat onderaan als "8 items van afgesloten borden
verborgen, toon".
- Principe: 3 (en 4).
- Risico: verdwijnende items kennen overstappers als bug. Opruimen alleen bij eigen to-do's, altijd met teller en
  "toon".

**5. Binnen Vandaag eerst wat anderen ophoudt.** Volgorde: (1) items waarop een collega wacht (je wordt genoemd in
een update, het item staat op een status als "wacht op" met jou als persoon, of jouw subitem blokkeert iemand),
(2) werk dat al loopt, (3) de rest op deadline. Een klein reden-label ("Sanne wacht hierop"). Handmatig slepen gaat
altijd voor en blijft de rest van de dag staan. Homebase-borden hebben geen verplichte prioriteit, dus de volgorde
leunt op signalen die er wel zijn (vermeldingen, status, subitems).
- Principe: 2.
- Risico: een volgorde die verschuift, voelt onvoorspelbaar. Toon altijd de reden, verschuif nooit iets terwijl de
  pagina open staat, en bied "Op bord" en "Op datum" als vertrouwde weergaven.

### Nog te controleren

- Of Monday de ingeklapte te-laat-groep heeft teruggedraaid of instelbaar gemaakt, en of de nieuwe My Work-layout
  de groepen anders behandelt.
- Wat Linears "Priority inbox" (changelog 3 september 2026) precies doet.
- Microsoft To Do (Mijn dag, met suggesties uit gisteren) en Asana My Tasks (recent toegewezen, eigen plandatum)
  zijn niet onderzocht, terwijl ze voor een team in Microsoft 365 dichter bij huis liggen.

### Bronnen

1. https://culturedcode.com/things/support/articles/4001304/
2. https://www.goodreads.com/author_blog_posts/20068967-guest-post-using-things-3-apps-for-1mtd-and-myn-by-charles-olsen
3. https://culturedcode.com/things/guide/
4. https://culturedcode.com/things/blog/2026/08/repeating-to-dos-refined/
5. https://www.capterra.com/p/119096/Things/
6. https://www.todoist.com/help/articles/plan-your-day-with-the-today-view-UVUXaiSs
7. https://www.fastcompany.com/3065714/todoists-ai-task-scheduler-could-help-you-procrastinate-less
8. https://www.todoist.com/it/inspiration/todo-list-bankruptcy
9. https://todoist.com/help/articles/manage-team-tasks-in-todoist-S99543QzY
10. https://linear.app/docs/my-issues
11. https://linear.app/docs/triage
12. https://linear.app/docs/snooze
13. https://support.monday.com/hc/en-us/articles/360019300579
14. https://support.monday.com/hc/en-us/articles/4413988748818-Troubleshoot-My-Work
15. https://community.monday.com/t/overdue-tasks-automatically-collapsed-in-my-work/82269
16. https://community.monday.com/t/my-work-prioritizes-later-category-instead-of-overdue-or-this-week-when-over-1000-items-limit/54646
17. https://community.monday.com/t/my-work-limitations-item-count-must-be-updated-in-the-last-4-months/92916
18. https://community.monday.com/t/add-groups-to-my-work-section-e-g-split-later-into-this-month-next-month-this-year-next-year-etc/84030
19. https://community.monday.com/t/my-work-task-not-showing-when-multiple-responsible-colleagues-until-overdue/82357
20. https://help.sunsama.com/docs/usage-guides/daily-planning
21. https://help.sunsama.com/docs/usage-guides/archive
22. https://www.asianefficiency.com/schedule-management/sunsama-review/
23. https://akiflow.com/universal-inbox
24. https://www.usecarly.com/blog/akiflow-review/

---

## 3. Inbox naar nul

**Het vraagstuk.** Hoe handel je meldingen snel af (klaar, later, openen), hoe groepeer je per item, hoe antwoord je
zonder de inbox te verlaten, wat gebeurt er na afhandelen, hoe voorkom je dat "later" "vergeten" wordt, en hoe leert
iemand de sneltoetsen?

| App | Goed | Tekort |
|---|---|---|
| Superhuman | Eén toets per beslissing: E = Klaar; wat klaar is, blijft vindbaar [1]. H = herinnering in gewone taal [2]. Een herinnering staat standaard op "if no reply" (komt terug als niemand antwoordt, vervalt bij een antwoord); met Tab kies je een andere voorwaarde, zoals "regardless" (komt altijd terug) [2]. Split Inbox met hoogstens zeven blokken [3]. Instant Reply stelt concepten voor die nooit vanzelf verstuurd worden [4]. | De leercurve is de vaakst genoemde klacht [6]. De werkwijze leunde op een coachingssessie van 30 minuten [5][7]; dat schaalt niet naar 20-60 mensen. Duur, alleen Gmail en Outlook. |
| Linear Inbox | Volledig met het toetsenbord: H = snoozen, U = (on)gelezen [8]. Gesnoozede meldingen kun je zichtbaar maken via de weergave-instellingen [8]. Snooze vervalt bij nieuwe activiteit: je krijgt dan een melding voor die activiteit [9]. Standaard opent het tabblad Priority. Volgens een API-beschrijving één melding per groep gerelateerde activiteit [11]. | Afhandelen is verwijderen: Backspace verwijdert de geselecteerde melding, Shift+Backspace alle gelezen meldingen. Gecorrigeerd na de tweede controle: dat staat niet alleen op een spiegel van de docs [10], maar ook in Linear's eigen docs [8]. Hoe je een verwijderde melding terughaalt, is niet gedocumenteerd (de hersteldocs gaan alleen over issues). Dat "klaar is niet weg" ook bij Linear geldt, is dus niet aangetoond. Direct antwoorden is alleen gedocumenteerd voor project-updates. Uitschrijven kan pas na het openen van het issue. Geen uitgewerkte manier om sneltoetsen te leren. |
| GitHub-meldingen | Twee eindtoestanden: Done (terug te vinden met `is:done`) en Save [12]. Groeperen per repository of datum, bulk-afhandelen met vinkjes, filteren met zoektermen [12]. | Save heeft geen moment van terugkomen; dat het daardoor een plek om te vergeten wordt, is een redenering, geen gedocumenteerde klacht. Snooze niet gevonden (niet bevestigd dat het ontbreekt). Sneltoetsen moeilijk te ontdekken. |
| Monday (bel en Update Feed) | Tabbladen in de bel, waaronder alleen vermeldingen; filteren op persoon [13]. Per bord "alleen bij vermelding of toewijzing". Bekende bediening via het menu met drie puntjes. | Twee plekken (bel en Inbox) die overlappen; gebruikers vragen om één centrum [14]. Monday's eigen uitleg beschrijft nog steeds twee aparte systemen: de Update Feed (Inbox) voor alle updates van gevolgde borden en de bel voor vermeldingen en toewijzingen [21]. Niet alles van één item in één keer afhandelen [15]. Een melding blijft ongelezen nadat je de update al gelezen of beantwoord hebt [16]. Een weggeklikte melding blijft bij collega's staan [17]. Standaard alles aan ("bombarded") [18]. Deze draden zijn deels jaren oud; behalve voor de twee plekken is niet bevestigd of het huidige meldingencentrum dit nog zo doet. |
| Notion Inbox | Sinds juli 2024 opmerkingen en vermeldingen als draad bij elkaar, beantwoorden vanuit de inbox, "Archive read" en "Archive all" [19]. Per pagina instellen wat je krijgt. "Prioritize with AI" markeert wat aandacht nodig heeft [20]. | Geen sneltoetsen of snooze gevonden in de inbox van de werkruimte (afgeleid uit wat de docs niet noemen, niet bevestigd). Voor bulk en prioriteit leunt Notion op AI, minder goed te volgen. |

### Patronen

- **Drie beslissingen, drie toetsen**: klaar, later, openen. Elke melding vraagt één beslissing, geen menu.
- **Klaar is niet weg** (Superhuman, GitHub). Daardoor is bevestigen overbodig.
- **"Later" werkt alleen met een moment waarop het terugkomt, en het best met een voorwaarde.** Gecorrigeerd na de
  controle: niet alleen Superhuman ("als niemand antwoordt") maar ook Linear doet dit: een snooze vervalt bij nieuwe
  activiteit [9]. Bij allebei is de voorwaarde de standaard: Superhuman zet een herinnering standaard op "if no
  reply" [2]. Die voorwaarde van Linear past beter bij items op borden dan de mailvoorwaarde van Superhuman.
- **De eenheid is het onderwerp, niet de gebeurtenis** (Linear, Notion, GitHub). Monday groepeert niet.
- **De melding volgt de toestand van het werk.** Bij Monday blijft een gelezen update in de bel ongelezen staan.
- **Rust is de standaard** (Linear Priority, Superhuman hoogstens zeven blokken); Monday zet alles aan.
- **Antwoorden waar je leest**, en een concept wordt nooit vanzelf verstuurd.
- **Sneltoetsen leren**: Superhuman met mensen en met Cmd+K, de rest leunt op de muis.

### Betere oplossing voor Homebase

**1. Eén Inbox, één regel per item of pagina, drie handelingen.** Alle meldingen over hetzelfde bord-item of
dezelfde pagina vallen samen tot één regel ("3 updates, 1 vermelding, status naar Klaar · Kim, Joost"). E = Klaar,
H = Later, Enter = Openen in een zijpaneel (de lijst blijft staan); ook als knoppen op de regel. Na Klaar of Later
springt de focus naar de volgende regel, met "Klaar · Ongedaan maken (Z)". Een tab "Afgehandeld", doorzoekbaar via
Ctrl+K. Bel en Update Feed zijn hier één plek, en in de app, de API en de MCP heet het "Klaar".
- Principe: 4, 5 en 3.
- Risico: overstappers zijn gewend aan losse meldingen en het menu met drie puntjes, en kunnen "Klaar" op een
  melding verwarren met de status Klaar van het item. De regel klapt uit naar de losse gebeurtenissen, het menu
  blijft, en de tekst zegt "Melding afgehandeld", niet "Item klaar".

**2. "Later" met een moment én een voorwaarde.** H opent een klein veld voor gewoon Nederlands ("morgen", "ma 9u",
"volgende week"), met drie voorgestelde tijden die de app kent (volgende werkdag volgens de sluitingsdagen, vóór de
deadline van het item). Standaard staat "of eerder als er iets nieuws gebeurt" aan (zoals Linear, en zoals
Superhuman standaard "if no reply" gebruikt); daarnaast kun je
kiezen voor "hoe dan ook op dit moment" (zoals Superhuman's "regardless"). Wat terugkomt, staat bovenaan met "Terug
van later" en die dag ook in Mijn werk, niet als nieuwe losse melding.
- Principe: 2 en de noordster "nooit onthouden".
- Risico: een regel die "vanzelf terugkomt", voelt als fout of spam. Zeg waarom hij terug is ("Je zei: maandag
  9:00", "Kim reageerde"), en toon een overzicht "Later" met aantal en tijden in de zijbalk.

**3. Antwoorden zonder de inbox te verlaten.** R opent onder de regel de laatste reactie(s), de kern van het item
(status, eigenaar, deadline) en een antwoordveld. Ctrl+Enter verstuurt, zet de regel op Klaar en gaat naar de
volgende. Twee snelle antwoorden zonder AI-tekst: een duim en "Ik pak het op" (zet jou als eigenaar). Lees of
beantwoord je dezelfde update elders in Homebase, dan wordt de melding vanzelf afgehandeld, ook in de PWA.
- Principe: 1 en 4.
- Risico: in Monday antwoord je in het Updates-paneel; een melding die na antwoorden verdwijnt, of "Ik pak het op"
  dat het item verandert, kan schrikken. Toon onderin wat er veranderd is ("Jij bent nu eigenaar · Ongedaan maken");
  automatisch afhandelen na antwoorden is uit te zetten.

**4. Sneltoetsen leren zonder coach.** Elke knop op een regel toont zijn toets. Na drie muisklikken op dezelfde actie
één keer een rustige tip ("Sneller: druk op E"); twee keer genegeerd, dan nooit meer. Ctrl+K toont de toets naast
elke actie, `?` toont een kaartje. De eerste keer dat de inbox meer dan 5 regels heeft, een oefenronde van een
minuut met de eigen meldingen. Op mobiel dezelfde drie acties als veeg (zie hoofdstuk 9).
- Principe: 5 en 3.
- Risico: tips kunnen betuttelend voelen voor muisgebruikers. Alles blijft met de muis te doen, tips zijn één regel,
  nooit blokkerend, en uit te zetten. Eén-letter-toetsen werken nooit in een tekstveld.

**5. Standaard rust, de rest één klik verder.** De inbox opent op "Voor jou": vermeldingen, toewijzingen, antwoorden
op jouw update, naderende deadlines, statuswijzigingen op items waar jij eigenaar van bent. De rest staat in "Ook
gebeurd", in één keer af te handelen. Meldingen van items die klaar of gearchiveerd zijn, worden vanzelf afgehandeld.
Vanaf de regel zelf kun je volgen beperken (M: "alleen als ik genoemd word").
- Principe: 3 en 2.
- Risico: angst om iets te missen. Altijd een teller ("12 andere updates in Ook gebeurd"), uitleg waarom iets niet in
  "Voor jou" staat, en per persoon instelbaar.

### Nog te controleren

- Of verwijderde meldingen bij Linear terug te vinden zijn (dat afhandelen verwijderen is, staat in de docs [8];
  herstellen niet).
- Of Monday's meldingencentrum sinds de oude forumdraden groepering, snooze of "alles van dit item gelezen" heeft.
  Voor overstappers is dit het belangrijkste vergelijkingspunt, en ideeën 1 en 3 leunen erop.
- Slack (Activity en "Save for later" met herinnering) is niet onderzocht; veel collega's kennen dat model.
- Hoe lang Ongedaan maken beschikbaar moet zijn, en hoe één-letter-toetsen botsen met typen en met sneltoetsen van
  browser, besturingssysteem en de desktop-app.

### Bronnen

1. https://help.superhuman.com/hc/en-us/articles/45295217605523-Achieve-Inbox-Zero
2. https://help.superhuman.com/hc/en-us/articles/43822934607251-Remind-Me
3. https://help.superhuman.com/hc/en-us/articles/38449611367187-Split-Inbox-Basics
4. https://help.superhuman.com/article/551-instant-reply
5. https://blog.superhuman.com/the-fastest-way-to-inbox-zero-a-single-coaching-session/
6. https://www.g2.com/products/superhuman/reviews
7. https://sacra.com/chat/h/43692763-029d-477d-9891-29012ac81b02/
8. https://linear.app/docs/inbox
9. https://linear.app/docs/snooze
10. https://linear-web.pages.dev/docs/inbox
11. https://github.com/cxrlos/linear-rat/issues/45
12. https://docs.github.com/en/subscriptions-and-notifications/how-tos/viewing-and-triaging-notifications/managing-notifications-from-your-inbox
13. https://support.monday.com/hc/en-us/articles/360015535060-Bell-Notifications
14. https://community.monday.com/t/combining-notifications-and-inbox/57227
15. https://community.monday.com/t/notifications-mark-all-from-1-element-as-read-or-more-filters-in-notifications-area/51815
16. https://community.monday.com/t/automatically-mark-notifications-as-read-when-you-have-read-an-update-or-marked-is-as-read-in-the-inbox-or-replied-to-it-in-the-update/36137
17. https://community.monday.com/t/awful-waste-of-time-everyday-if-i-delete-a-bell-notification-as-worked-it-does-not-disappear-from-my-colleagues-view-who-are-in-my-team/31871
18. https://community.monday.com/ask-the-com/post/are-too-many-notifications-making-monday-com-less-helpful-OkBBE1eer9KK3Eo
19. https://www.notion.com/help/updates-and-notifications
20. https://matthiasfrank.de/en/notion-updates/notion-inbox-prioritize-with-ai/
21. https://support.monday.com/hc/en-us/articles/360001292545

---

## 4. Command bar die acties uitvoert (Ctrl+K)

**Het vraagstuk.** Acties naast navigatie, acties op de huidige selectie of het huidige bord, ranking en recentheid,
sneltoets-hints in de resultaten, invoer met argumenten ("toewijzen aan Nikki"), en wat misgaat (overvol of
onvindbaar).

Let op: in de eerste feitencontrole kon bij dit hoofdstuk alleen de Raycast-claim over het actiepaneel worden
bevestigd (zoekbudget op). De tweede controleronde heeft de rest nagekeken; wat daarna nog "niet bevestigd" heet, kon
ook toen niet worden bevestigd.

| App | Goed | Tekort |
|---|---|---|
| Raycast | Elk resultaat heeft een actiepaneel: Enter voert de eerste actie uit, Cmd+Enter (Ctrl+Enter op Windows) de tweede, Option+Enter de derde [1]. In formulieren is het anders: daar is Cmd+Enter de hoofdactie. Ranking op hoe vaak en hoe recent [2]; aliassen en eigen sneltoetsen per commando; een alias plus spatie zet de focus meteen in het eerste argumentveld [4]. Commando's met argumenten tonen invulvelden in de zoekbalk zelf, maximaal 3 (tekst, wachtwoord of keuzelijst), en je wisselt ertussen met de pijltjes links en rechts [2][3][20]. | De gebruiker moet zelf ruis opruimen (gevoeligheid, commando uitzetten, ranking resetten) [2]. Eigen sneltoetsen voor de eerste en tweede actie worden niet in het paneel getoond, dus niet elke toets is zichtbaar. Fuzzy zoeken (sinds 2022) gaf ruis: in v2.14 (november 2026, beta) vindt Raycast apps niet meer via losse letters in hun bundle-ID of pad ("clau" vond AirPort Utility) [19][21]. Veel instelwerk voor een team van stagiairs. |
| Linear | Cmd/Ctrl+K werkt op wat geselecteerd of gemarkeerd is (aanwijzen met de muis of navigeren met het toetsenbord); klik je op bijvoorbeeld "toewijzen", dan opent hetzelfde menu bij dat element, doorzoekbaar en met het toetsenbord te bedienen [5][6]. Bijna elke wijziging aan issues, meldingen, cycles of projecten is terug te draaien, ook bulkacties (honderden issues, alle meldingen), met Cmd/Ctrl+Z of "Undo" in het menu [7]. Bevestigingsvragen zijn daardoor zeldzaam, maar niet afwezig: bij een paar acties vraagt Linear het wel (bijvoorbeeld een PR mergen waar je niet verantwoordelijk voor bent). | Of commando's op recent gebruik ranken, is niet bevestigd. Sneltoetsen in de menuregels staan alleen bij derden [8]. Het verschil tussen markeren en selecteren is subtiel; voor wie van Monday komt, is het doel van een actie onzichtbaar als niets geselecteerd is. |
| Superhuman | Cmd/Ctrl+K voert elke actie uit en toont rechts de sneltoets; de volledige lijst staat onder Cmd+K > Shortcuts [9]. Na een muisactie een duwtje met de sneltoets voor de volgende keer [22]; hoe vaak, en of je het kunt uitzetten, staat er niet bij. Hun eigen blog: filteren moet typfouten vergeven, en elk commando een eigen icoon [10]. | De leercurve is in G2-reviews de meest genoemde klacht [11]. Leunt op onboarding van 30 minuten. Op mobiel zit het menu achter een gebaar dat je moet kennen (tikken met twee vingers) [9]. |
| Notion | Cmd/Ctrl+P zoekt overal; Cmd/Ctrl+K ook, zolang je niet in een blok staat (daar is het "link invoegen") [12][13]. Link van een resultaat kopiëren zonder het te openen. | Vooral zoeken, geen palet van acties; acties zitten verspreid over het /-menu, het ...-menu en rechtsklikken. Dezelfde toets doet per plek iets anders. |
| Arc | Eén balk voor alles: nieuw tabblad, naar open tabblad springen, Spaces, mappen, notities [14]. | Bekende sneltoetsen (Cmd+T, Cmd+L) kregen een nieuwe betekenis; botsingen met webapps. Release notes noemen telkens verbeteringen aan de ranking [15], wat op een terugkerend probleem wijst. Geen zichtbare lijst van wat de balk kan. |
| Monday | Ctrl/Cmd+B springt naar een bord, dashboard of doc [16]; "Search Everything" zoekt in het hele account. | Alleen navigatie, geen acties (niet bevestigd dat dit nog zo is). Quick Search zoekt alleen op namen van borden, dashboards en workdocs, niet op items [16]. Gecorrigeerd na de tweede controle: het zoekt dus niet alleen op bordnamen. Wel opent Ctrl+B Quick Search niet als je een Monday-doc open hebt, omdat de toets daar vet maakt (één forummelding, niet officieel bevestigd) [23]. Search Everything heeft geen sneltoets [17]. Klachten over zoekresultaten die niet kloppen [18][24]: volgens Monday vindt de zoekfunctie alleen hele woorden en eenvoudige meervouden, en Search Everything doorzoekt de inhoud van Monday-docs niet. Overstappers kennen zoeken met de muis, niet acties met het toetsenbord. |

### Patronen

- **Context bepaalt wat je ziet**: eerst acties op de selectie (Linear, Raycast), daarna navigatie. Zoekpaletten
  (Notion, Monday) laten acties over aan andere menu's.
- **Eén mechanisme voor muis en toetsenbord** (Linear, Raycast): wie klikt, leert vanzelf de toetsenbordroute.
- **Het palet leert de sneltoetsen**, door de toets naast elke regel te zetten. Raycast laat zien dat dit pas werkt
  als echt elke toets getoond wordt.
- **Ranking op vaak en recent plus exacte treffers bovenaan is de norm**, maar blijft overal een werkpunt.
- **Overvol is het grootste risico.** Een palet vervangt zichtbare knoppen niet, het versnelt ze.
- **Ongedaan maken in plaats van bevestigen**, ook bij bulkacties uit het palet.
- **Argumenten in de balk zelf** maken een actie met parameters tot één beweging.
- **Botsingen met sneltoetsen** komen overal terug (Notion Cmd+K, Arc Cmd+T, Monday Ctrl+B in docs).

### Betere oplossing voor Homebase

**1. Een palet dat eerst laat zien waar je bent.** Bovenaan een contextchip met het doel: het open item, "Bord
Marketing Q1", of "12 geselecteerde items". Daaronder 3 tot 5 passende acties (status, toewijzen, deadline,
subitem, naar Mijn werk), dan zoekresultaten (items, pagina's, notities), dan algemene commando's. Leeg veld: alleen
contextacties en je 5 recente plekken. Exacte commando-treffers boven items met dezelfde naam.
- Principe: 2 en 3.
- Risico: overstappers verwachten dat Ctrl+K zoeken is. Zoekresultaten verschijnen na de eerste letter. Ctrl+B als
  extra toets botst met vet in de editor; hooguit buiten een tekstblok, zoals Notion (niet getest).

**2. Typen met argumenten als chips, in gewoon Nederlands.** "toewijzen nik" maakt na Tab of Enter een chip
"Nikki"; doortypen met "deadline vrijdag" of "status klaar". Elk argument is een chip die Backspace weghaalt. Homebase
herkent de kolommen van het huidige bord bij naam (ook geïmporteerde Monday-namen als "Eigenaar") plus synoniemen.
Collega's op volgorde van recent toegewezen en team. Dezelfde parser als in hoofdstuk 1, dus ook vastleggen vanuit
het palet ("to-do bel leverancier morgen"). Geen vaste grens van drie argumenten.
- Principe: 1 en 5.
- Risico: als "vrijdag" of "nik" verkeerd wordt begrepen, voelt het onbetrouwbaar. De chip toont vóór Enter wat er
  gebeurt ("Nikki de Vries", "vr 22 dec"); de muisroute in de kolommen blijft ongewijzigd.

**3. Sneltoets-hints die leren, maar rustig.** Rechts in elke regel de toets, als die er is, en elke toets wordt
getoond (geen uitzonderingen zoals bij Raycast). Na een muisactie met een sneltoets hooguit één keer per dag een
hint in de ongedaan-maak-melding die er toch al staat ("Tip: S voor status"), nooit een aparte pop-up. Met één klik
uit te zetten. In de eerste week geen hints na muisacties, alleen in het palet zelf. Leg vast dat Enter overal de
hoofdactie is en Ctrl+Enter alleen "opslaan" in een veld met meerdere regels.
- Principe: 5 en 3.
- Risico: hints als drukte of verwijt. Zie hierboven: laat in het begin, klein, uit te zetten.

**4. Alles direct en terug te draaien, ook in bulk.** Acties uit het palet worden meteen uitgevoerd. Daarna een
melding met samenvatting en Ongedaan maken ("Status op Klaar gezet voor 12 items · Ongedaan maken · Ctrl+Z"). Open je
het palet opnieuw, dan staat "Ongedaan maken: status 12 items" bovenaan. Het aantal items staat altijd in de
contextchip.
- Principe: 4 en 2.
- Risico: overstappers verwachten een bevestiging bij grote wijzigingen. De melding blijft lang genoeg staan, Ctrl+Z
  werkt ook daarna, en als een collega het item intussen wijzigde, zegt Homebase eerlijk wat niet terug kan.

**5. Ranking die het team kent en nooit "niets gevonden" zegt.** Persoonlijke volgorde (vaak en recent), gewogen naar
de huidige ruimte of het bord, met voorrang voor items van jou en je team. Synoniemen uit de woordenlijst in
`src/lib/teksten.ts` plus Monday-woorden ("board", "pulse", "My Work"). Typfouten vergeven, maar geen treffers op
losse letters. Geen treffer: bovenaan "Maak to-do: <wat je typte>" en "Maak item in <huidig bord>". Op mobiel een
zichtbare zoekknop, geen verborgen gebaar.
- Principe: 1, 2 en de noordster "nooit zoeken".
- Risico: een ranking die verschuift, verwart. Altijd een regel "Zoek in alle borden" en het team of bord achter elk
  resultaat.

### Nog te controleren

- Monday: welke toets Quick Search nu opent. De Quick Search-pagina [16] noemt Ctrl/Cmd+B, maar de recentste
  Shortcuts-pagina van Monday noemt volgens een zoeksamenvatting Ctrl/Cmd+K. Is dat zo, dan wordt het risico bij
  idee 1 ("overstappers verwachten dat Ctrl+K zoeken is") groter. Na te kijken in een Monday-account (profielfoto >
  Shortcuts).
- Linear: of commando's op recent of vaak gebruik ranken.
- Superhuman: hoe vaak het duwtje na een muisactie verschijnt en of het uit te zetten is (idee 3 leunt hierop).
- Hoe de huidige Ctrl+K in Homebase werkt en botst met de blok-editor (Ctrl+K voor een link); toegankelijkheid van
  het palet (combobox/listbox, focus) en toetsenbordverschillen Windows/macOS (AltGr op Europese indelingen).

### Bronnen

1. https://manual.raycast.com/action-panel
2. https://manual.raycast.com/search-bar
3. https://developers.raycast.com/information/arguments
4. https://manual.raycast.com/command-aliases-and-hotkeys
5. https://linear.app/changelog/2019-10-07-contextual-command-menu
6. https://linear.app/docs/select-issues
7. https://linear.app/changelog/undo-actions
8. https://www.saasframe.io/examples/linear-issue-command-menu
9. https://help.superhuman.com/article/478-superhuman-command
10. https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/
11. https://www.g2.com/products/superhuman/reviews
12. https://www.notion.com/help/search
13. https://www.notion.com/help/keyboard-shortcuts
14. https://www.howtogeek.com/888738/ways-arc-transforms-your-web-browser-experience/
15. https://start.arc.net/release-notes
16. https://support.monday.com/hc/en-us/articles/115005836005-The-Quick-Search
17. https://community.monday.com/t/search-everything-shortcut/3610
18. https://community.monday.com/t/search-results-not-correct/77905
19. https://www.raycast.com/changelog/macos
20. https://developers.raycast.com/information/lifecycle/arguments
21. https://www.raycast.com/changelog/macos-beta
22. https://help.superhuman.com/hc/en-us/articles/45191759067411-Speed-Up-With-Shortcuts
23. https://community.monday.com/t/quick-search-shortcut-from-monday-docs-keyboard-shortcut-ctrl-b/40669
24. https://community.monday.com/t/search-everything-not-giving-everything/27737

---

## 5. Borden: Monday-vorm, maar sneller

**Het vraagstuk.** Snel bewerken zonder paneel, met het toetsenbord door een raster, bulkselectie en bulkacties,
ongedaan maken in plaats van bevestigen, slimme standaardwaarden bij nieuwe items, en waar Monday zelf schuurt.

**Wat Homebase al heeft.** Een bulkbalk met Ongedaan maken (`src/components/board/BulkBar.tsx`), rasterlogica
waarin veel cellen in één keer één melding met Ongedaan maken geven (`src/components/board/grid.ts`), Ctrl+Z op het
bord (`useUndoShortcut` in `src/components/board/BoardView.tsx`), en de MCP-tools `revert_activity` en `restore_row`
(`src/lib/api/tools.ts`). De ideeën hieronder gaan over wat daar nog aan ontbreekt.

Let op: in de eerste feitencontrole kon geen enkele claim in dit hoofdstuk worden nagekeken (zoekbudget op). De
tweede controleronde heeft ze alsnog nagekeken. Daarbij bleek één claim onjuist (nieuwe items in een gefilterde
weergave bij Monday); die is hieronder gecorrigeerd. Een deel van de Monday-gegevens komt nog steeds uit forumdraden
die deels jaren oud zijn.

| App | Goed | Tekort |
|---|---|---|
| Monday.com | De vorm die collega's kennen: groepen, kolommen, bewerken in de cel. Batch Actions: aanvinken (Shift+klik voor een bereik) en in één werkbalk bewerken, verplaatsen, archiveren, dupliceren, exporteren naar Excel en definitief verwijderen; de balk toont hoeveel items geselecteerd zijn [1]. Basis-toetsenbord: pijltjes, Tab/Shift+Tab en Enter om een cel te bewerken [23]; Shift+? voor alle sneltoetsen staat alleen op lijsten van derden. Na verwijderen, archiveren of verplaatsen staat één minuut een Ongedaan maken-knop bovenin. Daarnaast heeft het activiteitenlog een undo-knop voor acties van de laatste 7 dagen, ook voor kolomwaarden en Batch Actions [2]; met de juiste rechten draai je zo ook acties van anderen terug. Een nieuw item in een gefilterde weergave krijgt de filterwaarde ("Bring it back"), zodat het zichtbaar blijft [24]. | Een ingevoerde celwaarde gaat niet terug met Ctrl+Z [3][4], en de Ongedaan maken-knop bovenin verschijnt niet bij kolomwaarden of updates [2]; alleen de undo in het activiteitenlog werkt dan. Dat Ctrl+Z wel werkt, staat alleen in tutorials van derden. Een gebruiker paste één veld aan terwijl ongemerkt meerdere items geselecteerd waren: overal dezelfde waarde [5]; de gemeenschap vroeg in aparte draden om een waarschuwing [25]. Het overnemen van filterwaarden werkt alleen bij ondersteunde kolommen en voorwaarden ("is", en "and" bij geavanceerde filters) en alleen voor de eerste toepasbare waarde. Anders verdwijnt het item alsnog, met een banner "Bring it back" [24]; gebruikers vragen om uitbreiding [26]. Gecorrigeerd na de tweede controle: eerder stond hier dat nieuwe items de filterwaarden nooit overnemen [6]; dat klopt niet meer. Pijltjes stoppen bij dropdowns, subitems niet bereikbaar, nieuw item niet zonder muis [7] (forumberichten; volgens één gebruiker maakt Shift+Enter op een rij wel een nieuw item of subitem, niet officieel, en er loopt een verzoek om een sneltoets [27]). Traagheid bij borden met tientallen items [8]; Monday's eigen advies over borden met veel items en kolommen [9]. Bulk mogelijk begrensd op 500 items [22] (niet bevestigd). |
| Linear | Lijsten volledig met het toetsenbord: J/K, Space voor een voorbeeld zonder de lijst te verlaten [11], X om te selecteren, Shift+klik, Cmd/Ctrl+A, daarna velden zetten zoals bij één issue [10]. "Undo actions", met het voorbeeld van 25 issues die per ongeluk aan jezelf zijn toegewezen [12]: bijna elke wijziging aan issues, meldingen, cycles of projecten gaat terug met Cmd/Ctrl+Z of het commandomenu, een bulkactie in één stap, en undo brengt je terug naar de pagina met de issues weer geselecteerd [12]. | Geen standaard-toegewezen persoon voor nieuwe issues; omweg via een sjabloon (ook als standaard voor een team), triage-regels of de persoonlijke instelling "issues die ik maak aan mij toewijzen" [13]. Over een termijn of de diepte van undo (ook na herladen of op een ander apparaat) is niets gevonden. Lijstgericht, geen celnavigatie of doorvullen zoals in een raster. Sneltoetsen moet je kennen. |
| Airtable | Echt spreadsheetgedrag: Shift+pijl voor een bereik, Enter of F2 om te bewerken, kopiëren en plakken over bereiken, doorvullen [14][15]. Undo per tabblad en tabel, plus geschiedenis per record en snapshots [16]. | Undo is lokaal: per browsertabblad, base en tabel, voor je laatste 200 eigen wijzigingen, zonder tijdslimiet. Wijzigingen van collega's, automatiseringen, syncs en de API vallen erbuiten [16]. Dat de eigen docs elkaar tegenspreken over de grens, is niet bevestigd. Bulkwijzigingen van dagen geleden terugdraaien is een terugkerende forumvraag [17][28][29]. |
| Notion databases | Cmd/Ctrl+D vult naar beneden en Cmd/Ctrl+R naar rechts (als meerdere cellen geselecteerd zijn), Cmd/Ctrl+/ bewerkt meerdere rijen [18]; eind oktober 2025 kwamen spreadsheet-sneltoetsen voor naar de rand springen en selecteren [19] (alleen een bron van derden; een release-notitie van Notion zelf is niet gevonden). Een nieuwe rij in een gefilterde weergave neemt de filterwaarden over [6]; Notion bevestigt dat zelf: bij een AND-filter krijgt een nieuwe rij alle multi-select-tags mee, waar dat eerder er maar één was [30]. | Dezelfde toets doet per context iets anders (Cmd+D dupliceert buiten een tabel). Bij tegenstrijdige filters opent "+ Nieuw" volgens een release-notitie de voorbeeldweergave [31] (bron onzeker); het probleem met filters met meerdere waarden is dus deels opgelost. |
| Smartsheet | Vertrouwde Excel-vorm en -toetsen (Ctrl+D, Ctrl+Z, Ctrl+Y) [20]. | Undo verdwijnt zodra het sheet opslaat [32], en werk ging verloren bij herladen of sluiten zonder opslaan [33]; automatisch opslaan is wel in te stellen bij de persoonlijke instellingen. Dat expliciet opslaan de grootste klacht is [21], is niet bevestigd. Sneltoetsen werken volgens de eigen help niet in Firefox of Safari [20]; volgens één samenvatting gold die waarschuwing in een oudere versie alleen de sneltoetsen voor datuminvoer. |

### Patronen

- **Undo is overal het zwakke punt, en het zit in de reikwijdte.** Niemand biedt "alles wat ik vandaag deed, terug
  te draaien, ook vanaf een ander apparaat".
- **Als undo ontbreekt, vragen mensen om bevestigingen.** Dat is een symptoom.
- **Een onzichtbare selectie is gevaarlijk.**
- **Toetsenbordnavigatie is óf half (Monday) óf goed in één stijl**: Linear rijgericht, Airtable/Notion/Smartsheet
  celgericht. Een Monday-bord heeft beide nodig.
- **Nieuwe items in een gefilterde weergave**: filterwaarden overnemen is een kleine ingreep met grote winst.
  Gecorrigeerd na de tweede controle: Monday en Notion doen het inmiddels allebei, Monday alleen bij eenvoudige
  filters ("is") en voor de eerste waarde, met daarna een banner "Bring it back". De valkuil blijft filters met
  meerdere of tegenstrijdige waarden.
- **Snelheid is bij Monday een structurele klacht.** Expliciet opslaan kost vertrouwen: bij Smartsheet verdwijnt undo
  bij opslaan en ging werk verloren bij herladen.

### Betere oplossing voor Homebase

**1. Eén ongedaan-maken-geschiedenis per gebruiker, server-side, voor alles op een bord.** Celwaarde, bulkbewerking,
verplaatsen, archiveren, nieuw item. Ctrl+Z werkt meteen; de melding "X items gewijzigd · Ongedaan maken" blijft
staan tot je iets anders doet. Bulk is één stap. Ouder werk terugdraaien via het activiteitenlog per item en per
bulkactie ("deze 23 wijzigingen terugzetten"). Geen bevestigingen, behalve bij definitief verwijderen uit het archief.
Wat er nog bij moet, en wat het onderzoek miste:
- een conflictregel: nooit stil terugzetten over de wijziging van een collega, maar melden wat niet terug kan;
- bijwerkingen: terugdraaien maakt verstuurde meldingen niet ongedaan; leg vast of automatiseringen bij een undo
  opnieuw lopen;
- rechten: dezelfde controle in app, API en MCP (`update_rows` bestaat al).
- Principe: 4 (en 3).
- Risico: overstappers vertrouwen undo niet omdat het in Monday maar beperkt werkte: Ctrl+Z en de knop bovenin
  werken niet voor celwaarden, en het activiteitenlog reikt 7 dagen terug. Het moet ook na herladen en op een ander
  apparaat werken, anders breekt het vertrouwen bij de eerste keer.

**2. Raster met twee lagen toetsenbord.** Celmodus (pijltjes, Tab, Enter of gewoon typen, Esc, Shift+pijl, Ctrl+C/V
ook vanuit Excel, Ctrl+D doorvullen) en rijmodus (J/K of pijltjes op de naamkolom, X of Spatie om aan te vinken,
Shift+klik, Ctrl+A voor de groep of het filter). Pijltjes lopen door keuze-, persoon- en datumkolommen en subitems.
Een paneel openen kan (Enter op de naam, Spatie voor een voorbeeld), maar is nooit nodig om een waarde te wijzigen.
Plakken van meerdere rijen uit Excel of Google Sheets maakt nieuwe items aan, als één stap in de geschiedenis.
- Principe: 5 (en 6: altijd zichtbare cel- en rijfocus).
- Risico: per ongeluk typen overschrijft een waarde; met idee 1 is dat herstelbaar. Muisgebruikers mogen niets
  merken; Shift+? en kleine hints in menu's maken de toetsen vindbaar. Het raster moet ook als ARIA-grid werken met
  schermlezers.

**3. Bulkselectie die zichtbaar en eerlijk is.** Aangevinkte rijen krijgen een duidelijke markering, onderaan "N items
geselecteerd" met de acties. Een celbewerking geldt alleen voor alle aangevinkte rijen als je in een aangevinkte rij
werkt, en de balk zegt dat vooraf ("wordt toegepast op 12 items"). Klik je een cel buiten de selectie, dan vervalt
de selectie eerst. Esc wist de selectie.
- Principe: 4 en 2.
- Risico: de balk moet visueel lijken op Monday's werkbalk; het nieuwe gedrag (selectie vervalt bij klikken erbuiten)
  vraagt even wennen, maar voorkomt precies het ongeluk van het Monday-forum.

**4. Slimme standaardwaarden bij een nieuw item.** Het item komt in de groep waar je op + klikt of je focus staat.
Actieve filters met één eenduidige waarde worden ingevuld. Bij een filter met meerdere waarden niets kiezen, maar het
item laten staan met een zachte markering "past niet in filter, blijft tot je wegklikt". Enter in de laatste rij of
Shift+Enter maakt het volgende item. Monday doet het invullen inmiddels zelf, maar alleen bij "is"-filters en voor de
eerste waarde, en laat een item dat niet past daarna toch verdwijnen (met "Bring it back"). Het verschil zit dus in
"alle eenduidige filters" en "nooit laten verdwijnen", niet in het invullen zelf.
- Principe: 1 en 2.
- Risico: onverwacht ingevulde waarden ("waarom sta ik erop?"); overstappers kennen het invullen wel al van Monday.
  Alleen invullen wat eenduidig is, de cellen kort laten
  oplichten, en met één Ctrl+Z weer leeg.

**5. Snelheid als ontwerpeis.** Optimistisch bijwerken met een rustige foutmelding en terugzetten bij een fout,
virtueel renderen van rijen en kolommen (Homebase heeft al `useTableWindow.ts`), een voorbeeld dat alleen de rij
laadt. Nergens een Opslaan-knop. Wijzigingen van collega's komen live binnen zonder de focus weg te trekken.
- Principe: 3 en 6.
- Risico: een waarde die terugspringt bij een netwerkfout, voelt als "het werkt niet". De melding zegt wat niet is
  opgeslagen en biedt opnieuw proberen met één klik.

### Nog te controleren

- Monday: de grens van 500 bij bulk (alleen een forumvraag; in Monday's docs is 500 alleen een API-limiet) en de
  traagheid bij "tientallen" items.
- Linear: hoe lang undo terugreikt, en of het na herladen of op een ander apparaat werkt.
- ClickUp (tabelweergave met bulkbalk) en Monday's nieuwere tabelweergave zijn niet onderzocht.
- Bulkselectie en celbewerking op mobiel (lang indrukken, selectiebalk).

### Bronnen

1. https://support.monday.com/hc/en-us/articles/115005335049-Batch-Actions
2. https://support.monday.com/hc/en-us/articles/360011810600-Can-I-undo-something-
3. https://community.monday.com/t/undo-bulk-edits/25240
4. https://community.monday.com/ask-the-com/post/can-t-undo-ctrl-z-data-entries-hzqjNz5YBrn9zEx
5. https://community.monday.com/t/i-recently-edited-a-specific-field-without-realizing-there-were-multiple-items-selected-on-my-board-now-every-item-in-has-the-same-data-in-that-column/36802
6. https://community.monday.com/t/when-creating-a-new-item-in-a-filtered-view-automatically-set-filter-values/42031
7. https://community.monday.com/t/keyboard-only-control-full-shortcuts-in-boards/29998
8. https://community.monday.com/t/mondays-slow-page-load-and-similar-rendering-issues/59649
9. https://monday.com/cs/speed-issues-updates
10. https://linear.app/docs/select-issues
11. https://linear.app/docs/peek
12. https://linear.app/changelog/undo-actions
13. https://linear.app/docs/assigning-issues
14. https://support.airtable.com/docs/airtable-keyboard-shortcuts
15. https://support.airtable.com/docs/an-overview-of-airtable-s-copy-and-paste-functions
16. https://support.airtable.com/docs/how-to-undo-or-redo-an-action
17. https://community.airtable.com/other-questions-13/undo-bulk-records-that-were-updated-3-days-ago-15022
18. https://www.notion.com/help/keyboard-shortcuts
19. https://matthiasfrank.de/en/notion-updates/new-spreadsheet-keyboard-shortcuts.md
20. https://help.smartsheet.com/articles/522200-keyboard-shortcuts
21. https://www.capterra.com/p/79104/Smartsheet/reviews/?page=4
22. https://community.monday.com/t/batch-actions-limited-to-500/31880
23. https://support.monday.com/hc/en-us/articles/115005339905-monday-com-Shortcuts
24. https://support.monday.com/hc/en-us/articles/360003624660-The-Board-Filters
25. https://community.monday.com/t/warning-notification-when-editing-multiple-items-in-a-batch/40366
26. https://community.monday.com/t/urgent-feature-request-auto-apply-filter-conditions-to-new/119022
27. https://community.monday.com/t/keyboard-shortcut-for-new-item-and-subitem/122893
28. https://community.airtable.com/t5/other-questions/undo-bulk-records-that-were-updated-3-days-ago/m-p/108951
29. https://community.airtable.com/show-and-tell-15/undo-an-automation-or-bring-back-deleted-records-in-airtable-what-works-and-where-each-option-stops-48896
30. https://www.notion.com/en-gb/releases/2020-05-28
31. https://community.gooddollar.org/releases/2020-06-04 (spiegelt mogelijk Notion's release-notitie; bron onzeker)
32. https://community.smartsheet.com/discussion/128971/ability-to-undo-is-removed-whenever-the-sheet-saves
33. https://community.smartsheet.com/discussion/64481/reload-does-not-ask-to-save-changes-all-lost

---

## 6. Pagina's met blokken: vastleggen en verbinden

**Het vraagstuk.** Het slash-menu (recent en contextueel), links leggen tijdens het typen (`[[` of `@`), backlinks
die zichtbaar zijn zonder rommel, een voorvertoning bij hover, en ingesloten bord- en kalenderblokken die soepel
aanvoelen.

**Wat Homebase al heeft.** `src/components/editor/PageEditor.tsx` heeft een eigen /-menu en een @-menu voor pagina's
en personen. `src/components/Backlinks.tsx` toont onderaan een ingeklapt blok met verwijzingen, alleen als er iets
naar de pagina verwijst, met alleen titels.

| App | Goed | Tekort |
|---|---|---|
| Notion | Slash-menu met meest en recent gebruikte blokken bovenaan [1] (niet bevestigd hoe precies). Drie manieren om te linken: `[[`, `+` en `@` [2][3]. Link previews uit andere apps [4]. Backlinks respecteren rechten [2]. | Backlinks zijn per pagina in te stellen (bijvoorbeeld uitgeklapt, in een popover met alleen een teller bovenaan, of uit) [2]; de labels verschillen per helppagina. Welke de standaard is, is niet bevestigd; met de popover zie je wel een teller, dus "verstopt" is te sterk. Drie link-syntaxen met subtiel ander gedrag [3]. Notion's eigen help raadt af om veel inline databases (zoals dashboards) op drukbezochte pagina's in grote werkruimtes te zetten, omdat meer databases die tegelijk bekeken worden meer belasting geven; het alternatief is één linked database met meerdere views [5]. Dat zet het idee "bord in je pagina" onder druk, al geldt het advies vooral voor grote werkruimtes. |
| Linear Documents | Eén manier van verbinden: `@` voor issue, project, document of persoon [6]. Documenten hangen aan het werk. Linear Documents (aangekondigd 3 december 2026 [7]) opent volgens Linear zelf in minder dan een seconde [29]; dat is een claim van de leverancier, een onafhankelijke meting is niet gevonden. | Geen wiki met databases; voor teams buiten engineering afgeraden [8]. Backlinkpaneel, hover-voorvertoning of slash-menu met recente blokken niet gevonden (niet bevestigd in beide richtingen). |
| Obsidian | Page preview bij hover, ook in zoekresultaten en het backlinkpaneel; in bewerkmodus standaard alleen met Ctrl/Cmd ingedrukt, een instelling die je kunt uitzetten [9]. Backlinks in een zijpaneel of onderaan het document; "unlinked mentions" [10]. | Voorbeelden in het backlinkpaneel tonen zo'n 20 woorden; gebruikers vragen om langer [11]. Een popup die het paneel afdekt is een klacht [12]. Veel gewenst gedrag zit in community-plugins: te veel knutselwerk voor een kantoorteam. |
| Roam Research | "Linked References" altijd onderaan, zonder instelling; `[[naam]]` maakt een niet-bestaande pagina meteen aan; "Unlinked References" met één klik koppelen [13]. | Bij grote grafen trage pagina's; het bewijs komt vooral uit Logseq-draden [14] en is zwak. Blokverwijzingen via een id zijn te abstract. |
| Craft | `@` of `[[` opent één kiezer; een nieuwe titel maakt meteen een pagina [15]. Backlinks ontstaan vanzelf bij een vermelding en staan onderaan onder "Links To This Page"; zonder links is die sectie er niet [15]. | Collections hebben maximaal 20 eigen velden plus het titelveld. Er is geen harde rijenlimiet, maar volgens Craft kan het na ongeveer 1.000 rijen trager worden, vooral op oudere toestellen [16][26]; een latere update maakte Collections tot vijf keer sneller, dus die grens kan verouderd zijn. Te klein voor bordwerk. |
| Coda (Superhuman Docs) | `@` naar een rij wordt een chip met hover-voorvertoning. Het /-menu opent alleen als er een spatie vóór de / staat, zodat bijvoorbeeld "solutions/benefits" of een URL het niet opent; typ je na "/ " gewoon door, dan sluit het menu vanzelf [17][27]. | Grote documenten worden traag; draden als "Tell me about your big slow docs" [18]. Coda heet sinds 8 juli 2026 Superhuman Docs en hoort nu bij de Superhuman-suite; oude coda.io-links gaan door, en bestaande docs, Packs en de API blijven werken [19][28]. |
| Monday (Workdocs en koppelingen) | Een bord in een workdoc is volgens Monday volledig werkend: bekijken, wijzigen, filteren, schermvullend [20]. Overstappers verwachten dus een bewerkbaar ingesloten bord. Items koppel je met de Connect Boards-kolom, ook tussen borden, met op het andere bord automatisch een tegenkolom; de Mirror-kolom toont velden van gekoppelde items [24][25]. | Ingesloten borden staan altijd op volle breedte en passen zich niet aan smallere documentindelingen aan; dat staat in een verzoek op het forum, niet in de docs [21]. De Mirror-kolom toont geen updates en niet de itemnaam, en updates worden niet gedeeld tussen gekoppelde items (het verzoek staat op "Not on roadmap") [23]. Items noemen met @ in een update kon volgens het communityteam, maar een latere draad meldt dat die optie mogelijk verdwenen is [23]. Een apart backlinkpaneel is niet gevonden. |

### Patronen

- **Eén trigger wint van drie** (Linear, Craft tegenover Notion).
- **Linken naar iets wat nog niet bestaat maakt het meteen aan**: vastleggen en verbinden zijn één handeling.
- **Backlinks standaard onderaan en alleen als er iets is** (Craft, Roam) worden geprezen.
- **Hover-voorvertoning is populair, maar stoort bij bewerken**; klachten over afdekken en te korte voorbeelden.
- **Ingesloten databases zijn de grootste snelheidsbron**, en de apps lossen dat op met advies aan de gebruiker in
  plaats van in het ontwerp.
- **Rechten bepalen wat je ziet** (Notion): voor een team met privé-ruimtes een eis.
- **Echt contextuele suggesties in het slash-menu** zijn in de onderzochte apps niet gevonden.
- **Gewenst gedrag zit vaak in plugins**; voor een kantoorteam bestaat wat niet standaard goed is, niet.

### Betere oplossing voor Homebase

**1. Eén link-gebaar.** `@` en `[[` openen hetzelfde menu, dat zoekt over pagina's, borden, items, personen en
datums, met recent en deze ruimte bovenaan. Bestaat de titel niet, dan als laatste regel "Nieuwe pagina '…' maken in
[ruimte]". Een itemnaam wordt een item-chip met status en eigenaar. Dit moet samengaan met het bestaande @-menu in
`PageEditor.tsx` en de meldingslogica voor `@persoon`.
- Principe: 1, 2 en 5.
- Risico: Monday-gebruikers kennen `@` als "iemand taggen" met een melding (onder "I was mentioned" in de bel, en
  eventueel per mail) [22]. In een Monday-update kun je met `@` ook items noemen, dus `@` voor iets anders dan een
  persoon is niet helemaal nieuw. Een `@` naar een pagina of item stuurt geen melding, personen staan duidelijk apart,
  en een per ongeluk gemaakte pagina verdwijnt met Ctrl+Z.

**2. Verwijzingen onderaan die meegroeien.** Geen verwijzingen: niets. 1 tot 3: open, met per regel de zin waarin de
link staat (niet alleen de titel, zoals nu). Meer dan 3: een ingeklapte regel "Genoemd in 12 pagina's en 4 items",
gegroepeerd per ruimte en bord. Daaronder, standaard ingeklapt, "Ook genoemd zonder link (3)" met "Koppel" per regel,
alleen bij unieke titels. Alleen wat de lezer mag zien, telt mee.
- Principe: 3, 2 en 4 ("Koppel" is met één ongedaan maken terug).
- Risico: backlinks zijn nieuw voor overstappers. Noem het "Hier genoemd", zet het onderaan, en houd "zonder link"
  ingeklapt.

**3. Hover-kaart voor elke chip.** Na een korte vertraging een kaart met de eerste regels of kernvelden (status,
eigenaar, deadline) en "Openen" en "Openen in zijpaneel". Bij typen alleen met Ctrl/Cmd of na pijl-omlaag op de chip
(ook bereikbaar met toetsenbord en schermlezer). Op mobiel tik-en-houd. De kaart schuift opzij als hij inhoud zou
afdekken en kent de rechten.
- Principe: 2, 3 en 6.
- Risico: in Monday klik je om een item te openen. Klikken op een chip opent dus het zijpaneel; de kaart is extra,
  nooit de enige weg.

**4. Ingesloten bord- en kalenderblokken als venster.** Lui laden zodra ze in beeld komen, standaard ongeveer 10
rijen of één week met "+ 48 meer, open bord", een filter per blok passend bij de context ("mijn items", "deze
groep"), inline wijzigen met ongedaan maken, en de volle breedte van de pagina. Meer dan twee zware blokken op één
pagina: de onderste klappen in tot een samenvatting ("Bord Campagnes: 12 open, 3 te laat"). Zo zit de begrenzing in
het ontwerp, niet in advies achteraf.
- Principe: 3, 4 en 6.
- Risico: "+48 meer" kan lijken op verdwenen data. De regel zegt hoeveel er is en toont alles met één klik.

**5. Slash-menu dat weet waar je bent.** Bij een lege / eerst je drie of vier meest en laatst gebruikte blokken (een
vaste top die maar langzaam verschuift), dan suggesties op basis van de plek: "Bord van deze ruimte insluiten" op een
pagina in een ruimte met een bord, "To-do toewijzen" en "Datum" in een vergadernotitie, "Sjabloon kiezen" op een lege
pagina. Opent alleen aan het begin van een regel of na een spatie, herkent Nederlandse en Engelse woorden ("kop" en
"heading"), en toont de sneltoets achter elk blok.
- Principe: 2, 1 en 5.
- Risico: overstappers kennen geen slash-commando's. Houd de + in de kantlijn en een hint "Typ / voor blokken" op
  lege regels.

### Nog te controleren

- Notion: de standaardinstelling voor backlinks (de help wijst eerder op de popover, een andere bron zegt "standaard
  uit") en hoe het slash-menu sorteert.
- Of items noemen met `@` in een Monday-update nog bestaat.
- Linear Documents (december 2026) heeft privéconcepten, "Shared with me" en versiegeschiedenis en is bedoeld voor
  het hele bedrijf; of het advies om Linear buiten engineering te mijden [8] nog geldt, is niet nagekeken.

### Bronnen

1. https://www.notion.com/help/writing-and-editing-basics
2. https://Notion.com/help/create-links-and-backlinks
3. https://thomasjfrank.com/notion-links/
4. https://www.notion.com/help/link-previews
5. https://www.notion.com/help/optimize-database-load-times-and-performance
6. https://linear.app/changelog/2023-08-30-mentions
7. https://linear.app/changelog/2026-12-03-linear-documents
8. https://www.siit.io/tools/comparison/linear-vs-notion
9. https://obsidian.md/help/plugins/page-preview
10. https://obsidian.md/help/plugins/backlinks
11. https://forum.obsidian.md/t/longer-previews-for-backlinks-panel/1716.md
12. https://forum.obsidian.md/t/move-hover-preview-in-backlinks-and-search-pane-to-the-side-to-prevent-obscuring-pane-contents/15013
13. https://thesweetsetup.com/a-thorough-beginners-guide-to-roam-research/
14. https://discuss.logseq.com/t/very-slow-performance-with-large-local-graph/1484
15. https://support.craft.do/en/organize-and-find/linking
16. https://support.craft.do/en/organize-and-find/collections
17. https://help.coda.io/en/articles/3763842-quick-insert
18. https://connect.superhuman.com/t/tell-me-about-your-big-slow-docs/29141
19. https://help.superhuman.com/hc/en-us/articles/46962825240077-Coda-is-becoming-Superhuman-Docs
20. https://support.monday.com/hc/en-us/articles/24108289323282-Integrate-workdocs-into-your-workflow
21. https://community.monday.com/t/dynamic-board-resizing-to-match-document-width/77642
22. https://support.monday.com/hc/en-us/articles/115005310865-How-to-communicate-with-my-team
23. https://community.monday.com/t/updates-between-connected-items-using-the-mention-feature/64319
24. https://support.monday.com/hc/en-us/articles/360000635139
25. https://support.monday.com/hc/en-us/articles/360001733859
26. https://support.craft.do/hc/en-us/articles/16446209188380-Craft-Collections
27. https://help.superhuman.com/hc/en-us/articles/46210104421005-The-slash-command
28. https://blog.superhuman.com/introducing-superhuman-docs/
29. https://linear.app/now/documents

---

## 7. Notities en taken: van mij, gedeeld met mij, terugvinden

**Het vraagstuk.** Hoe deel je in wat van jou is, wat met je gedeeld is (en door wie) en wat recent was, zodat een
gedeelde notitie hooguit twee stappen weg is? Met standaardlijsten, lege staten die uitleg geven, en delen dat
zichtbaar is zonder rommel.

**Wat Homebase al heeft, en wat schuurt.**
- `src/lib/notes-model.ts` kent al de slimme lijsten Alles, Vandaag, Volgende 7 dagen, Postvak In, Vastgezet,
  Toegewezen aan mij, Gedeeld en Voltooid. "Toegewezen aan mij" verschijnt alleen als je hem aanzet, "Gedeeld" alleen
  als er iets gedeeld is (`src/components/database/notes/NotesSide.tsx`).
- Er zijn drie labels voor hetzelfde: "Gedeeld" (slimme lijst), "Met je gedeeld" (`notities.metJeGedeeld`) en
  "Gedeeld met mij" (zijbalk en `delen.uitleg`). De zijbalkkop in `src/components/Sidebar.tsx` staat er hardgecodeerd
  in, niet via `t()`.
- De zijbalksectie "Gedeeld met mij" laat gedeelde borden en dashboards weg; die staan onder Borden. Wie alles zoekt
  wat met hem gedeeld is, kijkt op twee plekken.
- "Inbox" is in Homebase de plek voor meldingen; de vastleglijst heet "Postvak In". Houd dat zo.

| App | Goed | Tekort |
|---|---|---|
| Notion | Drie vaste zijbalksecties: Private, Shared, Teamspaces; per sectie sorteren en aantal [1]. Home met Recents en Favorites [2]. | Shared toont zoveel pagina's als je bij "Show" kiest (5 tot alle); heb je meer dan 10 gedeelde pagina's, dan staat onderaan "More", dat een paneel met alle gedeelde pagina's opent [1]. Wat de standaardwaarde van "Show" is, is niet bevestigd. Naar Private slepen ontneemt iedereen toegang [3]. Shared mengt wat ik deel en wat met mij gedeeld is [1]; sorteren gaat alleen handmatig of op "Last edited", dus een groepering "door wie" is er waarschijnlijk niet (niet bevestigd). |
| Apple Notes | Delen per notitie of per map; alles in een gedeelde map is gedeeld [4]. Simpele rechten. Een activiteitenoverzicht met per deelnemer de naam, het tijdstip van de laatste bewerking en een eigen kleur, die overeenkomt met de gemarkeerde tekst [7][20]. Op iPhone en iPad toont "Show Updates" wat er veranderd is sinds je de notitie het laatst opende en "Show Highlights" de wijzigingen per persoon; op de Mac kleurt "Highlight all changes" elke wijziging in de kleur van die deelnemer. In de notitielijst geeft een oranje stip aan dat een notitie sinds je laatste bezoek veranderd is [20]. De menunamen verschillen per platform en versie. | Gecorrigeerd na de controle: slimme mappen kunnen wel filteren op "Shared" [5][6], maar zo'n map staat er niet standaard en kan niet per persoon groeperen. Een met jou gedeelde notitie kun je niet doorsturen of in een eigen gedeelde map opnemen. "Alles in de map is gedeeld" kan per ongeluk dingen blootgeven. |
| Google Drive | Filter op persoon die met je deelde [11]; Home met voorgestelde mappen en bestanden op basis van activiteit [10]. Snelkoppelingen naar gedeelde bestanden. | "Gedeeld met mij" is een filter, geen map: niets te ordenen [8]. Bloggers adviseren het niet eens te proberen; "Your Google Drive is a Hot Mess" [9]. Weghalen uit "Gedeeld met mij" haalt een bestand alleen uit je lijst, je toegang blijft; open je het opnieuw, dan staat het er weer [8]. Dat is een zachte "verbergen voor mij", maar een die niet blijft staan. |
| TickTick | Een gedeelde lijst staat gewoon tussen je eigen lijsten [12]. "Assigned to me" verzamelt sinds 2015 alles wat aan jou is toegewezen [13]. | Geen weergave "door wie gedeeld" (niet bevestigd). Gecorrigeerd na de tweede controle: delen is niet alleen voor Premium. Gratis kun je een lijst delen met 1 extra lid; Premium verhoogt dat tot ongeveer 29 à 30 leden (de bronnen geven verschillende getallen) [23]. Dat Inbox en slimme lijsten niet te delen zijn, is niet bevestigd. |
| Todoist | Heldere scheiding tussen persoonlijke projecten en de teamwerkruimte in één zijbalk; het tabblad Assigned toont alles wat aan jou is toegewezen [14][15]. | Een gedeeld project kun je alleen verlaten, niet voor jezelf verbergen: archiveren geldt alleen voor je eigen account, en bij een project dat je met anderen deelt zie je in plaats daarvan "Leave" [21]. Bij teamprojecten in een teamwerkruimte noemen sommige helppagina's wel "Archive" als manier om eruit te gaan [22]; daar kan verbergen voor jezelf dus mogelijk wel. Nieuwe gebruikers beginnen met een lege Inbox. |
| Microsoft Loop / OneNote | Recent en Aanbevolen als eerste ingang. | Waar iets staat, hangt af van waar het gemaakt is (OneDrive van de maker of SharePoint) [16]; gebruikers melden "verdwenen" werkruimtes [17]. Gedeelde OneNote-notitieblokken verschijnen vaak pas na openen via browser of mail [18]. |

### Patronen

- **Wie sterk is, verdeelt op eigenaarschap** (van mij, team, met mij gedeeld), maar "met mij gedeeld" wordt overal
  een platte, groeiende lijst.
- **Een verzamelweergave over alle bronnen heen** (TickTick Assigned to me, Todoist Assigned, Notion Recents, Drive
  Home) is hoe mensen dingen terugvinden.
- **"Door wie" is bijna nergens een ingang**; alleen Drive heeft een filter, en dat zit in de zoekchips.
- **Opruimen is onomkeerbaar of zwaar.** Een zachte "verbergen voor mij" is zeldzaam. Gecorrigeerd na de tweede
  controle: Drive heeft er een (weghalen uit "Gedeeld met mij", je toegang blijft), maar het bestand komt terug zodra
  je het opent. Todoist laat je een gewoon gedeeld project alleen verlaten; bij teamprojecten kan archiveren voor
  jezelf mogelijk wel.
- **Alleen Apple laat goed zien wat er veranderd is.**
- **Lege staten en standaardlijsten zijn dun**: nieuwe gebruikers leren niet dat er een plek "gedeeld" bestaat tot
  het gebeurt.
- **Een vaste, voorspelbare plek wint van een slimme maar onzichtbare** (Loop).

### Betere oplossing voor Homebase

**1. Eén vaste indeling met drie lagen en één label.** (a) Slimme lijsten bovenaan: Vandaag, Volgende 7 dagen,
Toegewezen aan mij, Nieuw voor mij (dat bestaat nu nog niet; de rest wel). (b) Mijn lijsten. (c) "Gedeeld met mij",
gegroepeerd per persoon of team (avatar en naam als kop, ingeklapt na 5 items, nieuwste bovenaan). Deze sectie staat
er altijd, ook leeg, met uitleg: "Als een collega een notitie of lijst met je deelt, staat die hier, onder zijn naam.
Je krijgt dan ook een melding in je Inbox." Overal hetzelfde label via `teksten.ts`. Elke gedeelde notitie is zo
hooguit twee klikken weg.
- Principe: 2 en 3.
- Kanttekening: dat mensen zich gedeeld werk herinneren als "dat lijstje van Sanne", is een hypothese, geen
  bevinding; Drive en Notion gebruiken "recent" als ingang. Test het met een paar stagiairs, en houd een weergave
  "Recent" als alternatief.
- Risico: Monday kent geen gedeelde notitie- of to-do-lijsten zoals Homebase. Gecorrigeerd na de tweede controle:
  eerder stond hier "alles is een bord in een werkruimte", maar Monday heeft ook workdocs, losse documenten die privé
  kunnen zijn (alleen de maker en wie hij uitnodigt) of te delen, ook met gasten en via een openbare link [19].
  Overstappers kennen een gedeeld document dus wel, een gedeelde notitielijst niet. Zeg in de deelbevestiging en de
  lege staat waar de ontvanger het vindt, en groepeer bij teamdelen onder de teamnaam.

**2. "Verbergen voor mij" in plaats van verlaten of verwijderen.** Via ⋯ of een veeg: het item verdwijnt uit jouw
zijbalk en lijsten, je toegang blijft. Toast "Alleen voor jou verborgen; {naam} ziet het nog. Ongedaan maken". Onderaan
een stille regel "3 verborgen". Wordt het opnieuw gedeeld of word je erin vermeld, dan komt het terug met een
markering. Dit hoort ook een API- en MCP-tool te krijgen. Drive doet iets vergelijkbaars, maar daar staat een
bestand weer in de lijst zodra je het opent [8]; in Homebase blijft verborgen verborgen tot er iets nieuws voor jou
is.
- Principe: 4 en 3.
- Risico: in Monday betekent uit zicht halen meestal archiveren voor iedereen; de toast moet dat expliciet ontkrachten.

**3. Slimme lijst "Nieuw voor mij", met een stip per gedeeld item.** Alleen wat sinds je laatste bezoek is gedeeld of
door een ander gewijzigd, met één regel context ("Sanne voegde 3 to-do's toe, 2 uur geleden"). Bij openen kort de
nieuwe stukken gemarkeerd in de kleur van die persoon; de stip verdwijnt. Geen melding per wijziging; de Inbox krijgt
het delen zelf en vermeldingen. Apple Notes doet per notitie al bijna precies dit (oranje stip, "Show Updates" sinds je
laatste bezoek, kleur per persoon) [20]; het patroon is dus beproefd. Nieuw is de verzamellijst over alle gedeelde
notities heen.
- Principe: de noordster "nooit onthouden", 2 en 3.
- Risico: overstappers verwachten iets nieuws in de Inbox. Eén samenvattende regel daar ("3 gedeelde notities hebben
  nieuwe wijzigingen") met een link.

**4. Startinrichting voor nieuwe gebruikers.** Bij de eerste keer bestaan Postvak In, een lijst "To Do" met drie
voorbeeld-to-do's die zichzelf uitleggen ("Vink mij af met Spatie", "Typ morgen !hoog", "Deel deze lijst met een
collega"), en zichtbare, uitgelegde secties "Toegewezen aan mij" (standaard aan voor wie in een team zit, nu is hij
opt-in) en "Gedeeld met mij". Lege staten zeggen altijd wat er komt en hoe, nooit alleen "Nog leeg.".
- Principe: 1, 2 en 3.
- Risico: voorbeelden voelen als rommel. Eén knop "Voorbeelden weghalen" met ongedaan maken, en geen voorbeelden als
  iemand al toegewezen items heeft.

**5. Laten zien waar het belandt, en een klein deelteken met namen.** Na het kiezen van een naam: "Sanne ziet dit nu
onder Gedeeld met mij > Jij". Op gedeelde items een kleine avatarstapel (maximaal 2 en "+3") met tooltip. Ctrl+K kent
"van:sanne" en "gedeeld". Delen kan ook vanuit snel toevoegen en Postvak In.
- Principe: 6, 5 en de noordster "nooit twijfelen".
- Risico: overstappers halen delen en toewijzen door elkaar. Zeg in het deelmenu: "Delen = meelezen en -bewerken.
  Wil je dat iemand iets doet? Wijs het toe."

### Nog te controleren

- Notion: de standaardwaarde van "Show" in Shared, en of er echt geen groepering "door wie" is (idee 1).
- Todoist: of je een teamproject in een teamwerkruimte voor jezelf kunt archiveren (idee 2).
- TickTick: of Inbox en slimme lijsten te delen zijn.
- Of "uit zicht halen" in Monday meestal archiveren voor iedereen is (risico bij idee 2). Een bord archiveren zet het
  in het Board Archive van het account; een bordweergave kun je wel alleen voor jezelf verbergen.

### Bronnen

1. https://www.notion.com/help/navigate-with-the-sidebar
2. https://www.notion.com/en-gb/help/home-and-my-tasks
3. https://thomasjfrank.com/notion-sharing-permissions-the-ultimate-guide/
4. https://support.apple.com/guide/notes/share-your-notes-and-folders-apda5307056b/4.9/mac
5. https://www.macrumors.com/guide/notes-reminders-ios-16
6. https://support.apple.com/en-au/guide/notes/apd58edc7964/4.13/mac/27
7. https://www.macobserver.com/tips/how-to/see-who-edited-shared-iphone-note/
8. https://support.google.com/drive/answer/2375057?hl=en
9. https://alicekeeler.com/2020/09/21/your-google-drive-is-a-hot-mess/
10. https://workspaceupdates.googleblog.com/2024/08/unified-view-file-folder-suggestions-google-drive.html
11. https://workspaceupdates.googleblog.com/2023/11/filter-by-people-or-groups-in-google.html
12. https://help.ticktick.com/articles/7055781706355179520
13. https://blog.ticktick.com/2015/07/23/three-updates-for-your-ticktick/
14. https://www.todoist.com/help/todoist/features/introduction-to-the-assigned-tab-rEO2vUHwD
15. https://todoist.com/help/articles/manage-team-tasks-in-todoist-S99543QzY
16. https://learn.microsoft.com/en-us/microsoft-365/loop/loop-workspaces-storage-permission?view=o365-worldwide
17. https://learn.microsoft.com/en-us/answers/questions/5667628/loop-workspaces-disappeared
18. https://answers.microsoft.com/en-us/msoffice/forum/all/onenote-not-showing-notebooks/8ab52706-ead0-4e29-ac98-23ae5bc1d859
19. https://support.monday.com/hc/en-us/articles/8563666503954-Workdoc-permissions
20. https://support.apple.com/guide/notes/apd4e6e2c9a6
21. https://www.todoist.com/help/articles/-TLTjNftLM
22. https://todoist.com/help/articles/collaborate-on-projects-with-your-team-L45gVyFhV
23. https://blog.ticktick.com/2020/10/30/ticktick-premium-101/

---

## 8. Navigatie en zijbalk: per team, met mappen

**Het vraagstuk.** Borden per team groeperen met mappen, zonder extra klik voor wie in één team zit; altijd weten waar
je bent; favorieten en recent; een ingeklapte staat die onthouden wordt.

Let op: de eerste feitencontrole kon in dit hoofdstuk niets nakijken (zoekbudget op). De tweede controleronde heeft
de belangrijkste claims alsnog nagekeken; daarbij bleek één claim onjuist (Ctrl+B in Monday), die hieronder is
gecorrigeerd.

| App | Goed | Tekort |
|---|---|---|
| Arc | Elke Space een eigen zijbalk met kleur en icoon; favorieten gelijk over alle Spaces [1]. Losse tabs worden vanzelf gearchiveerd en komen terug in hun eigen Space. | Gebruikers raakten tabs kwijt door automatisch archiveren [2]; The Browser Company schreef zelf dat een wijziging hun waarde "nooit een tab verliezen" schond [3]. Tabbeheer vraagt constant onderhoud [4]. |
| Linear | Standaard alleen "Your teams"; andere teams onder "Other teams" (zo heette de kop in 2019 en 2022); onthoudt welke secties en teams je inklapt, ook over sessies heen, en Alt-klik klapt alles in of uit [5]. Dat komt uit changelogs van 2019 en 2022; een latere wijziging is niet gevonden. Favorieten in mappen bovenaan [7]. Sinds 18 december 2024 zijbalk-items verslepen, verbergen of achter een More-menu zetten, en kiezen of ongelezen meldingen als teller of stip verschijnen [6]. | Sub-teams zitten niet in de lagere abonnementen; Business krijgt één niveau, Enterprise tot vijf niveaus [8]. Een team waar je lid van bent verbergen zonder het te verlaten, is niet gevonden. |
| Notion | Teamspaces waar je lid van bent apart van de rest; favorieten bovenaan [9]. | Notion 3.4 (26 maart 2026) verdeelde de zijbalk in vier tabbladen (pagina's, agent-chats, meetings en meldingen), omdat hij volgens Notion zelf "far too crowded" was; secties kun je tonen of verbergen [10]. Favorieten verliezen hun context (welk team) [9] (niet bevestigd). Eindeloos nesten. |
| Slack | Eigen secties met eigen sortering en filter; alles in- of uitklappen met Alt-klik; iedereen die gebruikersgroepen mag maken en bewerken (dus niet alleen een beheerder), kan een sectie delen via een gebruikersgroep, zodat nieuwe collega's meteen de goede indeling krijgen. Per gebruikersgroep is er één gedeelde sectie; de kanalen worden standaardkanalen van de groep, en leden kunnen de sectie uit hun eigen zijbalk weghalen [11][19]. | Eigen secties alleen in betaalde abonnementen, gedeelde secties in Pro, Business+ en Enterprise; na een terugstap naar gratis valt alles terug naar Channels, DMs en Starred [19]. Alles moet je zelf onderhouden; gebruikers vragen om secties die zichzelf vullen [12]. |
| Monday.com | Heldere structuur: werkruimte > map > bord [13]. In een map kun je tot 2 lagen mappen nesten, dus 3 niveaus mappen in een werkruimte [20]. Favorieten, met eigen mappen om favoriete borden te ordenen [17]. Ctrl+B (Cmd+B op Mac) opent Quick Search om snel naar een bord te gaan [21]. | Het linkerpaneel toont één werkruimte tegelijk, wisselen via een dropdown met vastgepinde werkruimtes bovenaan en de 5 laatst geopende daaronder [22]. De dropdown kwam in 2021; de klachten lopen van 2021 tot maart 2025 [14][15] (het citaat van een medewerker "no intention of reverting" is niet bevestigd). Verzoeken om meerdere werkruimtes tegelijk in de zijbalk [16] en om een map als favoriet [17]; geen van beide is uitgebracht. Favorieten slecht vindbaar in de nieuwe interface [18]. |

### Patronen

- **Lidmaatschap bepaalt standaard de zijbalk** (Linear, Notion); Monday toont één werkruimte met een dropdown en
  krijgt daar de meeste klachten over.
- **Favorieten staan bovenaan, los van de structuur**, maar verliezen dan hun teamcontext.
- **Inklappen kan overal; onthouden is alleen bij Linear gedocumenteerd.**
- **Veel zelf laten inrichten geeft een volle zijbalk die onderhoud vraagt.**
- **Automatische lagen werken als je ziet waar dingen blijven**; Arc laat zien dat onzichtbaar opruimen angst geeft.
- **Kleur of icoon per context** helpt om te zien waar je bent.
- **Diepe nesting wordt beperkt of afgeraden.**
- **Een navigatiewijziging die gewoontes breekt, levert jaren klachten op.**

### Betere oplossing voor Homebase

**1. Plat bij één team, gegroepeerd bij meer.** Zit je in precies één team, dan staan diens mappen en borden direct
onder Mijn werk en Inbox, zonder teamkop. Bij twee of meer teams per team een inklapbare kop met teamkleur en icoon;
het team waar je het laatst werkte, staat open. Andere teams via "Alle teams" en Ctrl+K; open je daar een bord, dan
staat het tijdelijk onder "Bekeken" en verdwijnt het na een week vanzelf.
- Principe: 2 en 3.
- Risico: overstappers zoeken een werkruimtekiezer en denken dat andere werkruimtes weg zijn. Een korte uitleg de
  eerste keer, en in de import "werkruimte = team".

**2. Mappen maximaal één niveau diep, met onthouden inklapstaat.** Mappen kunnen geen mappen bevatten. Open/dicht
per gebruiker en per apparaat bewaard. De map van het actieve bord klapt vanzelf open. Alt-klik klapt alles in of uit.
Een map kan favoriet zijn.
- Principe: 3 en 5.
- Risico: diep geneste Monday-mappen moeten bij de import plat. Monday staat mappen tot drie niveaus diep toe [20],
  dus een naam als "Map / Submap / Subsubmap" kan voorkomen. Doe het automatisch en meld wat er veranderd is. Hoe
  vaak overstappers subfolders echt gebruiken, is niet onderzocht.

**3. Altijd weten waar je bent.** Een kruimelpad (Team > Map > Bord) bovenaan elk bord en elke pagina, waarvan elk
stuk een menu met de andere borden op dat niveau opent. Teamkleur als dunne streep of icoon in de kop en de actieve
zijbalkregel; favorieten met een klein teamlabel. Kleur nooit als enige signaal (kleurenblindheid): altijd ook icoon
of tekst.
- Principe: 2 en 6.
- Risico: teamkleuren mogen niet botsen met statuskleuren (groen, oranje, rood) die overstappers als betekenis lezen;
  kies gedempte tinten.

**4. Een sectie "Recent" die zichzelf onderhoudt.** Onder Favorieten de laatste 5 borden en pagina's die je opende of
waarin je bent genoemd, die nog niet in je teams of favorieten staan. Ctrl+K toont dezelfde lijst bij een leeg veld.
Weghalen met een kruisje en Ongedaan maken.
- Principe: 1 en 4.
- Risico: een lijst die verspringt, voelt onrustig. Kort, alleen bijwerken bij openen, en nooit iets uit een team
  naar Recent verplaatsen.

**5. Een startindeling per team, met persoonlijke aanpassing erbovenop.** De teamleider bepaalt volgorde en vaste
borden voor het team, zodat een nieuwe stagiair op dag één een kloppende zijbalk heeft. Iedereen kan daarbovenop
verbergen en verslepen; "Terug naar teamindeling" zet het in één klik terug.
- Principe: 2, 5 en 4.
- Risico: overstappers verwachten mogelijk dat versleepwerk voor het hele team geldt. Laat zien wat "alleen voor jou"
  is en wat de teamindeling is.

### Nog te controleren

- Het citaat "no intention of reverting" van een Monday-medewerker is in de tweede controle niet gevonden; weghalen
  of parafraseren als het niet alsnog opduikt.
- Notion: of favorieten hun teamcontext verliezen.
- ClickUp (Workspace > Space > Folder > List) en Asana zijn niet onderzocht.
- De zijbalk op mobiel, sneltoetsen om naar een team of favoriet te springen, en waar privéborden en borden die met
  één persoon gedeeld zijn, in de zijbalk staan.

### Bronnen

1. https://browserinc.notion.site/Features-9345b6bf346346d2badc69f0b1749441
2. https://talk.tidbits.com/t/innovative-web-browser-arc-reaches-1-0-release/22792
3. https://browsercompany.substack.com/p/there-and-back-again-the-product?open=false
4. https://techwiser.com/arc-browsers-tab-management-is-a-serious-headache/
5. https://linear.app/changelog/2019-11-11-new-sidebar
6. https://linear.app/changelog/2024-12-18-personalized-sidebar
7. https://linear.app/docs/favorites
8. https://linear.app/changelog/2026-04-09-multi-level-sub-teams
9. https://www.notion.com/help/guides/structure-sidebar-focused-work-teamspaces
10. https://notion.com/releases/2026-03-26
11. https://slack.com/help/articles/360043207674-Organize-your-sidebar-with-custom-sections
12. https://community.atlassian.com/t5/Halp-questions/Dynamic-slack-sections/qaq-p/2194740
13. https://support.monday.com/hc/en-us/articles/115005316845-Folders
14. https://community.monday.com/t/put-workspace-toggle-back/111467
15. https://community.monday.com/t/introducing-the-new-workspaces-navigation-dropdown/16128
16. https://community.monday.com/t/ability-to-see-multiple-workspaces-in-sidebar-along-with-boards/37142
17. https://community.monday.com/t/favorite-folder/47108
18. https://community.monday.com/t/whats-the-point-of-favorites-if-theyre-not-readily-available-in-the-new-ui/63169
19. https://slack.com/help/articles/29873996048019-Share-sidebar-sections-in-Slack
20. https://support.monday.com/hc/en-us/articles/7278527605906-Understanding-monday-com-s-hierarchy-structure
21. https://support.monday.com/hc/en-us/articles/115005339905-monday-com-Shortcuts
22. https://support.monday.com/hc/en-us/articles/360010785460-The-Workspaces

---

## 9. Mobiel: even snel afhandelen met één duim

**Het vraagstuk.** Veeggebaren voor afvinken en uitstellen (richting, instelbaar, ongedaan maken), snel vastleggen met
één duim, de duimzone, en de grenzen van een PWA op iOS.

**Wat Homebase al heeft.** Homebase is een PWA (`src/app/manifest.ts`, start op `/mijn-werk`, standalone) zonder
veeggebaren in lijsten. Er is al pushondersteuning (`public/sw.js`, `src/lib/push.ts`, `src/components/PushSettings.tsx`
met een check op standalone) en er zijn iPhone-installatieteksten (`push.iphone` en `gids.iphone` in
`src/lib/teksten.ts`).

| App | Goed | Tekort |
|---|---|---|
| Things 3 (iOS) | Op iPhone, iPad en Vision Pro: rechts vegen opent de datumkiezer When (omlaag trekken om een datum te typen), links vegen selecteert; daarna meer selecteren door te vegen of langs de rechterkant omlaag te slepen [1]. De Magic Plus rechtsonder sleep je naar de plek waar de to-do moet komen [2]. Op de Mac met touchscreen werkt het net zo [3]. | Afvinken lijkt alleen met een tik te gaan (geen veeg om af te vinken gevonden). Gebaren zijn niet in te stellen en de Magic Plus heeft geen zichtbare uitleg. Alleen Apple, voor één persoon. |
| Todoist | Links en rechts los in te stellen (onder meer Selecteren, Afvinken, Inplannen, Verwijderen) [4]. Quick Add met gewone taal; vastleggen via Siri, widgets en inspreken ("Ramble", sinds januari 2026 voor iedereen, eerder als bèta; via het golfje in Quick Add of de zijbalk, en het herkent naam, beschrijving, datum/tijd en project) [6]. | De instelling zit diep weggestopt [4]. Verwijderen kan een veegactie zijn. Eind december 2025 loste Todoist een fout op waarbij vegen om af te vinken de taak niet echt afvinkte; dat ging over de apps voor web, macOS, Windows en Linux, niet over iOS of Android [5]. |
| Superhuman (mobiel) | Twee veegacties rond afhandelen: Klaar en Herinnering [7]; een aanpasbare triagebalk onderaan in de duimzone. | Standaard is links vegen Klaar en rechts vegen Herinnering [7], precies andersom dan Homebase in idee 1 voorstelt. Aanpassen gaat op iOS via een verborgen gebaar en een commando: trek de inbox omlaag, veeg in een L-vorm naar rechts om Superhuman Command te openen en zoek "Swipes". Op Android kan het nog niet [7]. |
| Linear (mobiel) | Een inbox om af te handelen: tikken, vegen om te verwijderen, snoozen [8][21] (marketingtekst; de veegrichting staat niet in de docs); een tabblad Priority [9]. | Triage van een team (accepteren, afwijzen) alleen als sneltoetsen gedocumenteerd, niet als veeg. |
| Monday (mobiel) | Mijn werk in de app met alleen een tabel- en een kalenderweergave, geen Kanban [10]; alles via de itemkaart. | Geen veeggebaar om een status te wijzigen (niet bevestigd; alleen horizontaal scrollen door een bord is gedocumenteerd). Minder mogelijk dan in de browser [11]. |
| Gmail | Links en rechts los instelbaar, inclusief "geen" (beide op "geen" zet vegen uit); na archiveren een balk met Ongedaan maken [12][20]. | Standaard archiveren beide richtingen; gebruikers archiveren per ongeluk veel mail [13]. Instellingen per apparaat: iPhone links, iPad rechts verwart [14]. Gmail's oplossing is een bevestigingsvraag, precies wat Homebase niet wil. |
| iOS Safari / PWA | Push sinds iOS 16.4 na installatie op het beginscherm; sinds iOS 26 staat "Open as Web App" standaard aan, ook voor sites zonder manifest [15][24]. | Geen automatische installatiebanner; installeren kost volgens een ontwikkelaar minstens vijf tikken [16]. Meldingen zonder actieknoppen (iOS/iPadOS 16.4 en later) [22]. Geen plek in het deelmenu: Safari kan wel delen, maar niet ontvangen (Web Share Target; WebKit-bug sinds 2019 nog open), en andere browsers op iOS gebruiken ook WebKit [17]. Geen trillen: de Vibration API werkt in geen enkele Safari-versie op iOS, tot en met 26.x [18][25]. De terug-veeg vanaf de rand is niet officieel uit te zetten; een truc met preventDefault aan de rand bestaat, maar hoe betrouwbaar die is, is onbekend [19][23]. Deze punten zijn in de tweede controle bevestigd, maar via documentatie van derden, WebKit-bugs en forums, niet via Apple zelf; test op een echte iPhone. |

### Patronen

- **Twee richtingen, twee betekenissen: "weg ermee" en "later".** Waar beide richtingen hetzelfde doen of waar
  verwijderen een veeg is, komen de klachten. Over welke kant welke betekenis heeft, zijn de apps het niet eens:
  Superhuman veegt standaard links voor Klaar en rechts voor later [7], Things rechts voor een datum [1].
- **Instelbaar is normaal, maar vindbaar niet.** Een slimme standaard is belangrijker dan veel keuze.
- **Richtingen die per apparaat verschillen, zaaien verwarring** (Gmail iPhone tegenover iPad).
- **Ongedaan maken achteraf in plaats van vooraf vragen.** Vooraf vragen maakt vegen zinloos.
- **Vastleggen met één duim gebeurt rechtsonder** en steeds vaker zonder tikken (taal, stem, widgets).
- **Mobiel is om af te handelen, niet om in te richten** (Linear, Monday).
- **Duimzone als vuistregel**, niet als harde maat; houd rekening met linkshandigen.
- **Op een iOS-PWA heb je minder gereedschap**; goede web-apps vangen dat op met zichtbare feedback, een ruime
  veegzone weg van de rand en een installatiehulp.

### Betere oplossing voor Homebase

**1. Eén vaste veegtaal in alle lijsten** (Mijn werk, Inbox, Notities en taken; niet in bordtabellen, die scrollen
horizontaal). Rechts vegen = afhandelen: een to-do afvinken, of een bord-item op de klaar-status van dát bord, met de
naam van dat label in de veegachtergrond. Links vegen = later: een sheet met Vanmiddag, Morgen, Maandag, Volgende week
en Kies datum. Korte veeg toont, lange veeg voert uit. Nooit verwijderen als veeg. Na elke veeg "Afgevinkt ·
Ongedaan maken" en de actie in de activiteit, zodat je hem ook later terugdraait (belangrijk voor wie meer tijd nodig
heeft, WCAG 2.2.1). Een veeg telt pas vanaf ongeveer 24px van de linkerrand en duidelijk horizontaal. Eén instelling:
"Veegrichting omdraaien". Elke veegactie heeft ook een tikdoel (rondje, statuschip) en een actie voor VoiceOver
(WCAG 2.5.1).
- Principe: 4 en 5 (en 6).
- Risico: overstappers kennen geen veeggebaar voor status. Het rondje en de statuschip blijven zichtbaar, en bij de
  eerste keer schuift één rij kort half open als hint. Staat er geen "klaar"-label op het bord, dan vraagt rechts
  vegen één keer welk label dat is.
- Risico (na de tweede controle): er is geen gedeelde standaard voor de richting. Superhuman doet het precies
  andersom (links = Klaar, rechts = later) [7], en in Things opent rechts vegen juist de datumkiezer [1]. Wie die apps
  kent, veegt de verkeerde kant op. Ongedaan maken na elke veeg en "Veegrichting omdraaien" vangen dat op, maar de
  standaardrichting is een keuze die met een paar stagiairs getest moet worden, geen vaststaand patroon.

**2. Een +knop in de duimzone die je context kent.** Rechtsonder (linksonder bij "Linkshandig"). Het invoerveld zit
vast boven het toetsenbord en gebruikt dezelfde parser en chips als hoofdstuk 1; de bestemming volgt waar je bent.
Lang drukken toont je drie laatst gebruikte borden en Postvak In. Na opslaan blijft het veld open.
- Principe: 1 en 2.
- Risico: overstappers zoeken "+ Item toevoegen" bovenaan een groep. Die rij blijft, en het veld toont altijd waar
  het item terechtkomt. Een veld boven het toetsenbord is in een iOS-PWA lastig (visualViewport); vroeg testen.

**3. "Even afhandelen" voor Inbox en Mijn werk.** Eén melding of item tegelijk, met drie grote knoppen onderaan
(Gedaan, Later, Openen); vegen werkt ook. Standaard alleen wat iets van jou vraagt, de rest onder "Overig" en in één
keer gelezen. Klaar: "Alles afgehandeld" en een rustig leeg scherm.
- Principe: 3, de noordster "nooit twijfelen wat nu", en 4.
- Risico: angst iets te missen. "Overig" één tik weg met teller, en uitleg "waarom zie ik dit?".

**4. Om de grenzen van iOS heen ontwerpen, op wat er al is.** (a) De bestaande installatieteksten uitbouwen tot een
kaart in Mijn werk op een iPhone in Safari ("zo krijg je meldingen"), en pas daarna om push vragen. (b) Omdat
Homebase niet in het deelmenu van iOS kan staan: een kant-en-klare iOS-opdracht die via de bestaande API
(`src/lib/api/tools.ts`, met een persoonlijke token) iets in Postvak In zet, ook vanaf de Actieknop of het
toegangsscherm. (c) Een tik op een melding opent direct de "Even afhandelen"-kaart van dat item. (d) Feedback zonder
trillen: animatie en ongedaan-balk. Op Android kan een PWA wél trillen, in het deelmenu staan en een installatieprompt
krijgen (niet bevestigd); gebruik dat daar.
- Principe: 1, 2 en 6.
- Risico: overstappers zoeken Homebase in de App Store en vinden niets. De downloadpagina
  (`src/app/(werkplek)/download/`) legt installeren op het beginscherm uit als "de app", en de onboarding vraagt het
  in de eerste week.

### Nog te controleren

- Monday (geen veeggebaar voor status: niet gedocumenteerd, maar ook nergens gezegd dat het ontbreekt).
- Android: of een PWA er kan trillen en een installatieprompt krijgt (alleen het deelmenu is bevestigd, en alleen
  voor een geïnstalleerde PWA in Chrome).
- De iOS-PWA-punten op een echte iPhone, omdat de bronnen niet van Apple zelf zijn; vooral meldingen zonder knoppen
  en de terug-veeg vanaf de rand.
- Welke veegrichting stagiairs zelf verwachten (rechts of links voor afhandelen).
- Microsoft To Do en TickTick (waar Notities en taken op lijkt) zijn als vergelijking voor veegacties niet onderzocht.
- Botsingen tussen vegen en andere gebaren in Homebase zelf (lang drukken om te slepen, trekken om te verversen,
  horizontaal scrollende chips).

### Bronnen

1. https://culturedcode.com/things/support/articles/2803582/
2. https://curtismchale.ca/2020/10/26/magic-button-things-3
3. https://9to5mac.com/2026/11/24/things-3-25-update-brings-new-touch-features-to-the-macbook-pro/
4. https://todoist.com/help/articles/how-to-change-your-swipe-actions
5. https://www.todoist.com/help/todoist/product-updates/changelog-entries-from-2025-SsEIOCtjK
6. https://techcrunch.com/2026/01/21/todoists-app-now-lets-you-add-tasks-to-your-to-do-list-by-speaking-to-its-ai/
7. https://help.superhuman.com/hc/en-us/articles/38458431506067-Customizing-Swipes-and-Triage-Bar
8. https://linear.app/docs/inbox
9. https://linear.app/changelog/2026-09-03-priority-inbox
10. https://support.monday.com/hc/en-us/articles/360019159959-Mobile-app-My-Work
11. https://support.monday.com/hc/en-us/articles/360015779760-Key-differences-between-the-mobile-app-and-your-browser
12. https://workspaceupdates.googleblog.com/2019/03/take-action-faster-with-customizable.html
13. https://www.androidauthority.com/archive-email-gmail-problem-3605777/
14. https://discussions.apple.com/thread/255514266
15. https://firt.dev/notes/pwa-ios/
16. https://developer.apple.com/forums/thread/801602
17. https://bugs.webkit.org/show_bug.cgi?id=194593
18. https://caniuse.com/mdn-api_navigator_vibrate
19. https://github.com/ionic-team/ionic-framework/issues/29942
20. https://mailmeteor.com/blog/how-to-change-swipe-settings-in-gmail
21. https://linear.app/download-mobile
22. https://documentation.onesignal.com/docs/faq-safari-web-push
23. https://lists.w3.org/Archives/Public/public-webapps-github/2022Jun/0288.html
24. https://heise.de/-10749652
25. https://caniuse.com/vibration

---

## 10. Dwarsdoorsnede: direct gedrag, ongedaan maken, sneltoetsen leren, nieuwe gebruikers en Monday-overstappers

**Het vraagstuk.** Hoe laat je acties direct en terug te draaien voelen, hoe leer je sneltoetsen zonder mensen lastig
te vallen, hoe doet een nieuwe collega binnen een minuut iets nuttigs, en wat missen mensen na een overstap van
Monday?

**Wat Homebase al heeft.** Een Monday-import (`import_monday_board`), een prullenbak, `revert_activity`,
`restore_row` en paginaversies. Voorstellen als "Updates meenemen als reacties" moeten eerst worden afgezet tegen wat
de huidige import al doet.

Let op: de eerste controleronde kon in dit hoofdstuk niets nakijken (zoekbudget op). De tweede controleronde heeft
het grootste deel alsnog nagekeken. Daarbij bleken drie claims onjuist (celinhoud terughalen bij Monday, de oorzaak
van het ontbrekende prullenbak-vangnet bij Things op iOS, en "afhandelen = verwijderen" bij Linear, dat wel officieel
gedocumenteerd is); die zijn hieronder en in hoofdstuk 3 gecorrigeerd.

| App | Goed | Tekort |
|---|---|---|
| Linear | Werkt eerst lokaal en synchroniseert daarna; mislukte wijzigingen worden bewaard en later verstuurd [1][2]. Sneltoetsen doorzoekbaar via `?` [3]; tooltips lichten modifiertoetsen op die je indrukt [4] (bron van derden). | Offline werken is volgens Linear zelf een vangnet, geen volwaardige functie [1]; wijzigingen worden niet op aanmaakdatum gecontroleerd. Dat de laatste schrijver dan stilletjes wint, is een interpretatie (niet bevestigd). Onboarding "zeven snelle schermen, dan een knipperende cursor" [5]: voor een stagiair zonder context te kaal. |
| Superhuman | Cmd/Ctrl+K toont bij elke actie de sneltoets; je hoeft niets te onthouden [6]. Na een muisactie een duwtje met de sneltoets voor de volgende keer; dat staat in het huidige help-artikel, het is dus geen overblijfsel van de oude onboarding [6]. Hoe vaak de tip verschijnt, staat er niet bij. | Leercurve als grootste nadeel; coaching door mensen schaalde slecht [7]. Niet over te nemen voor 20-60 mensen zonder trainers. |
| Things | Verwijderd gaat op de Mac naar de Prullenbak; alleen legen vraagt bevestiging, en Option slaat die over [8]. Dagelijkse lokale back-up [9]. | Ongedaan maken vraagt een solide datamodel (oude release notes noemen undo dat tijdelijk uit moest). Back-up terugzetten is grof. Voor één persoon, dus zegt weinig over teamwerk. Gecorrigeerd na de tweede controle: een (mogelijk verouderde) FAQ van Cultured Code zei letterlijk dat iOS geen prullenbak had, dat verwijderen daar definitief was en dat je de laatste verwijdering terughaalde door het toestel meteen te schudden [23]. De eerdere uitleg ("het gaat om het legen van de prullenbak") klopt dus niet. Nieuwere release notes voor de iPhone noemen wel een Trash-lijst, dus het gat is waarschijnlijk later gedicht. |
| Gmail | Ongedaan maken bij verzenden, 5 tot 30 seconden, zonder "weet je het zeker" [10]. Material: één Undo-actie, de melding verdwijnt vanzelf [11]. Het principe komt uit Raskins "Never Use a Warning When you Mean Undo" [12][22]. | Het venster is kort; kijk je even weg, dan is de kans voorbij. Een melding alleen is genoeg voor kleine acties, niet voor grote. |
| Monday.com | Prullenbak voor items, subitems, kolommen, groepen, borden, docs en dashboards, 30 dagen [14]. Een bord herstel je binnen die 30 dagen als je er bewerkrechten op had [14]. Het activiteitenlog heeft 7 dagen lang een knop Ongedaan maken, ook voor gewijzigde kolomwaarden en Batch Actions [13]. Templates per afdeling, een Onboarding-app, Mijn werk. | Celwaarden staan niet in de prullenbak [14]. Gecorrigeerd na de tweede controle: met de hand terugzetten is de eerste 7 dagen niet nodig, want de undo in het activiteitenlog werkt ook voor kolomwaarden [13]. Pas daarna blijft alleen "oude waarde -> nieuwe waarde" in het log over en moet je het wel met de hand doen; een oudere forumdraad meldt dat gewiste waarden daar niet aan te klikken of te kopiëren waren. De knop bovenin het scherm (één minuut) verschijnt niet bij kolomwaarden [13]. Wie een bord niet kon bewerken toen het nog actief was, kan het ook niet herstellen; een gids van derden die zegt dat alleen beheerders en de verwijderaar kunnen herstellen, botst met Monday's eigen tekst. Wist een gebruiker een bord uit de prullenbak, dan kan ook een beheerder het niet meer terughalen (forumdraad). Reviews noemen Monday overweldigend voor nieuwe gebruikers [15]; een partner raadt aan templates eerst over te slaan [21]. De sneltoetsenlijst opent ook als je een vraagteken typt in een notitie of update [16][24] (twee forumdraden; of het nog zo is en of het uit te zetten is, is niet bevestigd). Bij een overstap gaat veel verloren, en dat zeggen niet alleen consultants [17][18] maar ook de importdocs van andere apps zelf: de importer van Jira neemt geen mirror-kolommen mee, Notion geen automatiseringen en afhankelijkheden (en kolommen die naar een niet-geïmporteerd bord wijzen, verdwijnen), YouTrack geen dashboards [25] (Notion en YouTrack volgens de samenvattingen in de zoekresultaten; hun adressen kwamen daar niet in voor). Updates gaan niet overal verloren: YouTrack zet ze om in reacties, Notion noemt "Updates (limited)". |
| Notion | Tegen de lege pagina: eerst een vraag waarvoor je het gebruikt, dan passende starttemplates [19]; een nieuwe pagina biedt meteen tabel, bord, lijst of leeg [20]. | "Blanco-pagina-angst": zowel het lege vel als volle templates schrikken af. |

### Patronen

- **Ongedaan maken in twee lagen**: een melding voor het moment, een vangnet voor later. Apps met maar één laag
  schieten tekort.
- **Bevestigingen alleen bij het echt onomkeerbare**, en ook daar een snelle route voor wie het zeker weet.
- **Direct gedrag is architectuur, niet animatie**, maar wie optimistisch bijwerkt, moet conflicten en mislukte saves
  eerlijk tonen.
- **Sneltoetsen leer je op het moment dat je ze nodig hebt.** Een lijst die op een gewone toets reageert, botst met
  typen.
- **Nieuwe gebruikers lopen vast op beide uitersten**: een leeg vel of een overvolle werkruimte. Een korte vraag en een
  kleine, passende start werkt.
- **Bij een overstap gaat vooral verbindend werk verloren**: geschiedenis, koppelingen, automatiseringen. Dat
  bevestigen de importdocs van Jira, Notion en YouTrack zelf, niet alleen consultants.
- **Opt-in voor nieuwe functies** zit bij de gevonden apps in het avatarmenu.
- **Skeletons helpen alleen als ze exact de maat van de echte inhoud hebben** en de interface vertrouwd is.

### Betere oplossing voor Homebase

**1. Eén laag voor ongedaan maken in twee tempo's.** Elke wijziging toont een rustige melding met Ongedaan maken
(Ctrl+Z werkt ook). Grote acties beschrijven precies wat er gebeurde ("Bord Campagnes Q1 met 214 items naar de
prullenbak") en blijven staan tot de volgende actie. Daarachter een terugdraaibare geschiedenis per item en bord, ook
voor gewiste celinhoud. Monday heeft dat laatste ook (undo in het activiteitenlog, ook voor kolomwaarden), maar maar 7
dagen en niet via Ctrl+Z of de knop bovenin; Homebase onderscheidt zich dus door één route (melding, Ctrl+Z en
geschiedenis werken voor alles hetzelfde) en een langere termijn, niet door "celinhoud kan überhaupt terug". Ctrl+Z
maakt alleen je eigen acties ongedaan; heeft een collega intussen hetzelfde veld
gewijzigd, dan zegt Homebase dat in plaats van eroverheen te schrijven. Wie mag herstellen, volgt de rechten op het
bord, in app, API en MCP gelijk. Op mobiel, waar Ctrl+Z niet bestaat en het toetsenbord een melding kan bedekken,
staat Ongedaan maken boven het toetsenbord en in de activiteit. Meldingen worden aangekondigd aan schermlezers.
- Principe: 4 (en 3).
- Risico: overstappers verwachten een dialoog bij verwijderen en zoeken de prullenbak onder hun avatar. Noem hem daar
  "Prullenbak", maak hem vindbaar via Ctrl+K, en laat grote meldingen langer staan.

**2. Sneltoetsen leren uit eigen gedrag, met een plafond.** De toets staat in de tooltip en naast elke actie in
Ctrl+K. Bij de derde keer dezelfde actie met de muis één keer een onopvallende tip, hooguit één per dag, per stuk weg
te klikken en in één keer uit te zetten. Toetsen zonder modifier en `?` werken nooit in een tekstveld. Het overzicht
is doorzoekbaar en toont eerst de tien toetsen die bij jouw gebruik horen. Let op toetsenbordindelingen (`?` vraagt
Shift) en op botsingen met browser en desktop-app (sneltoetsen in het menu van de desktop-app moeten meegaan).
- Principe: 5 (en 3).
- Risico: muisgebruikers voelen tips als gezeur. Nooit blokkerend, de muis blijft de standaard.

**3. De eerste minuut per team.** Homebase kent je team al en stelt hooguit één vraag. Daarna Mijn werk met het bord
van je team al gevolgd en een invoerveld met de cursor erin: "Wat ga je vandaag doen?". Borden van andere teams pas
via zoeken of "Alle borden". Kleine starttemplates (twee of drie blokken of kolommen met hint). Een teamleider kan een
"eerste week"-lijst klaarzetten die nieuwe collega's automatisch krijgen.
- Principe: 1 en 2.
- Risico: verborgen borden lijken op verloren toegang ("waar is het bord van Paid?"). "Alle borden" is altijd één klik
  of één Ctrl+K weg, en dat staat erbij.

**4. Een overstap zonder verlies, plus een "Waar is…?"-vertaler.** De import neemt Updates mee als reacties (met
auteur en datum) en zet mirror-kolommen om in echte koppelingen, voor zover de huidige import dat nog niet doet. Na
afloop een lijst van wat niet is overgekomen, met per regel "opnieuw maken". Ctrl+K kent Monday-woorden ("My Work",
"pulse", "mirror", "board", "workspace"). Mijn werk laat geen items stil verdwijnen; een eventuele grens om
prestatieredenen is zichtbaar en uitgelegd, nooit stil. Monday's eigen help bevestigt dat items er na 4 maanden
zonder wijziging uit vallen en dat er een grens is van 1000 items en 50 borden; overstappers zijn dus gewend aan werk
dat ongemerkt wegvalt.
- Principe: 2 en de noordster "nooit zoeken, nooit onthouden".
- Risico: een omgezette kolom die net anders werkt, kost vertrouwen. Toon "was in Monday: mirror-kolom" tot iemand het
  heeft weggeklikt. Vergeet ook niet wat overstappers juist positief missen (kleurrijke statuslabels, Monday-mails, de
  mobiele app met meldingen); dat is niet onderzocht.

**5. Direct zonder verspringen, en nieuwe functies via Labs.** Elke bewerking meteen lokaal, zonder spinner; mislukt
opslaan, dan springt de waarde zichtbaar terug met "Niet opgeslagen, opnieuw proberen". Skeletons alleen bij het eerste
laden, met exact de maat van de echte rij, kaart of kolom. Nieuwe functies eerst in "Labs" in het avatarmenu, per
persoon aan te zetten, en gedeelde functies per team.
- Principe: 6, 4 en 3.
- Risico: verschillende Labs per collega geven een verschillende interface; stagiairs die elkaar helpen raken in de
  war. Gedeelde functies per team en een klein label per Labs-functie.

### Nog te controleren

- Monday Mijn werk: of items met de standaardstatus (grijs, leeg) wegvallen als "Hide done items" aan staat (alleen
  een communitydraad van zo'n twee jaar oud).
- Hoe vaak Superhuman's tip na een muisactie verschijnt (idee 2), en Linear's offline-gedrag bij conflicten (de docs
  zeggen alleen dat de aanmaakdatum van een wijziging niet wordt gecontroleerd; of de laatste schrijver wint, is
  niet gevonden).
- Echte overstapverhalen van gebruikers (bijvoorbeeld reviews gefilterd op "switched from monday"); nu komt de lijst
  vooral van consultants en concurrenten.

### Bronnen

1. https://linear.app/docs/offline-mode
2. https://linear.app/now/rebuilding-delta-sync-read-path
3. https://linear.app/changelog/2021-03-25-keyboard-shortcuts-help
4. https://unsung.aresluna.org/linears-visual-key-feedback
5. https://www.candu.ai/blog/linear-onboarding-teardown
6. https://help.superhuman.com/article/478-superhuman-command
7. https://review.firstround.com/superhuman-onboarding-playbook/
8. https://culturedcode.com/things/support/articles/4562654/
9. https://culturedcode.com/things/support/articles/2803595/
10. https://support.google.com/mail/answer/2645922?hl=en
11. https://material.io/components/snackbars
12. https://alistapart.com/article/neveruseawarning
13. https://support.monday.com/hc/en-us/articles/360011810600-Can-I-undo-something-
14. https://support.monday.com/hc/en-us/articles/115005312729
15. https://g2.com/products/monday-com/reviews
16. https://community.monday.com/t/turn-off-keyboard-shortcuts-cheat-sheet/96930
17. https://altosio.com/monday-to-asana-migration-the-challenges-with-custom-fields/
18. https://www.upsys-consulting.com/en/blog/monday-to-clickup-migration
19. https://onboardme.substack.com/p/how-notion-solved-the-blank-page-product-strategy-deepdive
20. https://www.notion.com/help/guides/creating-a-page
21. https://thedigitalprojectmanager.com/partner-spotlight/monday-com/how-to-implement-monday/
22. https://wiki.mozilla.org/UsabilityDesignPatterns/UndoNotConfirmation
23. https://culturedcode.com/things/support/articles/2967034/
24. https://community.monday.com/t/turn-off-keyboard-shortcuts-cheat-sheet/96930 (en de draad "Disable shortcut cheat sheet")
25. https://support.atlassian.com/jira-software-cloud/docs/import-data-directly-from-monday-into-jira/

---

## Wat dit betekent voor de vlaggenschepen

Over de vraagstukken heen komen steeds dezelfde bouwstenen terug: één parser voor gewone taal, één manier van
ongedaan maken, één "later" dat terugkomt, één palet dat de context kent. Dat zijn de ideeën die de sprong kunnen
maken van "net zo goed als Monday" naar "denkt een stap vooruit". Hieronder zeven kandidaten. De meetbare ambities
zijn voorstellen voor doelen, geen gemeten cijfers; ze moeten nog een nulmeting krijgen.

| # | Kandidaat | Bouwt op | Principes | Meetbare ambitie |
|---|---|---|---|---|
| 1 | **Overal vastleggen.** Eén invoerregel met chips en een zichtbare bestemming, overal te openen met één sneltoets (web), een systeembrede sneltoets (desktop), een +knop (mobiel) en een iOS-opdracht. Eén Nederlandse parser voor Notities, Mijn werk, borden en het palet. | H1 idee 1-4, H4 idee 2, H9 idee 2 en 4 | 1, 2, 4, 5 | Van gedachte tot vastgelegd item in minder dan 5 seconden, vanaf elke plek; minder dan 5% van de herkenningen wordt teruggedraaid; aandeel items met een datum of persoon bij het aanmaken stijgt. |
| 2 | **Vandaag als cockpit.** Te laat altijd open met één bulkactie, een zachte grens op Vandaag, een eigen plandag naast de bordeadline, en "Even doorlopen" in toetsen of met een voorstel van Homebase. | H2 idee 1-3 en 5 | 2, 3, 5 | Binnen 10 seconden na openen weten wat vandaag telt; triage in minder dan 30 seconden; het aantal te-late items per persoon daalt week op week; nul gemiste items door ingeklapte groepen. |
| 3 | **Later dat terugkomt.** Eén mechaniek voor Inbox, Mijn werk en notities: een moment én "of eerder als er iets gebeurt", met een zichtbaar overzicht "Later" en de reden waarom iets terug is. | H3 idee 2, H2 idee 2, H9 idee 1 | 2, 4, noordster "nooit onthouden" | Geen enkel geparkeerd item zonder terugkeermoment; meer dan 80% van wat terugkomt, wordt binnen een dag afgehandeld. |
| 4 | **Alles terug te draaien.** Eén laag voor ongedaan maken: melding plus geschiedenis, ook voor celwaarden, bulk en vanaf een ander apparaat, met een eerlijke conflictregel en dezelfde rechten in app, API en MCP. | H5 idee 1 en 3, H4 idee 4, H10 idee 1 | 4, 3 | Nul bevestigingsdialogen behalve "prullenbak legen"; elke actie in één stap terug te draaien, ook na herladen; geen supportvragen meer over "kwijtgeraakte" data. |
| 5 | **Ctrl+K die doet.** Een palet dat eerst de context toont, acties met argumenten als chips uitvoert, het team kent, Monday-woorden begrijpt en nooit "niets gevonden" zegt. | H4 idee 1-5, H10 idee 4 | 2, 5, 1, noordster "nooit zoeken" | Een groeiend deel van de bewerkingen gaat via het palet of een sneltoets (doel te bepalen na nulmeting); nul zoekopdrachten die eindigen zonder actie of resultaat. |
| 6 | **Inbox per onderwerp naar nul.** Eén regel per item, drie toetsen, antwoorden zonder weg te gaan, automatisch afhandelen als je de update elders al las, en standaard "Voor jou". | H3 idee 1, 3 en 5, H9 idee 3 | 3, 4, 5 | Het aantal regels in "Voor jou" per persoon per dag is een fractie van het aantal losse gebeurtenissen; mediane tijd van melding tot afgehandeld daalt; geen dubbele plekken voor meldingen. |
| 7 | **De app kent je team.** Een zijbalk die plat is bij één team, een startindeling per team, een Recent die zichzelf onderhoudt, en een eerste minuut waarin een nieuwe stagiair zonder hulp iets nuttigs doet. | H8 idee 1, 4 en 5, H10 idee 3, H7 idee 4 | 2, 3, 1 | Een nieuwe stagiair maakt binnen 1 minuut na de eerste keer inloggen een to-do of item, en vindt het eigen teambord zonder hulp; nul vragen "waar is mijn werkruimte?" in de eerste week. |

**Wat eerst moet gebeuren.** De tweede controleronde heeft de meeste Monday-claims over ongedaan maken en Mijn werk
bevestigd of gecorrigeerd. Voor kandidaat 4 betekent dat: Monday kan celwaarden wel terugdraaien, maar alleen via
het activiteitenlog en maar 7 dagen. De belofte aan overstappers is dus "één route voor alles, en langer", niet
"eindelijk terug te draaien". Voordat een kandidaat wordt gekozen, moeten de resterende claims onder "Nog te
controleren" nog worden nagekeken, vooral het meldingencentrum van Monday (groepering, snooze, gelezen bij
antwoorden) waar kandidaat 6 op leunt, en de Quick Search-toets van Monday (Ctrl+B of Ctrl+K) voor kandidaat 5. En
waar het onderzoek een hypothese is ("door wie" als ingang voor gedeelde notities, de volgorde in Vandaag, de
veegrichting op mobiel), hoort een korte test met een paar stagiairs.
