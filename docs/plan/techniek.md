# Plan: technisch ontwerp

[Overzicht](README.md) · [Besluiten](besluiten.md) · [Planning](planning.md) · [Productontwerp](productontwerp.md) · [Techniek](techniek.md) · [Vragen](vragen.md)

Techniek uit de review (0.2 en 0.6.7), wat er onder moet (5) en de bronnen in de code (8). Hoe je lokaal werkt en uitrolt: `README.md`, `AGENTS.md` en `docs/azure-setup.md`.

### 0.2 Techniek

**R5. Borden zijn nu niet live, en worden bij een groot bord traag.** *(Grootste technische vondst.)*
- Een open bord haalt **elke 15 seconden de hele database** opnieuw op (`useDatabase.ts:18,69`). Dat zijn alle
  rijen, inclusief subitems, plus de tellers van de reacties, relaties en uren (`databases.ts:258-285`).
- De lijst rendert alle rijen tegelijk. Er wordt geen virtualisatie gebruikt.
- Campagneplanning heeft nu al zo'n 60 items en ruim 200 subitems, plus een archief. Met 10 collega's tegelijk is dat
  veel verkeer. En een wijziging van een collega zie je pas na 15 seconden. In Monday zie je die direct.
- **Voorstel (fase 0):**
  - alleen **wijzigingen sinds de laatste keer** ophalen (delta);
  - open borden een seintje geven bij een wijziging, met server-sent events;
  - lange lijsten virtualiseren;
  - archiefgroepen pas laden als je ze openklapt.
