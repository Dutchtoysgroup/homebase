# UX-visie en plan: van audit naar een Homebase die een stap vooruit denkt (fase 3)

Stand: 19 december 2026, Homebase 1.67.1. **Goedgekeurd door de eigenaar op 19 december 2026: alle aanbevelingen
uit hoofdstuk 6**, plus de spelregel "De muis verliest nooit iets" (1.4). Alles wat een besluit van de eigenaar
vroeg, staat genummerd in hoofdstuk 6 en wordt in de tekst aangeduid als **[besluit n]**.

**Uitgevoerd op 23 december 2026 (versie 1.76.0).** Wat er is, wat niet en de metingen M1 tot en met M7 staan in
[ux-oplevering/batch-10.md](ux-oplevering/batch-10.md). De proeven met collega's uit hoofdstuk 7 moeten nog.

Verwijzingen: bevindingen uit de audit als MW-1, IB-3, BO-2 enzovoort ([ux-audit.md](ux-audit.md)); het onderzoek
als "onderzoek H3 idee 2" (hoofdstuk 3, idee 2) en "kernles 5" ([ux-onderzoek.md](ux-onderzoek.md)).

---

## 1. Visie en hoe dit document tot stand kwam

### 1.1 Visie

Voor een collega die uit Monday komt, ziet Homebase eruit zoals ze het kent: dezelfde borden, groepen, labels en
datumgroepen in Mijn werk. Het verschil merkt ze aan wat er niet meer gebeurt. Een nieuwe to-do verdwijnt niet in een
dichtgeklapt vak, een melding blijft niet ongelezen nadat ze hem op het bord las, en een verkeerde klik kost geen
"weet je het zeker?", want alles is met één toets terug te draaien. Wat ze typt, komt op de plek waar ze typt, en ze
ziet vóór Enter waar dat is. Wat ze "voor later" wegzet, komt terug op het moment dat ze koos, of eerder als er iets
gebeurt. 's Ochtends staat bovenaan een voorstel voor de dag, met bij elk punt de reden. Wie wil vliegen, doet alles
met het toetsenbord en Ctrl+K; wie dat niet wil, merkt er niets van.

Daaronder komt één Fundament: één rij, één invoer, één ongedaan maken, één lijst met commando's en toetsen, in plaats
van zeven schermen die elk hun eigen oplossing hebben. Ambitieuze functies gaan eerst via Homebase Labs naar de
eigenaar, dan naar een paar collega's, en pas daarna naar iedereen.

| Noordster | Waar het waargemaakt wordt |
|---|---|
| "nooit iets onthouden" | Vlaggenschip 1, Inbox naar nul: later met een moment en een voorwaarde |
| "nooit twijfelen wat je nu moet doen" | Vlaggenschip 2, Dagstart: een voorstel met redenen |
| "nooit zoeken" en "vastleggen kost nul moeite" | Vlaggenschip 3, Eén regel, juiste plek; plus het Fundament en de zijbalk per team |

### 1.2 Hoe dit document tot stand kwam

1. **Audit** ([ux-audit.md](ux-audit.md)): Homebase 1.67.1 doorgelopen met demodata en twee persona's (Sanne en
   Nieuwe Collega), op 1440 x 900 en 390 x 844, met meetscripts voor verspringen, toetsaanslagen en posities. Elke
   bevinding heeft een id, een oorzaak in de code en bewijs.
2. **Onderzoek** ([ux-onderzoek.md](ux-onderzoek.md)): hoe Things, Linear, Monday, Todoist, Superhuman, Raycast, Arc
   en andere apps dezelfde vraagstukken oplossen, met bronnen en twaalf kernlessen.
3. **Drie onafhankelijke ontwerpen**, elk vanuit een andere invalshoek: *overstap* (de collega die net uit Monday
   komt: maximale winst, minimaal zichtbaar), *noordster* (de grootste sprong die Homebase eigen maakt) en
   *bouwbaar* (zo veel mogelijk voortbouwen op wat er is, met omvang en afhankelijkheden).