- Doel: een bord met 1000 rijen staat er binnen 1 seconde.
- Dit moet klaar zijn vóór de proef met marketing.
- **Gebouwd (versie 1.38.0):**
  - **Live seintjes.** Een trigger op `pages` houdt `changed_at` bij (alleen bij titel, velden, plek, positie,
    verwijderen en schema) en roept `pg_notify('homebase_db', <databaseId>)` aan (migratie 0032). Elke server luistert
    met één verbinding (`src/lib/live.ts`) en stuurt een seintje naar de open schermen via `/api/live` (server-sent
    events; één verbinding per tabblad, `live-client.ts`). Er gaat alleen een id mee, geen inhoud. Zo werkt het ook
    met meer servers.
  - **Alleen wijzigingen ophalen.** Bij een seintje vraagt het scherm `getDatabaseChanges` op: de rijen die sinds de
    vorige keer veranderden (met 5 seconden marge), wat er weg is, en hoeveel rijen er hoort te zijn. Klopt het aantal
    niet, of veranderde het schema, dan laadt het scherm alles opnieuw. Zonder live verbinding vraagt het elke 15
    seconden, en elke 5 minuten laadt het alles opnieuw (voor wat geen seintje geeft, zoals rechten en reacties).
  - **Archiefgroepen.** In het menu van een groep: *Archiefgroep maken*. Zo'n groep staat dicht, toont alleen het
    aantal, en laadt zijn items pas als je hem openklapt. Subitems gaan mee met de groep van hun hoofditem. De API
    (`get_database`) geeft wel altijd alle rijen.
  - **Lange groepen** kregen eerst een knop om de volgende rijen te tonen. Sinds 1.57.4 kun je in één keer naar
    het einde scrollen. De browser tekent alleen de rijen in en vlak bij het zichtbare deel van de tabel.
  - Gemeten met 1000 items: alles laden 22 ms op de server, wijzigingen ophalen 6 ms; in de browser (productiebuild)
    staat de eerste regel er na ongeveer 0,5 seconde, met 200 getekende regels in plaats van 1000. Doel gehaald.
  - **Snelheidstest (versie 1.45.1).** Sinds 1.38 kwamen er veel functies bij (kolommen, subitems, werkbalk, bordkop);
    een nieuwe meting gaf 1,2 à 1,4 seconde tot de eerste regels. Daarom:
    - een groep tekent eerst 30 items en daarna telkens 60 (was 100);
    - een regel tekent alleen opnieuw als zijn eigen gegevens, de kolommen of zijn selectie veranderen (`ItemRow` met
      `memo` in `Group.tsx`, `rowKey` in `grid.ts`); inklappen of aanvinken tekent geen 150 regels meer opnieuw;
    - tekst, link, e-mail en telefoon blijven op één regel (afgekapt met …), zoals in Monday.
  - Gemeten met 1000 items, 300 subitems en 10 kolommen, productiebuild, 4 kernen:

    | | Vóór | Na | Na, cpu 4× trager |
    |---|---|---|---|
    | Eerste regels zichtbaar | 1,15–1,37 s | 0,55–0,85 s | 1,65–1,87 s |
    | Te gebruiken (knoppen reageren) | 2,4–2,6 s | 1,0–1,3 s | 3,1–3,9 s |
    | Getekende regels / DOM-knopen | 520 / 33.700 | 170 / 10.500 | |
    | Langste blokkade | 937 ms | 230–300 ms | |
    | Groep inklappen | ca. 800 ms | ca. 200 ms | ca. 930 ms |
    | Item aanvinken | | 140–200 ms | ca. 770 ms |
    | Zoeken | 150–200 ms | 70–90 ms | ca. 300 ms |

    De server doet 25 ms over het hele bord; de pagina is 130 KB (ingepakt). **Doel gehaald** op een gewone laptop.
    Op een trage of drukke laptop (4× trager) staat het bord er binnen 2 seconden.
  - **Sinds 1.57.4** houdt `useTableWindow.ts` in groepen met meer dan 25 items een kleine marge boven en
    onder de zichtbare rijen. Een open subitem, invoerveld met focus of gesleepte rij blijft bestaan.
    De selectie, het klembord en de totalen werken met de hele groep. De tijdlijn gebruikt ook een venster
    voor de balken. De namen blijven doorzoekbaar.
  - **Zelf meten** kan met `bash scripts/snelheid/run.sh 4`. Dit wist de lokale testdatabase, bouwt de
    productieversie en vertraagt de processor in Chromium vier keer. Zonder `4` draait Chromium op gewone snelheid.
    De drie meetrondes staan in `$TMPDIR/homebase-snelheid/meting.json`. Het script meet de eerste bordcel,
    het activeren van het zoeken, het volledig openen van het itempaneel, de sprong naar rij 200 en de tijdlijn.
    Het tweede bord heeft 50 groepen van elk 20 items. In `groupRuns` staan het aantal direct getekende rijen
    en kaartvelden en de tijden voor Kanban, Kalender en zoeken. De proef gaat ook via toetsenbordfocus naar
    de laatste groep en de laatste kaart. `dashboardRuns` meet hoe snel vijf blokken met zes gedeelde borden
    gevuld zijn en telt de POST-aanvragen naar die pagina tot dan toe.
    Daarna controleert het of de juiste notitie opent bij snel bladeren, of twee snel ingevoerde proefnotities
    apart bewaard blijven en of tekst die je tijdens het laden invoert behouden blijft.
    Standaard gebruikt de proef `homebase_test` en poort 3100. Met `SNELHEID_DATABASE_URL` en `SNELHEID_PORT`
    kun je een eigen lokale database met de naam `homebase_perf_<naam>` en een vrije poort gebruiken.

**R6. Subitems met eigen kolommen: kies het eenvoudigste model.**
- In 5.3 staat nu "een verborgen subitem-database per bord". Dat zet extra druk op:
  - de rechtenketen (de groepregels van het hoofditem moeten óók voor zijn subitems gelden, `access.ts:170`);
  - automatiseringen;
  - zoeken;
  - de import;
  - dupliceren.
- Een eenvoudiger alternatief: **één database, kolommen met een niveau** (`item`, `subitem` of beide).
  - De hoofdtabel toont de itemkolommen; het subitemblok toont de subitemkolommen.
  - Rechten, zoeken, automatiseringen en de werkindex hoeven dan niet te veranderen.
- **Voorstel:** maak vóór fase 0 een korte technische proef met beide modellen. Mijn verwachting is dat het tweede
  model wint.
- **Gebouwd (versie 1.34.0): het tweede model.** Elke kolom heeft een `level` (item, subitem of leeg = allebei). Het
  eerste subitem zet de subitems aan met eigen Eigenaar, Status (zelfde keuzes als het item) en Deadline; de
  bestaande kolommen gaan dan bij de items horen. Per kolom kies je in het kolommenu "Kolom bij". Mijn werk,
  afvinken en verzetten gebruiken bij een subitem de kolommen van het subitem. Via de API: `add_subitem`.

**R7. Een samentelling kan nu niet rekenen met datums.**
- `min` en `max` werken alleen op getallen (`db-compute.ts:95`). *Volgende deadline* (vroegste open deadline van de
  subitems) kan dus nog niet.
- **Voorstel:** `min` en `max` op datums, plus een filter "alleen open". Dat hoort bij fase 2.
- **Gebouwd (versie 1.39.0):**
  - *Kleinste of vroegste* en *Grootste of laatste* werken ook op datums (ook op een formule die een datum geeft).
  - Een samentelling kan *Alleen open rijen* tellen: niet in de statusgroep Klaar of Gestopt (zonder status: het vinkje
    Klaar niet aan).
  - Via de subitemrelatie rekent een samentelling op een item met zijn subitems. Op een bord met subitems staan bij
    *Kolom toevoegen* nu **Volgende deadline** (vroegste open deadline van de subitems) en **Samentelling**.
  - Ook via de API (`update_database_schema`: `onlyOpen`).

**R8. Herinneringen en herhalen staan op twee plekken.**
- Een to-do bewaart zijn herinnering in het veld "Herinnering" (op de rij). Een item krijgt een persoonlijke
  herinnering in `item_user`. Dat zijn twee mechanismen, met de kans op twee soorten fouten.
- **Voorstel:**
  - Alle herinneringen worden persoonlijk en komen in `item_user`, ook die van to-do's. Dan is er één motor voor
    herinneringen.
  - Herhalen blijft een eigenschap van de taak zelf en geldt dus voor iedereen. Dat zeggen we expliciet in de
    interface.
- **Gebouwd (versie 1.39.0):** de tabel `item_user` bestond nog niet; het werd een eigen tabel `reminders` (persoon,
  taak, tijdstip), met één motor (`src/lib/reminders.ts`, elke minuut).
  - Het belletje staat bij elke taak en elk item: in Notities &amp; taken (ook bij *Toegewezen aan mij*) en in het
    itempaneel. Ook op een item dat je niet mag aanpassen. Er komt geen veld bij op het bord.
  - De melding van een item op een bord opent het bord met het item in het paneel; de mail linkt er ook heen.
  - Geen herinnering voor wat al Klaar of Gestopt is, of waar je niet meer bij kunt.
  - Herhalen: de deadline schuift door en de herinneringen van iedereen op die taak schuiven evenveel dagen mee;
    *ongedaan maken* zet ze terug. Het menu Herhalen en het menu Herinnering zeggen dat ook.
  - Migratie 0033 zet het oude veld *Herinnering* in ieders Notities, To Do en Kalender en taken over naar de tabel
    en haalt het veld weg. Een herinnering die al verstuurd was, komt niet nog eens.
  - API en MCP: `set_reminder` en `list_reminders`; `add_note` en `update_note` gebruiken dezelfde motor.

**R9. Promoveren maakt privé ineens openbaar.**
- Een to-do is privé. Wordt hij een item, dan ziet het team de tekst, de reacties en de **versiegeschiedenis** (oude
  versies kunnen privé-aantekeningen bevatten).
- **Voorstel:** bij promoveren een duidelijke melding: "Je team ziet straks de tekst. Oudere versies gaan niet mee."
  De versiegeschiedenis van vóór het promoveren gaat standaard niet mee.

**R10. Automatiseringen stoppen stilletjes als een stagiair vertrekt.**
- Een automatisering draait met de rechten van wie hem het laatst opsloeg. Is die gebruiker uitgeschakeld, dan wordt
  dat `null` en draait er niets (`automations.ts:69-71`). Stagiairs vertrekken vaak.
- **Voorstel:**
  - Bij het uitschakelen van een gebruiker toont het beheerscherm zijn automatiseringen, en draagt *Werk overdragen*
    ze mee over.
  - Een automatisering die niet meer kan draaien, geeft een melding aan de leden van het bord die beheerrecht hebben.

**R11. De werkindex kan uit de pas lopen.**
- Een aparte tabel die in de app-code wordt bijgehouden, raakt na een import, migratie of terugzetactie ongemerkt
  verouderd.
- **Voorstel:** één schrijfpad voor rijen, plus een nachtelijke controle die de index herbouwt en verschillen logt.
  Een ontbrekende deadlinemail is precies het soort fout dat het vertrouwen van collega's kost.