4. **Twee juryleden.** De gebruikersjury (een productlead die de collega's kent) gaf overstap 51 punten, bouwbaar 50
   en noordster 46, koos als vlaggenschepen Inbox naar nul, Dagstart en Eén regel, juiste plek, en Inbox naar nul als
   eerste prototype. De technische jury is bij het samenvoegen gedaan: een steekproef van zestien beweringen uit de
   ontwerpen, nagelopen in `src/` en `desktop/src/` (1.3).
5. **Samenvoegen.** Basis is het ontwerp *overstap*. Daarop zijn de sterkste ideeën van de andere twee geënt (de
   regelset en meetlat van Dagstart uit *noordster*, de spelregel "stil verbeteren of merkbaar anders" en de bouwroute
   van het vastleggen uit *bouwbaar*), en de zwakke plekken die de jury noemde zijn opgelost.

### 1.3 Wat de technische toets veranderde

| # | Bewering in een ontwerp | Wat de code zegt | Gevolg in dit plan |
|---|---|---|---|
| T1 | "Later" kan op de tabel `reminders` (noordster, bouwbaar) | `reminders` heeft één rij per persoon per item (primaire sleutel `user_id, page_id`, `schema.ts:804-814`). Later zou je eigen herinnering op dat item stil overschrijven, en meldingen over een ruimte hebben geen item. | Later voor meldingen staat in `notifications.details` (bestaat, jsonb). `reminders` alleen voor "herinner me" in Mijn werk, met de tekst "vervangt je herinnering van do" als die er al is. |
| T2 | "Of eerder als er iets gebeurt" vraagt een kolom `wake_on_activity` (noordster D4) | Alle meldingen ontstaan in één functie, `notify()` (`notifications.ts:17`). Daar kan een nieuwe melding over hetzelfde item "later" op de andere opheffen. | Geen migratie nodig voor het prototype. |
| T3 | Bij terugkomen gaat de mail niet opnieuw, "want `mailedAt` staat al" (overstap) | De mail gaat pas na 10 minuten ongelezen en binnen 24 uur (`notification-mail.ts:35-47`). Wie binnen 10 minuten op later zet en binnen een dag terugkrijgt, zou alsnog een mail krijgen. | Bij later ook `mailedAt` zetten. |
| T4 | De Inbox toont terugkomers bovenaan | De lijst sorteert op `createdAt` (`notifications.ts:106-138`). | De nieuwe Inbox zet terugkomers in een eigen blok "Terug van later", gesorteerd op het terugkeermoment. |
| T5 | De groepering van de terugblik is herbruikbaar (`return-summary.ts:75-89`) | Die groepeert itemactiviteit en vragen, niet meldingen. | Groeperen van meldingen per item (met bladeren per groep, niet per melding) is nieuw werk: omvang M. |
| T6 | Gelezen meldingen blijven bewaard | Het onderhoud verwijdert gelezen, niet-bewaarde meldingen na 180 dagen (`maintenance.ts:30, 75-77`). | Later kan hooguit 90 dagen vooruit. |
| T7 | Bulk moet zich aankondigen, en "klik buiten de selectie wist hem" (overstap) | Homebase past een celbewerking nooit toe op de selectie; bulk gaat alleen via de bulkbalk (`BulkBar.tsx:58-61`). Het Monday-ongeluk (kernles 8) bestaat hier niet. | Het selectiegedrag blijft zoals het is. Alleen de bulkbalk noemt het aantal. |
| T8 | Ctrl+Z op het bord draait een oudere stap terug (BO-2) | Stapel van 20 per bord (`useDatabase.ts:78-84`); celwijzigingen komen er niet op (BO-4), dus Ctrl+Z pakt de laatste stap die er wel op staat. | Fout, los van Labs: celwijzigingen en subitems op de stapel **[besluit 2]**. |
| T9 | "Gelezen volgt wat je doet" is klein | `markUpdatesSeen` schrijft alleen `update_reads` (`comments.ts:187-194`). | Klopt: omvang S, los van Labs **[besluit 1]**. |
| T10 | `createActionItem` doet bord, personen en datum (bouwbaar) | Klopt (`action-items.ts:50`): het weigert een to-do voor een ander en vraagt dan om een bord. Het neemt id's, dus de keuzelijsten bij `#` en `@` moeten id's leveren. | Vlaggenschip 3 bouwt hierop. |
| T11 | Het desktopvenster laadt `/vastleggen?venster=1` met een instelbare sneltoets | Klopt (`desktop/src/main.ts:287-319`). | Vlaggenschip 3 vraagt geen nieuwe desktop-build. |
| T12 | `quick_capture` leest geen datums (NT-2) | Klopt (`capture.ts`). | Fout, plus een API-besluit **[besluit 16]**. |
| T13 | Mijn dag zonder deadline raakt morgen kwijt (overstap, bij B-4) | Mijn werk biedt al "overnemen van gisteren" aan (`MyWork.tsx:162`, `carryOver`). | Invoer zonder datumwoord op Mijn dag is veilig **[besluit 42]**. |
| T14 | "Bekijk als" volgt de flags van de bekeken persoon | "Bekijk als" werkt alleen voor testgebruikers (`src/lib/test-users.ts`). | Labs testen we met testgebruikers; echte collega's kan niemand "als" bekijken. |
| T15 | `labs:<user-id>`-sleutels in `app_settings` (noordster) | `app_settings` is "door beheerders aan te passen" (`schema.ts:764`). | Eén sleutel `labs`; een tester kan alleen zijn eigen id in de uit-lijst zetten, via één smalle serverfunctie. |
| T16 | Dagstart: P/W bij bord-items (bouwbaar) | "Niet meer van mij" wijzigt de personenkolom voor het hele team; "geparkeerd" haalt een bord-item uit Te laat. | Vervalt: bord-items blijven in Te laat, met een label "herinnering ma". |

### 1.4 Spelregels

- **De muis verliest nooit iets.** Toetsen komen erbij, er gaat niets af. Elke actie heeft een zichtbare route met de
  muis: een knop, een menu-item of een klikbare chip. De sneltoets staat in de tooltip en in Ctrl+K, nooit als enige
  weg. Een knop die pas bij hover verschijnt, mag alleen als dezelfde actie ook in het rijmenu (⋯) of het
  contextmenu staat; op een touchscherm geldt hetzelfde via aantikken. Lettertoetsen werken nooit in een tekstveld, en
  wat een toets doet, is met Ongedaan maken (knop én Ctrl+Z) terug te draaien. Er komen geen tips of pop-ups na een
  muisklik. **Controle per batch:** elke nieuwe of veranderde actie wordt met alleen de muis doorgelopen (vinden en
  uitvoeren, zonder toetsenbord), en het resultaat staat bij de voor/na-screenshots.

- **Stil verbeteren of merkbaar anders** (uit *bouwbaar*). Wat een fout herstelt of iets toevoegt zonder bekend
  gedrag te veranderen, gaat zonder flag naar iedereen: uitlijning, niet verspringen, ongedaan maken waar het
  ontbrak, toetsen waar er geen waren, tellers die kloppen. Wat merkbaar anders is (een andere standaard, een andere
  opbouw van een scherm, alles wat zichtbaar verandert aan bord of zijbalk) gaat via Labs of wordt eerst voorgelegd.
- **Een flag schrijft alleen in bestaande vormen.** Wat met een flag gemaakt wordt, kan de app zonder flag lezen.
  Daardoor is een flag uitzetten altijd veilig, direct en zonder uitrol.
- **De huisregels gelden voor elke batch.** Alles wat een gebruiker kan, kan ook via de API en de MCP
  (`src/lib/api/tools.ts`), met dezelfde rechtencontrole. Elke nieuwe of aangeraakte tekst gaat via `t()` in
  `src/lib/teksten.ts`, in gewone taal en met de woordenlijst (notitie, to-do, item, subitem, update). Elke batch
  verhoogt de versie, zodat de desktop-apps meegaan; raakt hij sneltoetsen, menu's of de brug, dan ook `desktop/src`.

---

## 2. Per onderdeel: Strak, Slim, Onderscheidend

**Strak** = wat schuurt, opgelost tot het niveau van Linear (vooral Fundament, meestal zonder flag). **Slim** = de app
anticipeert en neemt stappen uit handen. **Onderscheidend** = wat de referentie-apps niet goed doen. Per onderdeel
staat ook welke Monday-gewoonte geraakt wordt en hoe die heel blijft.

### 2.1 Mijn werk ("begin mijn dag en weet wat er moet")

**Strak**

- **Een nieuwe to-do verdwijnt nooit meer.** "Offerte Box nasturen" + Enter: de rij staat er meteen (geen alleen-lezen
  veld), licht kort op in het vak waar hij landde, en onderin staat "Op Mijn dag · Openen · Ongedaan maken". Wat je na
  Enter doortypt, gaat niet verloren. Zonder datumwoord komt de to-do op Mijn dag zonder deadline, met een grijze chip
  "Mijn dag" die je met Backspace weghaalt **[besluit 42]**. (MW-1, MW-2, MOB-10; onderzoek H1 idee 1)
- **Eén rijraster.** Vinkje, titel, bord, status en datum staan in elke rij op dezelfde plek. De deadline staat altijd
  rechts op één lijn, ook bij een statuslabel en ook in een rij die nog wordt opgebouwd. Knoppen die bij hover
  verschijnen, hebben vaste ruimte. (MW-4, MW-6, audit 4.1)
- **Vandaag boven de vouw.** De kop wordt één regel, het landschap een lage band naast de begroeting, één tabrij in
  plaats van twee, "Terug na afwezigheid" alleen na echte afwezigheid. De eerste rij van Vandaag staat op desktop
  onder 500 px en op de telefoon onder 700 px (nu 1080 en 1448 px) **[besluit 38]**. (MW-5, MW-14, MOB-4)
- **Tellers spreken elkaar niet tegen**: strook en vak zeggen allebei "8 te laat" en bedoelen dezelfde week.
  (MW-15, MW-16, MOB-11)
- **Alles terug te draaien**: datum zetten, hernoemen, toevoegen, van Mijn dag halen, "Vandaag klaar". (MW-9)

**Slim**

- **Toevoegen binnen een vak neemt de context mee.** Onder "Morgen" krijgt een to-do morgen; onder een item blijft
  een to-do bij dat item staan, ook met een eigen datum (dan met een datumchip "vr"). (MW-12; onderzoek H1 idee 2)
- **Slimme invoer in gewone taal**: "Banner checken morgen 14:00 !hoog" toont vóór Enter drie chips. Een chip
  aanklikken of Backspace erna maakt hem weer tekst, alleen voor deze regel. Met vlaggenschip 3 haalt dezelfde regel
  ook bord en persoon eruit: "Stef bellen vrijdag #Campagneplanning @Nikita" toont "Item op Campagneplanning › Deze
  week · vr 25 dec · Nikita". (MW-3, MW-17; kernles 2)
- **Korte triage voor wat te laat is of geen datum heeft**: "8 te laat · Alles naar vandaag · Doorlopen", altijd
  open. Bij bord-items zegt de knop eerlijk "De deadline verandert voor het hele team"; ernaast staat "Alleen voor mij:
  herinner me morgen", waarbij op het bord niets verandert **[besluit 9]**. Zonder datum krijgt dezelfde regel als er
  iets nieuws in kwam: "3 zonder datum · Plannen · Parkeren · Weg" (weg alleen bij eigen to-do's). (MW-11; kernles 4)
- **Groepen open of dicht naar wat telt.** Te laat, Mijn dag, Vandaag en Morgen altijd open; Deze week open als er
  iets in staat; Later en Zonder datum dicht met teller en "2 nieuw sinds gisteren", zodat niets stil verdwijnt. Wat
  je zelf open- of dichtklapt, onthoudt Homebase per apparaat in een cookie, dus zonder verspringen. (MW-16; kernles 11)
- **Toetsen zoals in Notities** (de toetsafspraak in 3.2): j/k, Spatie afvinken, D datum, M Mijn dag, L later, T
  invoer. (MW-10)

**Onderscheidend**

- **Dagstart** (vlaggenschip 2): bovenaan één kaart "Voorstel voor vandaag", met per punt de reden ("Kim wacht
  hierop", "stond vrijdag op Mijn dag"), Overnemen met Enter en Doorlopen. (MW-8; onderzoek H2 idee 1, 2 en 5)
- **Parkeren dat terugkomt** (binnen Dagstart): een eigen to-do zonder deadline met L op een dag zetten. Hij staat tot
  dan in een dichte regel "Geparkeerd (4)" onder Zonder datum en komt terug met "Terug: je zei maandag". Technisch een
  to-do met een herinnering, dus geen nieuw datamodel. (onderzoek H2 idee 4, kernles 5)
- **"Wacht op jou"** als klein label bij items waar een collega jou in een update iets vraagt (de vragen die de
  terugblik al vindt). De volgorde verandert daardoor niet. (onderzoek H2 idee 5)

*Monday-gewoonte.* De datumgroepen (Te laat, Vandaag, Deze week, Volgende week, Later, Zonder datum) houden hun naam
en volgorde. Een groep verdwijnt nooit: dicht betekent altijd met teller. Te laat klapt nooit dicht; dat was in Monday
juist de klacht (onderzoek H2).

### 2.2 Inbox ("verwerk wat er voor mij is en ga door")

**Strak**

- **Een actieve rij en focus die meegaat.** j/k of pijltjes; na elke actie staat de focus op de volgende regel, nooit
  op de pagina zelf. (IB-1, IB-2)
- **Direct en terug te draaien.** Een afgehandelde regel glijdt meteen weg met "Melding afgehandeld · Ongedaan maken",
  ook bij "Alles gelezen". Mislukt de server, dan komt de regel terug met een melding. (IB-2, IB-11; kernles 6)
- **Geen skelet bij elk bezoek**: de eerste pagina komt van de server mee, de werkbalk heeft een vaste breedte, "Meer
  laden" klapt niet terug, en er is een foutstaat met "Opnieuw proberen". (IB-10, IB-13, FU-7)
- **Kloppende teksten en één teller.** Een zelf gezette herinnering heet "Herinnering: je zei ma 9:00", niet "Morgen
  is de deadline"; de bel gebruikt `t()`; bel, Mijn werk en desktopicoon tonen hetzelfde getal. (IB-12, IB-8)
- **Gelezen volgt wat je doet.** Lees of beantwoord je een update in het itempaneel, via "Updates op jouw werk" of
  "Bijgelezen" in de terugblik, dan is de melding over dat item gelezen, en komt er ook geen mail over. Dit is een
  fout en gaat los van Labs naar iedereen **[besluit 1]**. (IB-3, IB-4)

**Slim**

- **Eén regel per item**: "Black Friday nabeschouwing schrijven · 3 updates, 1 vermelding · Kim, Joost ·
  Campagneplanning · deadline vr". Afhandelen werkt op het hele item; de regel klapt uit naar de losse gebeurtenissen.
  (IB-7; kernles 10)
- **Later met een moment én een voorwaarde.** L (of H) biedt "Vanmiddag · Morgen 9:00 · Maandag · Vóór de deadline
  (do) · Kies…", met standaard aangevinkt "of eerder als er iets nieuws gebeurt". Terug komt het in een blok "Terug
  van later" met de reden: "Je zei maandag 9:00" of "Kim reageerde". (IB-6; kernles 5)
- **Ordenen, niet verbergen.** Vermeldingen, vragen en toewijzingen staan bovenaan; de rest volgt eronder. Er komt
  geen aparte bak "Ook gebeurd". (IB-5; kernles 11)

**Onderscheidend**

- **Antwoorden zonder weg te gaan.** R klapt de regel uit met de laatste twee updates, status, eigenaar en deadline
  plus een antwoordveld. Ctrl+Enter verstuurt, handelt af en gaat naar de volgende. Er is één snelknop "Ik pak het
  op" (zet jou in de personenkolom, alleen als je mag bewerken, met Ongedaan maken) **[besluit 24]**. (IB-14, IB-17)
- **Openen zonder de Inbox kwijt te raken**: Enter opent het item in het zijpaneel; Esc brengt je terug op dezelfde
  regel, met hetzelfde filter. (IB-9)
- **Een nul-staat die vooruitwijst**: "Alles afgehandeld. 1 komt do terug · 3 dingen voor vandaag in Mijn werk".
  (IB-16)

Slim en Onderscheidend samen zijn vlaggenschip 1 en het eerste prototype.

*Monday-gewoonte.* De tabbladen voor vermeldingen, toewijzingen en Bewaard blijven, net als het ⋯-menu per regel.
"Afgehandeld" heet altijd "Melding afgehandeld", zodat niemand het verwart met de status Klaar van het item.

### 2.3 Borden ("werk zoals ik gewend ben, alleen sneller")

De vorm blijft Monday: gekleurde groepen met teller, statuslabels als vlak, batterij, Persoon-filter, "+ item
toevoegen" onder elke groep, subitems, bulkbalk, itempaneel met Updates eerst. Alles hieronder is gedrag, behalve
waar een besluit staat.

**Strak**

- **Ctrl+Z draait altijd je laatste stap terug**, ook een celwijziging; een verwijderd item met subitems komt in één
  stap helemaal terug. Fout, los van Labs **[besluit 2]**. (BO-2, BO-3, BO-4)
- **Status, datum en persoon met het toetsenbord.** Enter opent het celvenster met de focus erin, pijltjes kiezen,
  typen zoekt, Enter zet, Esc sluit en de cel houdt de focus. Eén afspraak voor alle celvensters, naar het voorbeeld
  van `RelationPicker`. De celfocus is zichtbaar, alleen bij toetsenbordgebruik **[besluit 31]**. (BO-6, BO-16)
- **Geen wachten en geen "weet je het zeker?".** Toevoegen, archiveren en plaatsen zijn optimistisch. De vijf
  `confirm()`-vragen op het bord worden een melding met Ongedaan maken, pas als dat voor die actie werkt
  **[besluit 47]**. (BO-7, BO-8, FU-5)
- **Wat bij elkaar hoort, telt hetzelfde**: groepsvoet en groepskop met dezelfde telling en datumnotatie; een item van
  een ander bord als gewone rij **[besluit 26, 27]**. (BO-12, BO-14)

**Slim**

- **Een nieuw item blijft zichtbaar.** `defaultsFromView` gaat ook in de hoofdtabel werken en kent "Mijn items" en het
  Persoon-filter. Past het item toch niet in het filter, dan blijft het staan tot je wegklikt **[besluit 29]**.
  (BO-1; onderzoek H5 idee 4)
- **"+ item toevoegen" begrijpt datum en persoon, alleen als je ze typt**: "Banner checken morgen @Sanne" toont twee
  chips; een regel zonder herkenning werkt precies zoals Monday **[besluit 30]**. Shift+Enter maakt meteen het
  volgende item. (BO-5, BO-11)
- **"+ Nieuw item" bovenaan** zet een rij bovenaan de eerste groep met de naam in bewerkstand, zoals Monday, in plaats
  van een naamloze rij onderaan **[besluit 28]**. (BO-9, MOB-9)
- **Ctrl+K kent het bord.** Op een bord staan de bordacties bovenaan ("Nieuw item in Deze week", "Naar groep…"); met
  een open item de acties daarop ("status klaar", "deadline vrijdag", "toewijzen nik"); met rijen aangevinkt de
  bulkacties ("Status voor 12 items…", "Toewijzen aan…", "Naar groep…"). Een bulkactie is één stap in Ongedaan maken,
  en de bulkbalk noemt altijd het aantal. (BO-10, NAV-4; kernles 8)
- **Plakken uit Excel of Teams** in "+ item toevoegen": "5 regels: 5 items maken?", als één stap om terug te draaien.
  (onderzoek H5 idee 2)

**Onderscheidend**

- **Eén route terug, langer dan Monday.** Ctrl+Z, de melding en "Geschiedenis van dit bord" werken hetzelfde. In de
  geschiedenis staat "Zet je 23 wijzigingen van 14:02 terug", gebouwd op `item_activity` en `revert_activity`. Heeft
  een collega intussen hetzelfde veld gewijzigd, dan zegt Homebase dat eerlijk: "Kim wijzigde dit om 14:10; niet
  teruggezet · Bekijk". Monday kan dit alleen via het activiteitenlog (onderzoek H5 idee 1, kernles 7). Per bulkactie
  terugzetten na herladen vraagt een kolom **[besluit 13]**; tot dan per losse wijziging.
- **Typen om te bewerken**: een letter op een geselecteerde cel begint de bewerking, zoals in Excel. (BO-11)

*Monday-gewoonte.* Ctrl+Z op een celwaarde werkt in Monday niet; hier is het pure winst. Selecteren verandert niet
(T7).

### 2.4 Pagina's met blokken ("leg vast en verbind zonder na te denken")

**Strak**

- **Openen verspringt niet**: het laadbeeld krijgt de hoogte van het opgeslagen document; voet, backlinks en knoppen
  verschijnen pas als de editor staat (CLS van 0,064-0,217 naar 0). (PB-1)
- **Enter in de titel zet de cursor op regel 1.** (PB-2)
- **Een opgeruimd slash-menu**: elk blok één keer, eerst de EXIT-blokken (Bord, Kalender, Deadlines, To-do,
  Subpagina), synoniemen ("checklist", "todo", "kop"), gewone Nederlandse hoofdletters. (PB-5, PB-6, PB-14)
- **Fouten als melding, niet als `window.alert`**; Ctrl+Z haalt een net gemaakte to-do of bord weg. (PB-9, PB-11)

**Slim**

- **Ctrl+Enter maakt op elke regel een to-do**, niet alleen op een vinkjesregel. De bestemming staat vóór Enter als
  chip: "To-do voor jou ▾"; met Tab of één klik wordt het "Item op Overleg Marketing › Actiepunten" **[besluit 43]**.
  (PB-3, PB-4)
- **`@` en `[[` openen hetzelfde menu**: eerst Recent en deze ruimte, op een vinkjesregel collega's eerst, `@team`
  werkt ook hier, en als laatste "Nieuwe pagina 'Moodboard winter' maken in Marketing". (PB-7, PB-8, PB-12;
  onderzoek H6 idee 1)
- **"Hoort bij" bovenaan elke pagina** ("Marketing › Campagnes 2027"), met de teamnaam als link. (NAV-12)

**Onderscheidend**

- **"Hier genoemd" groeit mee**: niets bij nul, open met de zin erbij bij één tot drie, één regel "Genoemd in 12
  pagina's en 4 items" bij meer. Alleen wat de lezer mag zien, telt mee. (PB-13; onderzoek H6 idee 2)
- **Een hoverkaart op item- en paginachips**: status, eigenaar, deadline, "Openen in zijpaneel". Tijdens typen alleen
  met Ctrl/Cmd; ook met het toetsenbord bereikbaar. (onderzoek H6 idee 3)
- **Bord- en kalenderblok als venster**: tien rijen of één week, "+ 48 meer · Open bord", een filter dat bij de plek
  past ("mijn items" op een privépagina), laden pas in beeld. (onderzoek H6 idee 4)

### 2.5 Notities & taken ("vind terug wat van mij is en wat met mij gedeeld is")

**Strak**

- **Een datum maakt het een to-do, overal**: in Alles, Postvak In, Snel vastleggen en via `quick_capture` wordt "Box
  bellen morgen !hoog" een to-do voor morgen met hoge prioriteit. Fout, los van Labs **[besluit 4, 16]**. (NT-1,
  NT-2, NT-7, MW-7)
- **Snel vastleggen: Enter bewaart**, Shift+Enter is een nieuwe regel, en annuleren geeft "Concept bewaard ·
  Weggooien" in plaats van "weet je het zeker?". (NT-2, NT-11, MOB-15)
- **Een titel wordt bewaard terwijl je typt**; herladen laat geen "Naamloos" achter. (NT-10)
- **Eén woordenlijst en kloppende lege staten**: to-do, notitie, item; Postvak In (vastleggen) tegenover Inbox
  (meldingen); geen belofte over een veld dat er niet is; de gekozen lijst staat er meteen; op mobiel een lijstkiezer
  in plaats van een strook van 2074 px. (NT-8, NT-9, NT-13, NT-15, NT-16)

**Slim**

- **Eén vaste indeling**: Recent (de vijf notities en lijsten die het laatst gewijzigd zijn, door jou of een
  collega; dat staat al in de database), Vandaag, Volgende 7 dagen en Toegewezen aan mij; dan Mijn lijsten; dan **Gedeeld met mij, per persoon** (avatar en naam als kop, nieuwste
  bovenaan, notities, lijsten én pagina's); dan **Door mij gedeeld**, ingeklapt. Zo zie je wat van jou is, wat met jou
  gedeeld is, door wie, en wat recent was. `list_notes` krijgt dezelfde indeling (`sharedBy` per persoon), zodat de
  API meegaat **[besluit 19]**. "Gedeeld met mij" staat er altijd, ook leeg: "Als een collega iets met je deelt, staat het hier onder
  zijn naam." (NT-4, NT-5, M7; onderzoek H7 idee 1)
- **Overal hetzelfde label**: Ctrl+K noemt een gedeelde notitie "Notitie · van Nikita" en opent hem op dezelfde plek
  als de zijbalk. (NT-14, NAV-8)
- **Neutraal begin voor nieuwe collega's**: Postvak In, To-do en Algemeen; de marketinglijsten alleen via het
  startpakket van Marketing; Notities start op Postvak In met de invoer gefocust **[besluit 39, 40]**. (NT-3, NT-6,
  NC-1)

**Onderscheidend**

- **Laten zien waar het landt**: na delen staat er "Nikita ziet dit nu onder Gedeeld met mij › Sanne"; gedeelde dingen
  krijgen een kleine stapel van hooguit twee avatars; in het deelmenu één regel: "Delen = meelezen en -bewerken. Wil
  je dat iemand iets doet? Wijs het toe." (onderzoek H7 idee 5)
- **"Nieuw voor mij"**: een stip bij gedeelde dingen die een ander sinds je laatste bezoek wijzigde, en een slimme
  lijst met alleen die dingen. Vraagt per persoon "gezien"-opslag, dus pas na de meting van M7 **[besluit 14]**.
  (onderzoek H7 idee 3)

### 2.6 Navigatie en zijbalk ("ik weet altijd waar ik ben en hoe ik ergens kom")

**Strak**

- **Niets verspringt**: open en dicht in de zijbalk gaat via een cookie, net als de breedte al doet; de actieve link
  schuift in beeld; de teampagina heeft een actieve staat en een kruimelpad met links. (NAV-9, NAV-12, NAV-13)
- **Ctrl+K liegt niet**: nooit "Niets gevonden" voordat hij zocht; wat de app al kent, staat er meteen; ⌘K op een Mac
  en geen toets op een telefoon. (NAV-6, NAV-10)
- **Een skip-link "Naar de inhoud" en een `<main>`**: van 65 à 77 Tabs naar 1 tot de eerste taak. (IB-1, FU-3)
- **Het mobiele menu** zonder dubbel logo en dubbele bel, met de sluitknop in de duimzone. (NAV-15, MOB-8)

**Slim**

- **Het team is weer een container.** Per team één sectie, eerst de borden in hun mappen, dan de pagina's. Elk team
  staat één keer in de zijbalk. Wie in één team zit, ziet de teamnaam als rustige kop zonder inklapknop en de borden er
  direct onder: geen extra klik. Bij meer teams is elke kop inklapbaar en klapt het team van het open bord vanzelf
  open **[besluit 33]**. (NAV-1, NAV-2, NC-2, audit 4.3; kernles 12)
- **"Gedeeld met mij" als één vaste regel bovenin**, onder Notities & taken, die het overzicht per persoon uit 2.5
  opent. Elke gedeelde notitie is zo twee klikken weg **[besluit 34]**. (M7, NT-4)
- **Ctrl+K voert acties uit en weet waar je bent**: eerst de context (dit bord, dit item), dan resultaten, dan
  commando's. Hij kent schermen ("instellingen", "focus", "archief", "uitloggen"), teams, mensen en Monday-woorden
  ("My Work", "board", "pulse"). (NAV-3, NAV-4, NAV-5, NAV-14; onderzoek H4 idee 1, 5)

**Onderscheidend**

- **Eén commandoregister voedt alles**: zijbalk, Ctrl+K, sneltoetsen, het ?-overzicht, tooltips en het Ga-menu van de
  desktop-app. Elke actie in Ctrl+K toont zijn toets; G gevolgd door M, I, N of B springt naar Mijn werk, Inbox,
  Notities of Borden. Zo leer je toetsen in context, niet uit een lijst. (NAV-10, FU-3; kernles 9)
- **Argumenten als chips in Ctrl+K**: "toewijzen nik" wordt na Tab de chip "Nikita Jansen", daarna "deadline
  vrijdag". Dezelfde parser als het vastleggen. (onderzoek H4 idee 2)

### 2.7 Mobiel, de PWA ("even snel afhandelen tussendoor")

**Strak**

- **Tikdoelen van 44 px zonder ander uiterlijk**: bij `pointer: coarse` groeit het raakvlak, niet het icoon. (MOB-1,
  MOB-2, IB-15)
- **Vandaag eerst**: Mijn dag en Vandaag bovenaan, "Updates op jouw werk" direct eronder in plaats van op 3913 px.
  (MOB-4, MW-13)
- **Teksten voor de telefoon**: geen "Ctrl K", "sleep" of "zonnetje" waar die niet bestaan; de rondleiding wijst niet
  zes keer naar de menuknop; de melding met Ongedaan maken staat boven toetsenbord en onderrand, op één regel. (MOB-7,
  MOB-14, MOB-17)
- **Bordnamen leesbaar**: de iconen in de naamkolom pas bij aantikken **[besluit 32]**. (MOB-3, BO-15)

**Slim**

- **Een + in de duimzone met dezelfde invoer als overal**, vast boven het toetsenbord, met de bestemming van de plek
  waar je bent; het veld blijft open voor de volgende. Manifest-snelkoppelingen "Vastleggen" en "Inbox" (lang drukken
  op het icoon). (MOB-5; onderzoek H9 idee 2)
- **Mijn dag zonder ⋯**: lang drukken op een rij geeft "Op Mijn dag · Morgen · Volgende week". (MOB-7)
- **Een onderbalk** met Mijn werk, Inbox met teller, +, Notities en Menu, alleen op de telefoon en via Labs
  **[besluit 36]**. (MOB-8)

**Onderscheidend**

- **Eén veegtaal in alle lijsten** (Mijn werk, Inbox, Notities; niet in bordtabellen): rechts vegen = afhandelen
  (to-do afvinken, melding afgehandeld, bord-item naar de klaar-status van dát bord), links vegen = later. Een korte
  veeg toont, een lange voert uit, altijd met Ongedaan maken, nooit verwijderen, vanaf 24 px van de rand
  **[besluit 46]**. (MOB-6; onderzoek H9 idee 1)
- **"Even afhandelen"**: één kaart tegelijk voor wat iets van jou vraagt (Inbox en te laat), met drie grote knoppen
  (Gedaan, Later, Openen). Een pushmelding opent precies die kaart. Dezelfde motor als Doorlopen in Dagstart. (MOB-13;
  onderzoek H9 idee 3)

### 2.8 Dwars door alles: de eerste minuut van een nieuwe collega (M6)

- **De lege Mijn werk is de rondleiding**: drie doe-stappen die zichzelf afvinken ("Typ wat je vandaag gaat doen",
  "Open het bord van je team", "Zet Homebase op je telefoon"), met de cursor al in het veld. (NC-8, NC-10)
- **De startchecklist wordt to-do's met datums** over de eerste week, in Mijn werk; één welkomstplek. (NC-4, NC-6, NC-7)
- **Een startpakket per team** (lijsten, welkomstpagina, checklist), alleen voor nieuwe gebruikers. (NC-1, NT-3)
- **Zonder team: "Bij welk team hoor je?"** als verzoek aan de teamlead, in plaats van het advies "Team maken"
  **[besluit 21, 22]**. (NC-3)
- **Sjabloonteksten via `teksten.ts`**, met een test die faalt bij verwijzingen naar schermen die niet bestaan ("onder
  Overzicht", "To Do"). (NC-5, NC-12)

---

## 3. Spoor 1: Fundament

Het Fundament brengt alle onderdelen op Strak. Het lost de oorzaken uit de dwarsdoorsnede van de audit (hoofdstuk 6)
in één keer op. Het gaat naar iedereen, behalve waar Labs of een besluit staat.

### 3.1 De bouwstenen

| # | Bouwsteen | Wat de gebruiker merkt | Lost op | Omvang | Bouwt op | Datamodel, API, rechten |
|---|---|---|---|---|---|---|
| F0 | **Homebase Labs** (hoofdstuk 5) | Niets, tot een flag voor hem aan staat | Voorwaarde voor de vlaggenschepen | S | `app_settings`, `getUserCached` | Geen migratie **[besluit 7, 17, 20]** |
| F1 | **Eén rijsysteem**: een `Rij` met vaste vakken (vinkje, titel, context, status, datum, acties) als CSS-grid, ook voor de tijdelijke rij en het skelet; onzichtbare knoppen houden hun ruimte; één datumnotatie `formatDay()` ("vandaag", "morgen", "vr 25 dec", rood als te laat) met vaste tijdzone Europe/Amsterdam; één maat voor tikdoelen | Datums op één lijn, niets verspringt bij hover, scrollen of laden; overal dezelfde notatie | MW-4, MW-6, FU-1, FU-8, BO-12, BO-14, NT-15, IB-7, MOB-1, MOB-2, audit 4.1 | M (Mijn werk M, daarna Inbox, Notities, Zoeken, Archief elk S) | Het bordraster, het mobiele grid van Mijn werk | Geen |
| F2 | **Staten per scherm**: per scherm leeg (met uitleg en volgende stap), laden (skelet met de echte maat), fout (met opnieuw), vol, offline; UI-voorkeuren in een cookie zodat de server ze al tekent | Geen sprongen na het laden, geen valse "Niets gevonden", nooit een kale nul | MW-14, MW-16, IB-10, IB-16, PB-1, NT-9, NT-16, NAV-6, NAV-9, NC-10, FU-7 | M | Cookie van de zijbalkbreedte, `Skeletons.tsx` | Geen **[besluit 12]** |
| F3 | **Eén ongedaan-maken-laag**: een app-brede stapel per tabblad (label, terugdraaien, scope, tijd); de melding toont de laatste stap, de stapel blijft ook als de melding weg is; Ctrl+Z buiten tekstvelden pakt altijd je laatste stap; samengestelde acties (item met subitems, bulk, plakken) zijn één stap; conflictregel: alleen terugzetten als de waarde nog is wat jij achterliet; daarna pas de `confirm()`-vragen weg | Eén manier om terug te gaan, overal | MW-9, IB-11, BO-2, BO-3, BO-4, BO-7, PB-9, NT-11, FU-2, FU-5 | L | `Toast.tsx`, `useUndoShortcut`, `revertActivity`, `restore_row` | Stap 1 zonder; per bulkactie na herladen **[besluit 13]** |
| F4 | **Eén commandoregister**: elke actie één keer beschreven (id, naam via `t()`, synoniemen, toets, waar hij geldt, uitvoeren); voedt Ctrl+K (met context en acties), de sneltoetsen, het ?-overzicht, tooltips en het Ga-menu van de desktop-app; één toetsafspraak (3.2); skip-link en `<main>` | Ctrl+K doet dingen, elke kernactie zonder muis, ? laat zien wat kan | MW-10, IB-1, BO-6, BO-10, BO-11, NAV-3, NAV-4, NAV-5, NAV-10, NAV-11, FU-3, FU-4 | L | `CommandPalette.tsx`, toetsen in Notities (`useNotesController.tsx:899-933`), `RelationPicker` | Geen; desktop-schil **[besluit 48]** |
| F5 | **Eén invoerdienst met chips**: `parseLine(tekst, plek)` als uitbreiding van `parseQuickAdd` (tijd, "3 jan", "eind van de week", "over 2 weken", `!!`); een `Invoerregel` met chips (per stuk terug naar tekst) en één zin "Wordt: …"; standaardwaarden uit de plek (`defaultsFromView` ook in de hoofdtabel, met "Mijn items" en het Persoon-filter); één terugkoppeling ("Op Vandaag · Openen · Ongedaan maken"). `#` en `@` horen bij vlaggenschip 3 | Eén regel en Enter, overal; je ziet vóór Enter wat er gebeurt; de tips beloven niets wat niet werkt | MW-1, MW-2, MW-3, MW-7, MW-12, MW-17, BO-1, BO-5, NT-1, NT-2, NT-7, PB-4, NAV-7, MOB-10, audit 4.2 | L | `parseQuickAdd`, `parseQuickLabels`, `createActionItem`, `quickAddMyWork`, `addTodoForItem`, `capture.ts` | Geen; `quick_capture` **[besluit 16]** |
| F6 | **Snelheid zonder spinners**: één patroon voor optimistisch maken, wijzigen en weghalen met een tijdelijk id op `sync-queue.ts`; geen alleen-lezen velden of uitgeschakelde formulieren; mislukt het, dan springt de waarde zichtbaar terug met "Niet opgeslagen · Opnieuw" | Klikken en het is er: nieuwe pagina, maken in Ctrl+K, toevoegen, archiveren, plaatsen | MW-2, BO-8, FU-6, IB-2, IB-13, NT-10 | M | `sync-queue.ts`, het optimistisch afvinken | Geen |
| F7 | **Eén bron per begrip**: één telregel voor "te laat", één ongelezen-teller (bel, zijbalk, Mijn werk, desktopicoon), gelezen volgt gezien, één betekenis van "gedeeld met mij" | Getallen spreken elkaar niet tegen; geen mail over wat je al zag | MW-15, BO-14, IB-3, IB-4, IB-8, NT-4, NT-5, NAV-8, MOB-11 | M | `notifications.ts`, `notes.ts` (`sharedWithMe`) | Gedrag voor iedereen **[besluit 1]** |
| F8 | **Mobiele basis**: tikdoelen, de plek van de melding, teksten per apparaat, Vandaag eerst, manifest-snelkoppelingen; daarna één veeg-onderdeel met schermlezer-actie | De telefoon voelt niet als een verkleinde desktop | MOB-1 t/m MOB-8, MOB-13, MOB-14, MOB-17, MW-13 | S tot M | `manifest.ts`, `globals.css` | Geen; onderbalk en veegrichting **[besluit 36, 46]** |
| F9 | **Woorden en teksten**: elke nieuwe of aangeraakte tekst via `t()` met de woordenlijst; een test op verwijzingen naar schermen die niet bestaan | Wat de app zegt, klopt | NC-5, NC-12, NT-8, PB-14, IB-8, IB-12, NAV-7 | S, doorlopend | `teksten.ts` | Geen |
| F10 | **Team als container en startpakket**: de zijbalk per team, "Gedeeld met mij" bovenin, startpakket per team, eerste login zonder team | Je ziet je team; een nieuwe collega begint goed | NAV-1, NAV-2, NC-1 t/m NC-13, NT-3, M6, M7 | M | `BoardNav`, `PageTree`, `board-nav-model.ts`, `provisionWorkspace` | **[besluit 11, 21-23, 33, 34, 39-41]** |

### 3.2 Eén toetsafspraak voor alle lijsten

De gebruikersjury zag in de ontwerpen botsende toetsen (x tegenover E, 1/2/3 tegenover V/M/D, D voor twee dingen).
Daarom één afspraak, uit het commandoregister, en gelijk aan wat Notities nu al doet:

| Toets | Betekenis | Waar |
|---|---|---|
| j/k of ↑/↓ | vorige of volgende regel | elke lijst |
| Enter | openen (in het zijpaneel waar dat kan) | elke lijst |
| Spatie of E | afhandelen: to-do afvinken, melding afgehandeld | Mijn werk, Notities (Spatie bestaat al), Inbox |
| L of H | later | Mijn werk, Inbox, Doorlopen |
| D | deadline kiezen (zegt vooraf als het team het ziet) | Mijn werk, Doorlopen |
| M | op of van Mijn dag | Mijn werk, Inbox, Doorlopen |
| R | antwoorden | Inbox |
| T | vastleggen: naar de invoerregel van dit scherm, of het vastlegvenster als er geen is | overal (Notities heeft het al) |
| N | nieuw in deze lijst | Notities, bord |
| / | zoeken in deze lijst | elke lijst |
| Ctrl+Z | je laatste stap terug | overal buiten tekstvelden |
| G dan M, I, N of B | naar Mijn werk, Inbox, Notities of Borden | overal |
| ? | overzicht van wat hier kan | overal |

Regels: een letter zonder Ctrl/Cmd werkt nooit in een tekstveld. Op een bord met een geselecteerde cel heeft typen om
te bewerken voorrang; T en N werken daar na Esc of via Ctrl+K. Doorlopen (Dagstart) start met Enter op de knop, niet
met een letter, zodat D altijd "deadline" blijft. De toets staat naast elke actie in Ctrl+K en in de tooltip. Er komen
geen tips na muisklikken (hoofdstuk 8).

### 3.3 Volgorde en batches

Elke batch is een reeks kleine commits met `npm run typecheck`, `npm test`, `npm run build` en
`npm run desktop:typecheck` groen, een versie via `npm run release -- patch` (fout) of `minor` (nieuwe functie, ook
achter een flag), en daarna de controle of de workflows Uitrollen en Desktop groen zijn en release `vX.Y.Z` de vijf
bestanden heeft. Bij elke batch voor- en na-screenshots op 1440 x 900 en 390 x 844 met de demodata van de audit.

| Batch | Inhoud | Afhankelijk van | Flag? | Desktop-schil |
|---|---|---|---|---|
| **Fase 4** | F0 Labs, nulmeting M1-M7, de fout "gelezen volgt wat je doet" voor iedereen, en vlaggenschip 1 (Inbox naar nul) als prototype. Daarin de eerste kleine versies van F1 (rij), F3 (stapel en Ctrl+Z) en F4 (register en Inbox-toetsen), zo gebouwd dat ze daarna app-breed worden | - | Labs-beheer zonder flag; Inbox `inbox-naar-nul` | Nee |
| **1. Fouten** | De fouten uit 6A: Ctrl+Z op het bord (BO-2, BO-3, BO-4), de verdwijnende to-do (MW-1, MW-2, met besluit 42), datums in Notities, Snel vastleggen en `quick_capture` (NT-1, NT-2, MW-7, MW-17), IB-12, IB-13, MW-15, PB-2, PB-5, NAV-6, skip-link en `<main>` | - | Nee | Nee |
| **2. Rust en raster** | F1 in Mijn werk, Notities, Zoeken en Archief; F2; F7; Mijn werk boven de vouw (MW-5); groepsvoet en geplaatste rij op het bord na akkoord | Fase 4 | Nee | Nee |
| **3. Alles terug te draaien** | F3 app-breed en F6; `confirm()` weg per geval zodra undo werkt | 2 | Nee | **Ja**: Bewerk › Herstel geeft Ctrl+Z door aan de web-app buiten tekstvelden (nieuwe optionele brugfunctie, oude apps vallen terug) |
| **4. Toetsenbord en Ctrl+K** | F4: register, ?-overzicht, G-toetsen, lijsttoetsen, celvensters, Ctrl+K met context en acties | 3 | Toetsen nee; "Enter zonder treffer maakt iets" onder vlaggenschip 3 | **Ja**: Ga-menu uit het register, menu-item "Sneltoetsen…" |
| **5. Invoer met chips** | F5 zonder `#` en `@` in alle ingangen; slimme standaardwaarden in de hoofdtabel; chips in "+ item toevoegen" na akkoord | 3, 4 | Nee | Nee: het vastlegvenster laadt de nieuwe invoer vanzelf |
| **6. Team en nieuwe collega** | F10 en de Notities-indeling, na akkoord op de besluiten | 2 | Zijbalk voor bestaande gebruikers via `zijbalk-per-team` tot akkoord; nieuwe gebruikers na akkoord direct | Nee |
| **7. Mobiel** | F8; daarna onderbalk en vegen | 2, 3 | Onderbalk en vegen via `mobiel-duim` | Nee |
| **Vlaggenschip 2** | Dagstart | 2, 3, 4 | `dagstart` | Nee |
| **Vlaggenschip 3** | Eén regel, juiste plek | 5 | `een-regel` | Nee (het venster bestaat) |

Waarom deze volgorde: Labs en een nulmeting eerst, omdat zonder die twee niets veilig te testen of te meten is. Dan het
prototype, zodat de eigenaar snel iets ervaart. Dan de fouten die iedereen raken, dan wat het scherm rustig maakt,
dan ongedaan maken (voorwaarde om bevestigingen weg te halen), dan toetsen en invoer, en de andere vlaggenschepen op
een af Fundament.

---

## 4. Spoor 2: drie vlaggenschepen

### 4.1 Vlaggenschip 1: Inbox naar nul (eerste prototype)

**Het idee, als scenario.** Stef komt terug van de lunch met 23 meldingen. De Inbox toont 8 regels, één per item:
"Black Friday nabeschouwing schrijven · 3 updates, 1 vermelding · Kim, Joost · Campagneplanning · deadline vr". De
eerste regel heeft de focus. Hij leest en drukt op E: de regel glijdt weg, "Melding afgehandeld · Ongedaan maken", en
de focus staat op de volgende. Bij de tweede drukt hij R: de regel klapt uit met Kims vraag, de status en de deadline,
plus een antwoordveld. Hij typt "Staat morgen klaar", Ctrl+Enter: verstuurd, afgehandeld, door. De derde kan nog
niet: L, "Maandag 9:00", met "of eerder als er iets gebeurt" al aangevinkt. De vierde opent hij met Enter in het
zijpaneel; Esc brengt hem terug op dezelfde regel. Na drie minuten: "Alles afgehandeld. 1 komt ma terug · 3 dingen voor
vandaag in Mijn werk". Een update die hij 's ochtends al op het bord las, stond er niet meer tussen, en er kwam ook
geen mail over. Woensdag reageert Kim op het item dat hij op maandag had gezet: het staat meteen bovenaan onder "Terug
van later" met "Kim reageerde".

**Principes.** P3 (één regel per onderwerp, afgehandeld is uit beeld), P4 (alles direct en terug te draaien), P5 (drie
toetsen per beslissing), P2 (gelezen volgt wat je elders deed) en de noordster "nooit iets onthouden".

**Meetbare ambitie.** M4 volledig (van 87 toetsaanslagen voor 7 meldingen naar hooguit 2 per regel), M2 (alle
Inbox-acties zonder muis), M5 (geen skelet, geen verspringende werkbalk).

**Risico voor Monday-overstappers, en hoe we dat dempen.**

- *Gewend aan losse meldingen en het ⋯-menu.* Elke regel klapt uit naar de losse gebeurtenissen; het menu blijft; de
  tabbladen Vermeldingen, Toegewezen en Bewaard blijven.
- *"Afgehandeld" verwarren met de status Klaar.* Het heet altijd "Melding afgehandeld". Op het bord verandert alleen
  iets bij "Ik pak het op", en dat staat er dan bij: "Jij staat nu bij Persoon · Ongedaan maken".
- *Angst om iets te missen.* Er wordt niets verborgen, alleen geordend. Afgehandeld is een tabblad en blijft
  doorzoekbaar.
- *Een melding die vanzelf terugkomt, voelt als spam.* Hij noemt altijd de reden; het tabblad Later toont wat wanneer
  terugkomt.
- *Muisgebruikers.* Elke actie is ook een knop in de regel, met de toets in de tooltip. Ook zonder toetsen merken ze
  het verschil: één regel per item, geen mails over wat ze al lazen, later dat terugkomt.

**Achter de flag `inbox-naar-nul`.**

- *Wat wordt geschakeld:* de pagina `/inbox` kiest op de server tussen de huidige `Inbox.tsx` en de nieuwe Inbox
  (groeperen per item, later, antwoorden in de regel, openen in het zijpaneel, toetsen, nul-staat). De serveracties
  voor later en voor afhandelen per item weigeren netjes zonder flag.
- *Wat mensen zonder flag zien:* de huidige Inbox, met de fouten uit batch 1 opgelost (gelezen volgt wat je doet,
  IB-12, IB-13). "Gelezen volgt wat je doet" zit bewust niet achter de flag **[besluit 1]**.
- *Opslag zonder migratie:* afgehandeld = `readAt` gezet. Later = `details.later` (`{ tot, ofEerder, gezetOp }`) op de
  meldingen van dat item, plus `readAt` en `mailedAt` (T3). De bestaande minuutronde van de herinneringen
  (`background-jobs.ts`, `reminders.ts`) en het ophalen van de Inbox zetten ze op het moment zelf terug op ongelezen
  met `details.terugOm`. Een nieuwe melding over hetzelfde item heft later op, in `notify()` (T2). Later kan hooguit
  90 dagen vooruit (T6). Wordt de flag uitgezet, dan blijft alles geldig: afgehandeld is gelezen, en wat op later
  stond, komt gewoon terug als ongelezen melding, want de terugzet-ronde draait los van de flag **[besluit 8]**.
- *API en MCP:* `list_notifications` krijgt `grouped`, `update_notification` en `mark_notifications_read` krijgen
  `pageId` (alles van één item) en `later`, met dezelfde rechtencontrole **[besluit 15]**.
- *Omvang:* M. Nieuw: de Inbox-component, het groeperen per item met bladeren per groep (T5), later en terugkomen, en
  tests met en zonder flag.

### 4.2 Vlaggenschip 2: Dagstart

**Het idee, als scenario.** Maandag 8:45 opent Lotte Homebase. Mijn werk opent zoals altijd, met de bekende
datumgroepen, maar bovenaan staat één kaart:

> **Voorstel voor vandaag (5)**
> Black Friday nabeschouwing · *Kim wacht hierop* (vrijdag 16:02) · Banner kerstactie · *deadline vandaag* ·
> Offerte palet · *te laat sinds do* · Moodboard winter · *stond vrijdag op Mijn dag* · Stef bellen · *je zei maandag*
> **Overnemen (Enter)** · Doorlopen · Vandaag niet

Ze drukt Enter: de vijf staan op Mijn dag, "Je dag staat klaar · Ongedaan maken". Dan Doorlopen: één kaart per te laat
item. Per kaart: Spatie = klaar, M = op Mijn dag, L = later voor mij ("Alleen voor jou, op het bord verandert niets"),
D = deadline verzetten ("De deadline verandert voor het hele team"), J = overslaan. Na zeven kaarten en 25 seconden
staat haar dag. Een eigen to-do die vier keer is doorgeschoven, krijgt één keer de vraag "Steeds doorgeschoven.
Parkeren tot een dag?", met Ongedaan maken; nooit vanzelf en nooit bij bord-items.

**Hoe het voorstel ontstaat** (uit *noordster*). Vaste regels, geen AI, altijd met reden, in deze volgorde: (1) een
collega wacht (een vraag aan jou in een update, zonder antwoord van jou; dezelfde regel als de terugblik), (2)
deadline vandaag, (3) je zei vandaag (herinnering of geparkeerd), (4) stond gisteren op Mijn dag en is nog open, (5)
status "mee bezig", (6) te laat (hooguit twee; de rest via Doorlopen). Hooguit vijf, de rest onder "Nog 3 die vandaag
kunnen". Het voorstel voert nooit iets vanzelf uit en verschuift niet terwijl de pagina open staat. De regels zitten
in een pure, geteste functie naast `day-plan-model.ts`.

**Principes.** P2 (de app kent je context: wie wacht, wat je gisteren plande), P3 (vijf dingen, niet 54), P5 (één
toets voor je dag), P4 (alles met Ongedaan maken) en de noordster "nooit twijfelen wat je nu moet doen".

**Meetbare ambitie.** M3 als hoofddoel: de kaart staat binnen 1 s boven de vouw op desktop en telefoon, en vijf
collega's zeggen binnen 10 s wat vandaag moet. Ook M2 (Doorlopen van vijf te late items in minder dan 30 s zonder
muis) en M5 (afvinken en overnemen zonder verschuiving).

**Risico voor Monday-overstappers, en hoe we dat dempen.**

- *"Waar zijn mijn datumgroepen?"* Ze blijven precies zoals ze zijn, onder de kaart. Dagstart is een kaart erboven,
  geen nieuwe kop en geen vervanging (de jury vond de volledige "Je dag"-kop van *noordster* te zichtbaar).
- *"Verandert Homebase mijn bord?"* Het voorstel verandert niets aan het bord. Alleen D en Spatie op een bord-item
  doen dat, en dat staat er vooraf bij. Later is altijd alleen voor jou. Bord-items blijven in Te laat staan, met het
  label "herinnering ma" (T16).
- *"Waarom staat dit bovenaan?"* Elke regel noemt zijn reden.
- *"Ik wil gewoon mijn lijst."* "Vandaag niet" verbergt de kaart tot morgen; "Niet meer tonen" klapt hem in tot één
  regel, en dat wordt per apparaat onthouden in een cookie **[besluit 12]**.
- *"Waar is mijn to-do?"* Geparkeerde to-do's staan in een dichte regel "Geparkeerd (4)" onder Zonder datum, met
  teller en terugkeerdag.

**Achter de flag `dagstart`.**

- *Wat wordt geschakeld:* de voorstelkaart met Overnemen en Doorlopen, het parkeren van eigen to-do's met de regel
  Geparkeerd, het label "Wacht op jou", de vraag bij steeds doorschuiven en de MCP-tool `get_day_proposal`.
- *Wat mensen zonder flag zien:* Mijn werk na batch 1 tot en met 4: rijraster, Vandaag boven de vouw, Te laat altijd
  open met één bulkactie, sneltoetsen, Ongedaan maken, en het bestaande "overnemen van gisteren".
- *Opslag:* alleen wat er al is: Mijn dag in `users.day_plan`, herinneringen in `reminders` (met de tekst "vervangt je
  herinnering van do" als er al een staat, T1). Geen migratie.
- *Omvang:* L.

### 4.3 Vlaggenschip 3: Eén regel, juiste plek

**Het idee, als scenario.** Sanne zit in een Teams-gesprek met Stef. Ze drukt Ctrl+Shift+Spatie (desktop-app) of T in
de web-app en typt "Stef bellen over stand vrijdag #camp @nik". Bij `#camp` opent een keuzelijst; Tab maakt er de chip
"Campagneplanning" van. Bij `@nik` hetzelfde: "Nikita Jansen". Onder de regel staat vóór Enter in gewone taal:
"Item op Campagneplanning › Deze week · vr 25 dec · Nikita (krijgt een melding)". Enter: "Item gemaakt · Openen ·
Ongedaan maken", en het veld blijft open voor de volgende. Op een bord staat de bestemming al als grijze chip
("Campagneplanning › Deze week"), op een item "bij: Banner Black Friday", in Mijn werk "Mijn dag". Typt ze alleen
"Notulen uitwerken", dan is het een to-do voor haarzelf, precies als nu. Plakt ze vijf regels notulen: "5 regels: 5
to-do's maken?", één stap in Ongedaan maken.

**Regels die het voorspelbaar maken.**

- De plek bepaalt de standaard; tekens zijn een versnelling, geen vereiste (kernles 1).
- Een to-do is altijd van jou. `@persoon` zonder bord vraagt "Op welk bord?" met de recente borden waar jullie allebei
  op staan; nooit een to-do voor een ander.
- `#` toont alleen borden waar je items mag maken; `@` toont collega's. Heeft Nikita geen toegang tot het bord, dan
  wordt de chip oranje: "Nikita heeft geen toegang". Er wordt nooit stil gedeeld of een bord gemaakt **[besluit 25]**.
- Een onbekende `#naam` blijft tekst. Een spatie direct na `#` of `@` houdt het teken ("#1 prio", "mail @ info").
- In Notities toont de keuzelijst bij `#` twee kopjes, Borden en Labels, zodat niemand een ander teken hoeft te leren
  **[besluit 44]**.

**Principes.** P1 (één regel, overal), P2 (de plek bepaalt de standaard), P4 (chip per stuk terug, alles ongedaan te
maken), P5 (één toets, ook buiten Homebase).

**Meetbare ambitie.** M1 volledig: in elke ingang levert één regel met datum en plek + Enter het juiste resultaat,
zonder extra toets. Daarnaast M6 (de eerste to-do van een nieuwe collega staat zichtbaar en goed) en minder dan 5%
teruggedraaide herkenningen.

**Risico voor Monday-overstappers, en hoe we dat dempen.**

- *Chips die vanzelf ontstaan voelen als magie of als fout.* Een regel zonder herkenning werkt exact als in Monday.
  Elke chip is met Backspace of een klik weer tekst.
- *Een item komt "ergens" terecht.* De bestemming staat vóór Enter in gewone taal in beeld; "Openen" brengt je erheen.
- *Tekens leren, en niet-toetsenbordmensen die T, `#` en `@` niet ontdekken* (zwakke plek volgens de jury). Het
  werkt volledig zonder: de grijze chip van de plek is klikbaar en opent dezelfde keuzelijsten ("Ander bord…",
  "Persoon…"), dus wie met de muis werkt, kiest daar. In de lege regel staat één rustige hint ("Tip: @naam, #bord,
  morgen"). `@` kennen ze uit Monday-updates; de zin zegt "krijgt een melding", zoals toewijzen in Monday.
- *"+ item toevoegen" op het bord blijft zoals het is* (met alleen datum- en persoonchips na besluit 30). Het
  vlaggenschip voegt een route toe en vervangt niets.

**Achter de flag `een-regel`.**

- *Wat wordt geschakeld:* T als vastlegtoets buiten invoervelden; het nieuwe `/vastleggen` (en daarmee het
  desktopvenster, dat `/vastleggen?venster=1` laadt, T11); `#` en `@` met keuzelijst in de invoer van Mijn werk,
  Ctrl+K en het venster; de klikbare plek-chip; meerdere regels plakken; Ctrl+K "Enter zonder sterke treffer maakt een
  to-do of item".
- *Wat mensen zonder flag zien:* de invoer na batch 5 (datum, tijd en prioriteit overal herkend, met chips; de
  standaard uit de plek; de terugkoppeling). `#` blijft daar tekst, behalve in Notities, waar het zoals nu een label
  is.
- *Opslag en API:* alles wordt een gewoon item (via `createActionItem`) of een gewone to-do; uitzetten verandert er
  niets aan. Via de MCP bestaat dit al als `create_action_item`; geen nieuwe tool nodig.
- *Omvang:* L (parser met een corpus van zo'n 200 Nederlandse zinnen met valkuilen als "maandagactie", "do de was",
  "#1 prio", de invoerregel, keuzelijsten, het venster).

### 4.4 Waarom Inbox naar nul het eerste prototype wordt

De gebruikersjury adviseert Inbox naar nul, en de technische toets bevestigt dat:

1. **Geen Monday-gewoonte op het spel.** De Inbox is de enige kernplek waar Monday geen vorm heeft die mensen willen
   houden; Monday groepeert niet en krijgt daar de meeste klachten (onderzoek H3, kernles 10). Dagstart raakt Mijn
   werk, het scherm dat overstappers het best kennen; Eén regel leunt op T, `#` en `@` en vraagt eerst besluit 44.
2. **Klein en zonder migratie.** Eén scherm (`Inbox.tsx`, 224 regels) plus een handvol serverfuncties. Afgehandeld =
   `readAt`, later = `details`, terugkomen in de bestaande minuutronde, eerder terugkomen in `notify()` (T1-T3).
3. **Meetbaar.** M4 gaat van "niet gehaald" naar een harde test.
4. **Het bewijst het Fundament in het klein**: de rij (F1), de stapel en Ctrl+Z (F3), het register met lijsttoetsen
   (F4), één ongelezen-bron (F7) en staten zonder skelet (F2). Die gaan daarna naar Mijn werk, waar Dagstart op
   bouwt.
5. **Iedereen merkt het**, ook wie geen sneltoetsen gebruikt.

Waarom niet Eén regel (de keuze van *bouwbaar*): technisch is dat ook goed te doen (T10, T11), maar het vraagt eerst
een besluit over `#` en de toets, en het risico zit precies bij de collega's voor wie Homebase moet werken. Waarom niet
Dagstart (de keuze van *noordster*): het prototype zou L zijn en Mijn werk zichtbaar veranderen voordat rij en undo
staan.

Vóór de testfase met collega's nagaan (onderzoek, "Nog te controleren"): of Monday's meldingencentrum inmiddels
groepeert of snoozet. Dat verandert de uitleg aan overstappers, niet het ontwerp.

---

## 5. Homebase Labs: hoe de flags werken

**Opslag, zonder migratie.** Eén sleutel `labs` in de bestaande tabel `app_settings` (key/value jsonb):

```json
{
  "inbox-naar-nul": { "fase": "testers", "testers": ["<id eigenaar>"], "uit": [] },
  "dagstart":       { "fase": "uit",     "testers": [], "uit": [] }
}
```

- `fase`: `uit` (niemand), `testers` (alleen wie in `testers` staat), `iedereen` (iedereen behalve wie in `uit`
  staat). "Eerst de eigenaar zelf" is fase `testers` met alleen zijn id.
- In de code een vaste lijst (`src/lib/labs-model.ts`) met per flag een naam en één zin uitleg via `t()`, en een pure,
  geteste functie `labAan(flag, gebruiker, instellingen)`. Een sleutel die de code niet kent, telt niet; een bekende
  flag zonder instelling staat uit.
- De werkplek-layout leest de sleutel één keer per verzoek (React `cache`, zoals `getUserCached`) en geeft de set aan
  een `LabsProvider`; clientcode vraagt `useLab()`, servercomponenten en serveracties controleren dezelfde functie.
- Een flag schrijft alleen in bestaande vormen (1.4). Uitzetten werkt dus direct, zonder uitrol.

**Wie zet ze aan.** Alleen beheerders, in Instellingen › Beheer › Homebase Labs: per flag de fase, een kiezer voor
testers en hoeveel mensen hem aan hebben. Elke wijziging komt in `audit_log`. Volgens de huisregel ook als MCP-tool
`admin_set_lab`, met dezelfde beheerderscontrole **[besluit 17, 20]**. Testers zien in Instellingen een blok "Homebase
Labs: wat je nu uitprobeert" met per functie de uitleg en "Voor mij uitzetten". Dat schrijft alleen het eigen id in
`uit`, via één serverfunctie die niets anders mag en de jsonb in één SQL-update aanpast (geen botsing als twee mensen
tegelijk klikken). Zelf een functie aanzetten kan niet **[besluit 7]**.

**Testen met een paar collega's.**

1. Fase `testers` met alleen de eigenaar, een week.
2. Daarna drie tot vijf collega's: minstens één die net uit Monday komt, één stagiair en één die vooral op de telefoon
   werkt **[besluit 49]**.
3. Een tester ziet de eerste keer één regel: "Je doet mee aan Labs: Inbox naar nul. Uitzetten kan in Instellingen."
   Elke Labs-functie heeft een klein label "Labs" naast de kop, zodat collega's die elkaar helpen begrijpen waarom hun
   schermen verschillen **[besluit 37]**.
4. De feedbackknop (`FeedbackButton`) zet automatisch mee welke flags aan staan.
5. Beheerders bekijken beide toestanden met een testgebruiker via "Bekijk als" (dat werkt alleen voor testgebruikers,
   T14), die wel of niet tester is.
6. Pas naar `iedereen` als de metingen uit hoofdstuk 7 gehaald zijn, er geen open fouten zijn en de feedback van
   minstens één Monday-overstapper verwerkt is. Dan een minorversie met een korte melding "Nieuw", en één of twee
   versies later gaan de flag en de oude code weg.

**API en MCP.** Bestaande tools veranderen niet door een flag, behalve waar dat expliciet is besloten. Een tool of
parameter voor een Labs-functie staat altijd in de lijst, maar antwoordt zonder flag netjes "Dit zit nog in Homebase
Labs" **[besluit 18]**. Zo blijft de API gelijk aan wat dezelfde gebruiker in de app kan, met dezelfde rechtencontrole.

**De desktop-app.** De app laadt de live web-app, dus een flag werkt in de app zonder nieuwe build; het vastlegvenster
laat vanzelf de Labs-vorm zien (T11). Wijzigingen aan de schil gaan niet achter een flag, maar mee met een versie en
met terugval: in batch 3 een optionele brugfunctie waarmee Bewerk › Herstel Ctrl+Z buiten tekstvelden aan de
ongedaan-maken-laag geeft, en in batch 4 een Ga-menu en "Sneltoetsen…" uit het register. De functie komt als optioneel
veld in `window.homebaseDesktop` (`desktop/src/preload.ts`) en het type in `src/lib/desktop-client.ts`; oude apps
zonder die functie houden hun huidige gedrag **[besluit 48]**. Te testen vóór batch 3: of Ctrl+Z met de rol `undo`
(`desktop/src/main.ts:534`) nog bij de pagina aankomt. Elke batch krijgt een versieverhoging, ook als de functie achter
een flag staat.

---

## 6. Beslissingen voor de eigenaar

Per punt: de vraag, de opties en mijn aanbeveling. **Besluit van 19 december 2026: alle aanbevelingen zijn
goedgekeurd.** Punten 1 tot en met 6 zijn fouten die los van Labs voor iedereen
gerepareerd zouden moeten worden.

### A. Fouten, voorstel: los van Labs repareren

1. **Gelezen volgt wat je doet (IB-3, IB-4).** Fout, voorstel: los van Labs repareren. Lees of beantwoord je een update
   in het itempaneel, via "Updates op jouw werk" of "Bijgelezen", dan worden de meldingen over dat item gelezen, en
   gaat er geen mail meer over. Opties: (a) voor iedereen in fase 4; (b) eerst onder de Inbox-flag. Aanbeveling: (a).
   Het is serverlogica voor iedereen (`markUpdatesSeen`, antwoorden); de API markeert bij lezen, zoals nu, niets.
2. **Ctrl+Z op het bord draait een oudere stap terug (BO-2, BO-3, BO-4).** Fout, voorstel: los van Labs repareren.
   Celwijzigingen en subitems op de bestaande stapel (T8). Opties: (a) nu in batch 1; (b) wachten op de app-brede laag
   in batch 3. Aanbeveling: (a); de app-brede laag neemt het daarna over.
3. **Een nieuwe to-do verdwijnt en doortypen gaat verloren (MW-1, MW-2).** Fout, voorstel: los van Labs repareren.
   Optimistische rij, vak klapt open, melding met Openen. Waar hij heen gaat: besluit 42. Aanbeveling: batch 1.
4. **Datums worden niet gelezen in Notities Alles en Postvak In, in Snel vastleggen en via `quick_capture`; de tip in
   Ctrl+K belooft meer dan hij doet (NT-1, NT-2, MW-7, MW-17).** Fout, voorstel: los van Labs repareren. Aanbeveling:
   batch 1; voor de API zie besluit 16.
5. **Kleine fouten in teksten, tellers en focus**: IB-12 (herinnering heet "Morgen is de deadline"), IB-13 (Meer
   laden klapt terug), MW-15 (tellers verschillen), PB-2, PB-5 (dubbel "Bord"), NAV-6 (valse lege staat), geen
   skip-link. Fout, voorstel: los van Labs repareren. Aanbeveling: batch 1.
6. **Verouderde verwijzingen in de gids en app-teksten** ("Monday", "onder Overzicht", "To Do"). Fout, voorstel: los
   van Labs repareren, in de app-teksten en de gids. Pagina's die al bij bestaande gebruikers staan, blijven ongemoeid.

### B. Datamodel

7. **Labs-flags in `app_settings`, sleutel `labs`.** Opties: (a) één sleutel, beheerders zetten aan, testers kunnen
   zichzelf uitzetten via een smalle serverfunctie (T15); (b) een kolom `users.labs` (migratie). Aanbeveling: (a); na
   drie maanden herzien.
8. **Inbox: afgehandeld en later.** Opties: (a) afgehandeld = `readAt`, later in `notifications.details` (geen
   migratie); (b) een kolom `snoozed_until` met index (kleine migratie); (c) later via `reminders` (botst, T1).
   Aanbeveling: (a) voor het prototype; (b) als het blijft, voor snelheid en duidelijkheid.
9. **"Herinner me" en parkeren in Mijn werk en Dagstart via `reminders`.** Eén herinnering per persoon per item; een
   nieuwe vervangt de oude, en dat staat er dan bij. Geen migratie. Aanbeveling: ja.
10. **Invoer zonder datumwoord op Mijn dag** schrijft in het bestaande `users.day_plan`. Geen migratie. Aanbeveling:
    ja (de keuze zelf is besluit 42).
11. **Startpakket per team in `app_settings`** onder `startpakket:<team-id>`. Geen migratie. Aanbeveling: ja.
12. **UI-voorkeuren** (open en dicht in zijbalk en Mijn werk, gekozen lijst in Notities). Opties: (a) cookie per
    apparaat, zoals de zijbalkbreedte; (b) kolom `users.preferences` (migratie, geldt op elk apparaat). Aanbeveling:
    (a) nu; (b) pas als mensen erom vragen.
13. **Een batchkenmerk op `item_activity`** (`batch_id`, migratie) zodat een bulkactie ook na herladen in één stap
    terug kan, in de app en via `revert_activity`. Aanbeveling: ja, maar pas in batch 3, als de stapel in de browser
    werkt.
14. **"Nieuw voor mij" en "Verbergen voor mij"** bij gedeelde notities (gezien-status en verborgen-lijst per persoon,
    nieuwe tabel). Aanbeveling: nog niet; eerst meten of de nieuwe indeling M7 haalt.

### C. API en MCP (huisregel: alles wat een gebruiker kan, kan ook via de API, met dezelfde rechtencontrole)

15. **Meldingen.** `list_notifications` krijgt `grouped`; `update_notification` en `mark_notifications_read` krijgen
    `pageId` (alles van één item) en `later` (moment en "of eerder"). Opties: (a) bestaande tools uitbreiden; (b) een
    nieuwe tool `snooze_notification`. Aanbeveling: (a): minder tools, bestaande aanroepen blijven werken.
16. **`quick_capture` leest datums (NT-2).** Opties: (a) standaard aan, met `herkennen: false` om het uit te zetten, en
    de tool geeft terug wat hij herkende; (b) standaard uit, aanzetten met een parameter. Aanbeveling: (a), gelijk aan
    de app; wie "morgen" schrijft, bedoelt morgen, en het antwoord laat zien wat er gebeurde.
17. **Nieuwe tools**: `get_day_proposal` (alleen lezen, met Dagstart), `admin_set_lab` (alleen beheerders), en het
    verzoek "Bij welk team hoor je?" indienen en goedkeuren (als besluit 22 ja is). Aanbeveling: ja.
18. **Tools en Labs.** Opties: (a) een tool voor een Labs-functie staat altijd in de lijst en weigert netjes zonder
    flag; (b) hij verschijnt pas als de flag aan staat. Aanbeveling: (a), omdat MCP-clients de lijst onthouden.
    Gedrag van bestaande tools volgt de flag van de eigenaar van de sleutel.
19. **Pariteit bij de rest.** Ctrl+K-acties en toetsen zijn bestaande acties en vragen geen nieuwe tools; een nieuwe
    actie in het commandoregister krijgt een tool als die er nog niet is (de test uit M2 controleert dat).
    `list_notes` geeft "Gedeeld met mij" per persoon en een lijst Recent, zoals het scherm. Aanbeveling: ja.

### D. Rechten

20. **Labs aanzetten**: alleen beheerders; een tester kan alleen voor zichzelf uitzetten. Aanbeveling: ja.
21. **Team maken** (nu mag iedereen het, zonder controle op dubbele namen, NC-3). Opties: (a) alleen beheerders;
    (b) iedereen, met controle op dubbele namen. Aanbeveling: (a); de lege staat raadt dan "Vraag je teamlead" aan.
22. **"Bij welk team hoor je?"**: een collega zonder team kiest een team, de teamlead (rol `lead`, R52) krijgt een
    verzoek en keurt goed. Een nieuwe meldingssoort (`kind` is tekst, geen migratie). Aanbeveling: ja.
23. **Een teamlead past het startpakket van zijn eigen team aan.** Aanbeveling: ja, maar pas nadat de beheerder de
    eerste versie heeft gemaakt.
24. **"Ik pak het op" in de Inbox** zet jou in de personenkolom. Geen nieuw recht: alleen zichtbaar als je mag bewerken,
    met Ongedaan maken. Aanbeveling: ja.
25. **`@persoon` in de invoer** werkt alleen op borden waar jij items mag maken; heeft de ander geen toegang, dan een
    oranje chip en nooit automatisch delen; "Toegang geven" alleen als jij mag delen. Aanbeveling: ja.

### E. Zichtbare wijzigingen aan het bord (elk met voor/na-screenshot, minimaal gehouden)

26. **Groepsvoet telt en noteert als de kop** ("3 te laat", "15 dec"). Alleen tekst in de voet. Waarom minimaal: geen
    nieuwe elementen, alleen kloppende getallen. Aanbeveling: ja (batch 2).
27. **Een geplaatst item van een ander bord als gewone rij**, met een klein label "van Campagneplanning" in de
    naamkolom. Waarom: het lijnt nu niet uit en telt niet mee (BO-12). Aanbeveling: ja.
28. **"+ Nieuw item" bovenaan** maakt een rij bovenaan de eerste groep met de naam in bewerkstand, zoals Monday.
    Aanbeveling: ja.
29. **Een nieuw item dat buiten het filter valt, blijft staan tot je wegklikt**, met een smalle melding "Toegevoegd,
    valt buiten je filter · Toon". Aanbeveling: ja.
30. **Chips onder "+ item toevoegen"** (datum en persoon), alleen zichtbaar als er iets herkend wordt; zonder
    herkenning is de regel precies zoals nu. Aanbeveling: ja (batch 5).
31. **Een zichtbare celfocus** (de bestaande focusring) als je met het toetsenbord over het bord gaat; met de muis
    verandert er niets. Aanbeveling: ja.
32. **Mobiel: iconen in de naamkolom pas bij aantikken**, zodat de naam leesbaar is (MOB-3). Aanbeveling: ja. Een
    kaartweergave van het bord stel ik niet voor.

### F. Zichtbare wijzigingen aan zijbalk en navigatie

33. **Team als container**: borden (in hun mappen) en pagina's van een team in één sectie; elk team één keer; bij één
    team de teamnaam als vaste kop zonder inklapknop. Volgorde en mappen van de borden blijven. Waarom minimaal:
    dezelfde regels, anders gegroepeerd. Aanbeveling: ja, eerst achter `zijbalk-per-team` voor bestaande gebruikers.
34. **"Gedeeld met mij" als één vaste regel bovenin** in plaats van een sectie onder alle teams (nu op y ≈ 1137 px).
    Aanbeveling: ja.
35. **Een teller bij Inbox in de zijbalk** (IB-8), dezelfde als de bel. Aanbeveling: ja.
36. **Een onderbalk op mobiel** (Mijn werk, Inbox, +, Notities, Menu). Aanbeveling: alleen via Labs; na de test
    beslissen.
37. **Een klein label "Labs"** naast de kop van een Labs-functie, in de huisstijl. Aanbeveling: ja, alleen voor testers.
38. **Mijn werk: compacte kop** (begroeting op één regel, landschap als lage band, één tabrij). Geen bord of zijbalk,
    maar wel het scherm dat overstappers het best kennen; stijl en illustratie blijven. Aanbeveling: ja (batch 2).

### G. Standaardinhoud voor nieuwe gebruikers (bestaande accounts blijven ongemoeid, `databases.ts:1714`)

39. **Notities-basispakket**: Postvak In, To-do en Algemeen. Instagram, TikTok en Fotoshoots alleen via het
    startpakket van Marketing; School en stagedoelen alleen voor Stagiairs. Aanbeveling: ja.
40. **Eén welkomstplek** (Mijn werk), de startchecklist als to-do's met datums over de eerste week, en Notities dat
    start op Postvak In zonder bord-items in "Alles". Aanbeveling: ja.
41. **Startpakket per team** (lijsten, welkomstpagina, checklist), toegepast zodra iemand lid wordt. Aanbeveling: ja.

### H. Gedrag en open keuzes

42. **Wat gebeurt er met een to-do zonder datumwoord in Mijn werk?** Opties: (a) op Mijn dag zonder deadline, met een
    chip "Mijn dag" (morgen staat hij in "overnemen van gisteren", T13); (b) deadline vandaag (wordt morgen "te laat"
    terwijl je alleen iets wilde vastleggen); (c) zoals nu in het dichte Zonder datum. Aanbeveling: (a), voor
    iedereen in batch 1, omdat het fout MW-1 oplost.
43. **Een to-do vanaf een teampagina (Ctrl+Enter, PB-3)**: dit raakt het eerdere besluit dat het een to-do voor jezelf
    is. Opties: (a) standaard blijft, de bestemming staat als chip en Tab of een klik maakt het een item op het
    teambord; (b) op een teampagina standaard het teambord. Aanbeveling: (a); na de test opnieuw bekijken.
44. **Wat betekent `#`?** Opties: bord, lijst of label. Aanbeveling: bord. In Notities toont de keuzelijst Borden en
    Labels apart; een onbekende `#woord` blijft daar een label en elders tekst.
45. **Toetsen**: T voor vastleggen (gelijk aan Notities, in plaats van Q), L voor later met H als tweede, Spatie met E
    als tweede voor afhandelen. Aanbeveling: de afspraak uit 3.2.
46. **Veegrichting op mobiel.** Aanbeveling: rechts = afhandelen, links = later, met "Veegrichting omdraaien" in
    Instellingen; eerst testen met drie stagiairs (Superhuman doet het andersom).
47. **`confirm()` weghalen** (vijf op het bord, elf in de app). Aanbeveling: per geval pas als Ongedaan maken voor die
    actie werkt; "Prullenbak legen" en "definitief verwijderen" houden een vraag, in de huisstijl.
48. **Desktop-schil**: Bewerk › Herstel geeft Ctrl+Z door aan de web-app (batch 3), en een Ga-menu en
    "Sneltoetsen…" uit het register (batch 4), met een optionele brugfunctie en terugval voor oude apps. Aanbeveling:
    ja.
49. **Wie zit in de eerste testgroep na de eigenaar?** Aanbeveling: drie tot vijf mensen, met minstens één
    Monday-overstapper, één stagiair en één die vooral op de telefoon werkt.

---

## 7. Hoe we M1 tot en met M7 meten

Eerst een nulmeting in fase 4 met dezelfde scripts, op de demodata van de audit, met de persona's Sanne en Nieuwe
Collega en testgebruikers via `admin_create_test_user`, op 1440 x 900 en 390 x 844. De scripts komen in
`scripts/ux-meting/`, opgezet zoals `scripts/snelheid` (Playwright via `npx`, geen nieuwe dependency). Er komt geen
tabel om gedrag te volgen; wat uit bestaande gegevens kan, halen we daaruit.

| Ambitie | Geautomatiseerd | Met collega's | Gehaald als |
|---|---|---|---|
| **M1** één regel + Enter, overal | Per ingang (Mijn werk, elke Notities-lijst, Ctrl+K, Snel vastleggen, "+ item toevoegen", pagina met Ctrl+Enter, T, desktopvenster, mobiele +) typt het script "Offerte Box bellen vrijdag 14:00" en met de flag ook "#Campagneplanning @Nikita", dan Enter; controle via de API op titel, datum, bord en persoon, en dat de nieuwe rij zichtbaar is. Daarnaast het parsercorpus van 200 zinnen. | Drie overstappers leggen vijf voorgelezen dingen vast, zonder uitleg | Alle ingangen goed, aantal toetsen = tekens + Enter; corpus 95% goed en nul valse datums in de valkuilen; minder dan 5% teruggedraaide chips bij de testers |
| **M2** elke kernactie zonder muis, Ctrl+K voert acties uit | Een unittest op het register: elke kernactie (afvinken, datum, status, persoon, nieuw item, archiveren, openen, delen, afhandelen, later, antwoorden, ga naar, ongedaan maken) heeft een toets of een Ctrl+K-regel en een tool. Vijf stromen met uitgeschakelde muis: dag plannen, Inbox naar nul, een bordcel op status, datum en persoon zetten, een pagina met link maken, een notitie delen. | Eén ervaren collega met de muis weggelegd | 100% dekking, alle stromen zonder muisgebeurtenis, hooguit 2 Tabs tot de eerste taak |
| **M3** binnen 10 s zien wat vandaag moet | Tijd tot de eerste rij van Vandaag (of de Dagstart-kaart) in beeld staat, en zijn y-positie; strook en vak tellen hetzelfde | Vijfsecondentest: vijf collega's zien Mijn werk en zeggen wat vandaag moet | Binnen 1 s, boven de vouw op beide maten; vier van de vijf noemen binnen 10 s de goede items |
| **M4** Inbox met alleen het toetsenbord naar nul | 20 meldingen over 8 items, één antwoord, één later; het script telt toetsen en tijd en controleert na elke actie dat de focus niet op `body` staat | De testers een week; uit bestaande gegevens de mediane tijd van `createdAt` tot `readAt` en het aantal ongelezen aan het eind van de dag, vóór en na de flag | Hooguit 2 toetsen per regel (plus antwoordtekst), nooit focus kwijt, onder 3 minuten (nu 87 toetsen voor 7) |
| **M5** nul layout shift, nul spinners | CLS per hoofdscherm (koud en warm, desktop en mobiel); positie van datums en koppen bij scrollen, End, hover en na het laden van voorkeuren; een spinnercontrole die faalt bij een spinner, `aria-busy`, een uitgeschakeld formulier of een alleen-lezen veld langer dan 100 ms bij een gewone actie | Niet nodig | CLS onder 0,001 overal (nu 0,064-0,217 op pagina's), geen verschuiving boven 1 px, nul treffers |
| **M6** nieuwe collega binnen een minuut iets nuttigs | Per team een verse testgebruiker: inloggen tot een eerste to-do of item zichtbaar staat; controle dat Notities alleen het basispakket plus het teampakket toont en dat de zijbalk de teamnaam toont. Een testgebruiker zonder team komt bij "Bij welk team hoor je?" | De eerstvolgende twee of drie nieuwe collega's, zonder uitleg, met een stopwatch | Onder 60 s, geen lijsten van een ander team, geen advies "Team maken", allen zonder hulp |
| **M7** gedeelde notities in hooguit twee stappen | Nikita deelt een notitie met Sanne; vanaf Mijn werk, een bord en Notities telt het script de klikken tot die notitie zonder zoekveld, op een venster van 900 hoog; Ctrl+K toont "Notitie · van Nikita" | "Nikita deelde gisteren iets met je, open het": vijf collega's | Hooguit 2 klikken vanaf elk scherm, nooit gezocht |

---

## 8. Bewust laten liggen en verworpen

**Bewust later**

- **Een eigen plandag naast de deadline** (onderzoek H2 idee 3): twee datums per item verwarren overstappers en het
  vraagt een datamodelwijziging; Mijn dag en "herinner me" dekken het grootste deel.
- **"Nieuw voor mij", "Verbergen voor mij"** (H7 idee 2, 3) en **leren van teruggedraaide herkenningen** (H1 idee 5):
  vragen opslag per persoon; eerst meten of de indeling en de chips volstaan (besluit 14).
- **Uit *noordster*: een regel "Sinds dinsdag: 4 nieuw, 3 klaar" boven de bordgroepen** (nieuw element op het bord;
  de terugblik doet dit al), **een Inbox-bak "Ook gebeurd"** (scheiden in plaats van ordenen, kernles 11), **"Dag
  afsluiten" en "Nu"** (pas na de Dagstart-test) en **een meettabel in productie**; uit *bouwbaar* tellers in
  `audit_log`. Eerst meten met scripts en bestaande gegevens.
- **Een sectie Recent en een startindeling van de zijbalk door de teamlead** (H8 idee 4, 5): eerst het team als
  container laten landen.
- **Een bord als kaartlijst op mobiel** (de grootste zichtbare bordwijziging, pas op vraag) en **een iOS-opdracht en
  `share_target`** (H9 idee 4, na de + op mobiel).

**Verworpen**

- **AI-ontleding of een AI-dagindeling als standaard** (Raycast, Sunsama). Regels zijn voorspelbaar en uit
  te leggen, en een overstapper moet de app vertrouwen. Hooguit later een aparte knop "Maak hier items van" bij
  geplakte notulen.
- **Sneltoets-tips na muisacties, coaching en een oefenronde** (onderzoek H3 idee 4, H10 idee 2). Botst met "rust boven
  volledigheid" en voelt voor muisgebruikers als een verwijt. De toetsen staan in Ctrl+K, de tooltips en onder ?.
- **Automatisch archiveren van doorgeschoven to-do's** (Sunsama): alleen een vraag, nooit vanzelf, nooit bij bord-items.
- **"Klik buiten de selectie wist hem"** (uit *overstap*): onnodig, omdat Homebase een celbewerking nooit op de
  selectie toepast (T7), en het verandert een gewoonte.
- **"Niet meer van mij" en "geparkeerd" voor bord-items in Dagstart** (uit *bouwbaar*): verandert het bord voor
  collega's en haalt items uit Te laat (T16).
- **Deadline "vandaag" als standaard voor invoer zonder datum** (uit *overstap* en *bouwbaar*): morgen staat het als te
  laat. Mijn dag is beter (besluit 42).
- **Mappen hooguit één niveau diep** (onderzoek H8 idee 2): verandert de bestaande structuur van overstappers; Monday
  staat drie niveaus toe.
- **Teamkleuren in de zijbalk** (onderzoek H8 idee 3): verandert de visuele stijl.
- **Ctrl+B als extra zoektoets** (botst met vet), **rangschikken op gebruik in Ctrl+K** (een volgorde die zelf
  verschuift), **unlinked mentions** (ruis), **Instant Reply-concepten** en **een bevestiging bij vegen**: allemaal
  meer drukte dan winst.
- **Collega's zelf Labs-functies laten aanzetten** (onderzoek H10 idee 5): verschillende schermen zonder regie geven
  verwarring.

**Wat nog onzeker is**

- Of Monday's meldingencentrum inmiddels groepeert of snoozet, en welke toets Monday's Quick Search opent (onderzoek,
  "Nog te controleren"). Dat raakt de uitleg aan overstappers, niet het ontwerp.
- Of Ctrl+Z in de desktop-app eerst door het menu wordt afgevangen (vóór batch 3 testen).
- Of een invoerveld boven het toetsenbord in een iOS-PWA goed werkt (`visualViewport`; vóór batch 7 op een echte
  iPhone).
- Of "per persoon" de manier is waarop collega's gedeelde dingen terugzoeken; de M7-test moet het uitwijzen.
- De veegrichting (besluit 46).

---

## 9. Volgende stap: fase 4 na akkoord

Na akkoord op dit plan en op ten minste de besluiten 1, 7, 8, 15, 17, 18 en 20 (de rest kan per batch):

1. **Labs (F0).** `labs-model.ts` met tests, het lezen in de layout, het beheerblok onder Instellingen › Beheer, het
   blok voor testers, de MCP-tool `admin_set_lab`, het label "Labs" en de flags in de feedbackknop. Versie: minor.
2. **Nulmeting.** De meetscripts voor M1-M7 in `scripts/ux-meting/`, gedraaid op de huidige versie; de getallen komen
   als bijlage bij dit document.
3. **"Gelezen volgt wat je doet" voor iedereen** (besluit 1), met tests voor de mail en de samenvatting. Versie: patch.
4. **Prototype Inbox naar nul** achter `inbox-naar-nul`, eerst alleen voor de eigenaar: de nieuwe Inbox (rij,
   toetsen, groeperen per item, later met "of eerder", antwoorden in de regel, openen in het zijpaneel, nul-staat),
   het terugzetten in de bestaande minuutronde, de opheffing in `notify()`, de API-uitbreidingen uit besluit 15, en
   tests met en zonder flag (zonder flag moet de schermafdruk gelijk blijven). Versie: minor, met de controle van de
   workflows Uitrollen en Desktop en de vijf bestanden in de release.
5. **Opleveren.** Voor/na-screenshots op 1440 x 900 en 390 x 844, de M4-meting voor en na, en een korte notitie met
   wat werkte en wat niet. De eigenaar gebruikt het een week.
6. **Daarna**, na zijn oordeel: de flag naar drie tot vijf collega's, en het Fundament in de batches van 3.3, elk met
   voor/na-screenshots en de besluiten die bij die batch horen. Dagstart en Eén regel volgen als het Fundament
   eronder staat.