- **Gebouwd (versie 1.39.0):** het ene schrijfpad bestond al: de trigger uit migratie 0029 houdt `row_assignees` bij
  voor elke manier van opslaan (scherm, API, automatiseringen, imports); de app schrijft er zelf nergens in. Nieuw is
  `src/lib/werkindex.ts`: elke nacht tussen 03:00 en 04:00 bouwt de server de index opnieuw op uit de rijen, met
  dezelfde regel als de trigger, herstelt wat ontbreekt of te veel is (in één transactie, één server tegelijk via een
  advisory lock) en logt het aantal verschillen met een paar voorbeelden. Uit te zetten met `WORK_INDEX_CHECK=off`.

**R12. Mail: bundelen, niet spammen.**
- Bij een mail per update, per @ en per toewijzing gaan er bij 30 items al snel tientallen mails per dag de deur uit.
  Ze komen allemaal uit één mailbox via Graph.
- **Voorstel:**
  - Maximaal één mail per kwartier per persoon, gegroepeerd per item.
  - Geen mail als je de melding binnen 10 minuten al in de app hebt gezien.
  - Een afmeldlink per soort melding.
- **Gebouwd (versie 1.39.0):** meldingen per mail (`src/lib/notification-mail.ts`), elke minuut bekeken. Een melding
  gaat pas per mail als hij na 10 minuten nog ongelezen is; hoogstens één mail per persoon per kwartier, met de
  meldingen gegroepeerd per item of pagina, en onderaan per soort die erin staat een afmeldlink (`/mail/uit/<soort>`,
  met een bevestigknop). Per soort aan of uit in Instellingen, en via `update_settings` (`notificationMail`).
  Standaard aan: @-vermeldingen, updates en antwoorden, toegewezen worden, delen, gedeelde ruimtes en automatiseringen;
  wijzigingen op gevolgde pagina's staan uit (het standaardpakket uit het plan). Meldingen ouder dan een dag en
  pagina's waar je niet meer bij kunt, gaan niet mee. Bij het uitrollen beginnen we bij nul: bestaande meldingen gaan
  niet alsnog per mail. Uit te zetten met `NOTIFICATION_MAIL=off`.

**R13. Nieuwe schermen achter een schakelaar.**
- Mijn werk vervangt Notities & taken. Wie daar nu dagelijks in werkt, wil niet halverwege een week een ander scherm.
- **Voorstel:**
  - Per gebruiker een schakelaar "Nieuw scherm proberen", tot het nieuwe scherm af is.
  - Zo ook voor de nieuwe hoofdtabel van een bord.

**R14. Testen zoals een gebruiker.**
- Er zijn veel unittests. Voor borden zijn ook nodig:
  - **end-to-end-tests in de browser** (Playwright staat al klaar in de omgeving) voor de belangrijkste stromen: item
    maken, status zetten, afvinken in Mijn werk en een deadlinemail;
  - een snelheidstest met een groot bord (**gebouwd**, `scripts/snelheid/`, zie R5);
  - de rechtenmatrix voor externen (4.11).

#### 0.6.7 De code zelf (nieuw)

**R47. Eerst opruimen, dan uitbreiden.**
- `BoardView.tsx` is 1016 regels en `TickTickView.tsx` 1680. Beide krijgen in dit plan veel bij: werkbalk, filters,
  subitems, een spreadsheetgevoel, Mijn werk. In zo'n bestand wordt elke wijziging riskant.
- **Voorstel:** begin fase 0 met het opdelen van beide in kleinere stukken (werkbalk, rij, cel, groep, paneel), zonder
  dat er voor de gebruiker iets verandert. Pas daarna bouwen. Het itempaneel (4.2) wordt dan één onderdeel dat het bord,
  Mijn werk en de Inbox delen.

  **Gebouwd (4 december, geen nieuwe versie: voor de gebruiker verandert er niets):**
  - `BoardView.tsx` (1083 regels) is opgedeeld in `board/`: `BoardView.tsx` (werkbalk en weergaven, 280), `Group.tsx`
    (groep, regels, itemmenu), `Subitems.tsx`, `columns.tsx` (kolomkoppen en kolom toevoegen), `cells.tsx` (label,
    personen, samenvatting), `BoardViews.tsx` (tijdlijn en formulier) en `board-model.ts` (vaste waarden zonder React).
  - `TickTickView.tsx` (1680 regels) is nu 82 regels. De logica staat in `notes/useNotesController.tsx`; de delen staan
    in `notes/`: `NotesSide.tsx` (zijbalk), `NotesList.tsx` (midden), `NotesDetail.tsx` (rechts), `NotesWidget.tsx`
    (blok op een pagina) en `shared.tsx` (types, vaste waarden en de verstelbare kolommen).
  - Het itempaneel (4.2) was al één onderdeel (`ItemPanel.tsx`) dat het bord en Mijn werk delen.
  - Nog groot: de logica van Notities (`useNotesController.tsx`, ruim 880 regels) en `Group.tsx` (400). Die delen we
    verder op wanneer we er iets aan veranderen, in plaats van nu zonder aanleiding.

**R48. Twee desktop-apps is er één te veel.**
- Naast de Electron-app in `desktop/` staat een testversie in Tauri (`desktop-rust/`), zonder workflow en zonder
  release. Elke wijziging aan de schil (inlogdomeinen, `window.homebaseDesktop`, meldingen) moet je in principe in
  beide doen.
- **Voorstel:** kies vóór mijlpaal B één van de twee. Mijn advies: Electron houden, want die heeft updates,
  signering en de workflow al. Zet Tauri in een eigen branch of archiveer hem. Ben je echt van plan over te stappen,
  dan is dat een eigen project, los van dit plan.
- **Gedaan (4 december):** Electron blijft. De Tauri-testversie is uit de repository gehaald; hij staat nog in de
  geschiedenis (commit `6df0e62`, map `desktop-rust/`) en is met `git checkout 6df0e62 -- desktop-rust` terug te
  halen.

**R49. Wat als de verbinding wegvalt?**
- Pagina's synchroniseren via Yjs en kunnen een korte onderbreking aan. Borden en Mijn werk niet: een wijziging die
  niet aankomt, is gewoon weg. Dat merk je pas later.
- **Voorstel:**
  - Een duidelijke balk "Geen verbinding – wijzigingen worden bewaard" en een wachtrij die opnieuw probeert.
  - Een mislukte wijziging is altijd zichtbaar, met "Opnieuw proberen".
  - Echt offline werken (in de trein) bouwen we niet. Dat zeggen we eerlijk in de gids.
- **Gebouwd (versie 1.39.0):** een wachtrij in de browser (`src/lib/sync-queue.ts`) en een balk rechtsboven
  (`ConnectionBar`). Zonder verbinding blijven wijzigingen op borden en tabellen (veld aanpassen, verplaatsen,
  verwijderen) en afvinken in Mijn werk op het scherm staan, met "Geen verbinding – 2 wijziging(en) bewaard". Per veld
  telt alleen de laatste waarde. Zodra de verbinding terug is, gaan ze in volgorde mee ("Weer verbonden – alles is
  opgeslagen"); tot dan laadt het scherm niet opnieuw, zodat niets terugspringt. Weigert de server een wijziging, dan
  staat die er met *Opnieuw proberen* en *Weggooien*. Een tabblad sluiten met wijzigingen in de wachtrij vraagt eerst.
  Nieuw item toevoegen en velden of weergaven aanpassen gaan niet in de wachtrij (dat zou dubbel kunnen gaan): die
  geven zonder verbinding een melding zoals voorheen.

**R50. Engels is niet alleen voor externen.**
- In de notities staat "Team China", en DTG is internationaal. Werken er collega's die geen Nederlands lezen op
  dezelfde borden, dan is R24 (Engels alleen voor externen) te smal.
- **Voorstel:** schrijf alle teksten vanaf nu via één vertaalbestand, ook als er voorlopig alleen Nederlands in staat.
  Achteraf alle teksten uit 100 bestanden halen is veel duurder.
- **Gebouwd (versie 1.39.0):** `src/lib/teksten.ts` met `t("sleutel", { waarde })`, op de server en in de browser.
  De nieuwe teksten van deze versie staan erin (updates, lege schermen, afvinken), en AGENTS.md zegt dat nieuwe
  teksten daar komen. Bestaande teksten verhuizen mee als iemand ze toch aanraakt; een Engelse versie is na vraag 40
  ("Nee") niet nodig.

## 5. Techniek: wat er onder moet

1. **Taakkern** (`src/lib/task-core.ts`): één functie die van elke rij zegt of het een taak is, en wat titel, klaar,
   deadline, eigenaar, prioriteit, herinnering, herhalen en "hoort bij" zijn. Het scherm Notities, `myTasks`, de
   herinneringen, de samenvatting en de werkindex gebruiken allemaal alleen deze functie.
2. **Bordinstellingen in het schema**: `board.dueProperty`, `board.ownerProperty` en `board.priorityProperty`, plus
   opgeslagen weergaven, standaardvolgers en de naam van een item (`board.itemNoun`, bijvoorbeeld
   "campagne/actie/promo").
   - Bij Campagneplanning wijst `dueProperty` naar *Deadline* en niet naar *Looptijd*.
   - Bij de subitems kun je kiezen of *Publicatiedatum* of *Deadline* de deadline is.
3. **Subitems met eigen kolommen.**
   - Elk bord krijgt een verborgen subitem-database met een eigen schema, zoals Monday dat ook doet.
   - De bestaande relatie `subitems: true` wijst dan naar die database in plaats van naar het bord zelf.
   - Rechten, automatiseringen (met triggers "op een subitem"), de werkindex, kalenderblokken en de import gaan uit van
     dit model.
   - Bestaande subitems zetten we over.
   - Dit moet vóór alles wat erop bouwt, dus in fase 0.
4. **Werkindex** (tabel `work_items`): de kern per to-do en per item, bijgewerkt bij elke wijziging aan een rij. Hij
   voedt Mijn werk, de Inbox, herinneringen, dashboards en workload. Hij vervangt de `LIKE`-zoekactie. De rechten
   (en de filters voor externen) blijven bij het lezen gelden.
5. **Persoonlijke laag per item**: tabel `item_user` met herinnering, bewaard, volgniveau en gelezen-tot. Zo krijgt een
   item een herinnering die alleen voor jou is.
6. **"Hoort bij"** wordt een relatieveld op je takenlijsten, naar items op elk bord. Het is alleen zichtbaar voor jou
   (het staat op jouw rij).
7. **Promoveren**: een rij verhuist naar een andere database, met dezelfde id en tekst, en de velden worden op naam en
   type overgezet. Nu weigert `movePage` dit ("Een rij blijft in zijn database", `access.ts:436`). Dit wordt een
   eigen, gecontroleerde actie.
8. **Migratie**: To Do en Kalender en taken gaan naar de takenlijsten in Notities. De oude databases blijven
   alleen-lezen als archief.
9. **Externen**: `users.kind`, `external_views`, inloggen met een code per e-mail, en de testset (4.11).
10. **API/MCP** (afspraak in AGENTS.md): `my_work`, `promote_task`, `link_task_to_item`, `get_inbox`, `reply_update`,
   `convert_action_items`, `follow_board`, `set_notification_prefs`, `get_item_activity` en
   `manage_external_view`. `my_tasks` blijft bestaan als alias.

## 8. Bronnen in de code
- **Borden:** `src/lib/board-model.ts`, `src/lib/boards.ts`, `src/components/board/BoardView.tsx`,
  `RulesDialog.tsx`, `AutomationsDialog.tsx`
- **Automatiseringen:** `src/lib/automation-model.ts`, `src/lib/automations.ts`, `src/background-jobs.ts`
- **Notities en taken:** `src/lib/notes.ts`, `src/lib/notes-model.ts`, `src/lib/databases.ts` (`myTasks`,
  r. 671–830), `src/components/database/TickTickView.tsx`
- **Pagina's en blokken:** `src/components/editor/PageEditor.tsx`, `src/components/editor/schema.tsx`,
  `DatabaseBlock.tsx`
- **Meldingen:** `src/lib/notifications.ts`, `src/lib/follows.ts`, `src/lib/digest.ts`,
  `src/lib/note-reminders.ts`, `desktop/src/meldingen.ts`
- **Rechten:** `src/lib/permissions.ts`, `src/lib/access.ts` (o.a. `movePage`, r. 436)
- **Eerdere besluiten:** `docs/bouwplan.md` (B3, nu herzien), `docs/beoordeling-eisen.html` (R06, R41, R87)
