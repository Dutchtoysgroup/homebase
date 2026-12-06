# Plan: planning en mijlpalen

[Overzicht](README.md) · [Besluiten](besluiten.md) · [Planning](planning.md) · [Productontwerp](productontwerp.md) · [Techniek](techniek.md) · [Vragen](vragen.md)

Strategie, de mijlpalen (R26), de tweede kritische ronde (0.6) en de fases met de overstap van monday.com (6). Wat er per fase gebouwd is, staat bij de fase als **Gebouwd (versie …)**.

### 0.1 Strategie en organisatie (het meest over het hoofd gezien)

**R1. "Minstens zo goed in álles" haal je niet. "Beter in wat telt" wel.**
- Monday verandert elke maand. Iemand die drie dagen per week bouwt, haalt dat nooit volledig in. Telt je de fases op
  (zes keer L, twee keer M), dan kom je bij dat tempo op ruwweg 9 tot 12 maanden.
- Collega's raken overtuigd door een paar dingen die duidelijk **beter** zijn, niet door een lijst met "ook dit kan".
  Kandidaten:
  - Mijn werk met to-do's en items samen;
  - een document per item (Notion);
  - dashboards die gewone pagina's zijn;
  - de snelheid van zoeken en snel invoeren;
  - geen kosten per gebruiker.
- **Voorstel:**
  - Per team een harde **overstapset**: alleen wat dat team echt gebruikt (uit de laptopsessie).
  - Daarnaast een korte lijst **"beter dan Monday"** die we bewust goed maken.
  - "Alles minstens zo goed" vervangt dit als lat.

**R2. Homebase wordt een bedrijfskritisch systeem. Regel het eigenaarschap.**
- Marketing, CRO en R&D gaan hun planning erin zetten. Dan moet het er altijd zijn, ook als de bouwer op vakantie is of
  vertrekt.
- Nu:
  - één bouwer;
  - hosting op een App Service **B1** (`infra/main.bicep:61`), het kleinste vaste plan;
  - **geen monitoring of alerts** (er staat geen Application Insights in `infra`);
  - achtergrondtaken die in hetzelfde proces draaien (`src/background-jobs.ts`).
- Het moederbedrijf beheert Monday zelf en is streng (geen AI). Het is dus niet vanzelfsprekend dat het een zelfgebouwd
  systeem mét toegang voor externen goedkeurt.
- **Voorstel:**
  - Vraag **vóór fase 5 (externen) en vóór de proef** expliciet akkoord aan het management en aan IT van het
    moederbedrijf.
  - Leg vast wie na Ricardo eigenaar is (Sven?), met een vervanger.
  - Voor de proef zetten we monitoring, alerts bij uitval, een getest herstel uit back-up en een zwaarder plan
    (P0v3/P1v3) aan.
  - Elk bord is altijd volledig te exporteren naar Excel. Dan zit niemand vaster dan nu in Monday.
- **Gebouwd (versie 1.39.0):**
  - **Excel-export.** Op elke database en elk bord: *Exporteren › Excel (.xlsx), alle items*. Eén blad met alle items
    en subitems (subitem direct onder zijn item, met groep, hoofditem, alle kolommen, aangemaakt en bijgewerkt), en
    een blad met alle updates. Alleen wat jij mag zien. Via de API en MCP: `export_database_excel`. Zonder extra
    pakket (een eigen kleine xlsx-schrijver, `src/lib/xlsx.ts`).
  - **Monitoring en meldingen** in `infra/main.bicep`: Application Insights met Log Analytics, een
    beschikbaarheidstest op de nieuwe route `/api/health` (server én database) vanaf drie plekken, en mails bij
    onbereikbaar en bij veel serverfouten (`alertEmail`). Ook de health check van App Service gebruikt nu
    `/api/health`. Uitrollen gaat met de hand (zie `docs/azure-setup.md`); dat moet nog gebeuren.
  - **Gevonden:** uploads boven 10 MB gaven een serverfout, omdat Next.js de body voor de proxy afkapt. De uploads
    (`api/files`, `api/import`) gaan nu buiten de proxy om; 25 MB werkt weer.
  - **Nog open:** eigenaar en vervanger vastleggen, akkoord van management en IT, het zwaardere plan (P0v3/P1v3)
    en een geteste terugzetting uit de back-up. Dat zijn afspraken, geen code.

**R3. Bij de overstap gaan bestanden verloren als we niet oppassen.**
- In een Excel-export van Monday staan bestanden als **links naar Monday-opslag**. Na het opzeggen werken die links
  niet meer.
- Updates staan maar deels in de export. Het activiteitenlog en de automatiseringen staan er helemaal niet in.
- **Voorstel:**
  - De import haalt elke bijlage op en zet hem in Homebase.
  - Werkt dat niet zonder inloggen, dan plannen we per bord een handmatige download.
  - Het activiteitenlog gaat niet mee. Dat zeggen we vooraf eerlijk.
- **Gebouwd (versie 1.39.0):** de import uit Monday (zie 6.3). Elke bijlage-link uit de export haalt Homebase op en
  zet hem in de eigen opslag. Alleen links naar Monday-opslag (`*.monday.com` en Monday's opslag bij Amazon), alleen
  https, en redirects alleen binnen die adressen. Vraagt Monday om in te loggen (dan komt er een inlogpagina terug),
  dan zoekt de import het bestand op naam in een zip met bijlagen die je erbij kunt uploaden. Lukt ook dat niet, dan
  blijft de link op het item staan en noemt het log per item welke bestanden je met de hand moet overzetten.

**R4. Er is geen plan voor de mensen, alleen voor de software.**
- Collega's die al jaren in Monday werken, hebben het volgende nodig:
  - een "van Monday naar Homebase"-gids (welk woord heet hier hoe);
  - een korte rondleiding in de app;
  - per team een vaste vraagbaak (een *champion*);
  - een overstapdag met begeleiding;
  - een snelle feedbackroute. De feedbackknop is er al.
- **Voorstel:** maak dit onderdeel van fase 7. Meet daarnaast of mensen het gebruiken: actief per week, borden die
  bijgewerkt worden en het aantal open feedbackpunten.
- **Gebouwd (versie 1.39.0):** de pagina **Gids** (in de zijbalk): een tabel van Monday naar Homebase (21 woorden,
  met waar je het vindt), korte antwoorden op "hoe doe ik…", hoe je Homebase op je telefoon zet en pushmeldingen
  aanzet, de woordenlijst en waar je hulp vraagt. Een **rondleiding** van zeven stappen langs de zijbalk start bij het
  eerste bezoek (ook voor wie Homebase al gebruikt, één keer); hij blokkeert niets, Esc sluit hem, en de Gids start
  hem opnieuw. Op een telefoon wijst hij de menuknop aan. Via de MCP: `get_guide`. Nog niet: per team een vaste
  vraagbaak met naam (dat is een keuze van de teams) en de overstapdag.
- **Gebouwd, maar uitgeschakeld: meten of mensen het gebruiken.** Op verzoek staat dit uit tot er een besluit is: er
  wordt niets bijgehouden en niets getoond. Aanzetten kan zonder codewijziging met de omgevingsvariabele
  `GEBRUIK_METEN=aan` (in Azure); zet dan ook de collega's op de hoogte. Aan ziet het er zo uit: op
  *Instellingen › Beheer* staat bovenaan **Gebruik**:
  actieve collega's deze week en vorige week (van het aantal accounts dat aan staat), borden die vorige week zijn
  bijgewerkt (van alle borden die niet gearchiveerd zijn), en open feedback (met wat in 4 weken is opgelost en wat
  niet aankwam). Daaronder een tabel over 8 weken: actief, borden bijgewerkt, wijzigingen aan items en nieuwe
  feedback. In de lijst met gebruikers staat *Laatst actief*.
  - "Actief" = die dag Homebase geopend (app) of de API/MCP gebruikt. Per collega per dag één regel
    (`user_activity_days`), niet wat iemand deed of bekeek; na 400 dagen opgeruimd. Bijgehouden vanaf het aanzetten.
  - Borden en wijzigingen komen uit het activiteitenlog, feedback uit de feedbacktabel.
  - Via de MCP (alleen beheerders, alleen als het aan staat): `admin_usage`. Ook de regel in de privacymelding
    verschijnt pas als het aan staat. Code: `src/lib/usage.ts`.

### 0.4 De opbouw van het plan

**R26. Fases rond mijlpalen in plaats van rond onderdelen.**
- Nu zitten de deadlinemails (nodig voor de proef) in fase 4. De snelheid van het bord staat er niet in. En fase 2
  is te groot.
- **Voorstel:**

| Mijlpaal | Wanneer bereikt | Inhoud |
|---|---|---|
| **A. Ricardo werkt er dagelijks mee** | Ricardo plant zijn dag alleen in Homebase | Fundament (fase 0, met R5–R8 en R11), Mijn werk, itempaneel, actiepunten uit notities, woordenlijst |
| **B. Marketing kan proefdraaien** | Campagneplanning en Planning & opvolging draaien in Homebase | Bord als spreadsheet (R20), werkbalk, kolommen (2.3), subitems met eigen kolommen, opgeslagen weergaven, kalenderblok, deadline- en @-mails (R12), import mét bestanden (R3), archiveren (R21), monitoring (R2), mobiel als dat besloten is (R23), gids (R4) |
| **C. Marketing en CRO over** | Planning & opvolging werkt helemaal | Inbox, betere updates, activiteitenlog, de 4 automatiseringen van Campagneplanning, eventueel Teams |
| **D. Externen** | Na akkoord van IT (R2) | Externe weergaven, inlogcode, Engelse versie (R24), rechtentest |
| **E. R&D over** | Waterval werkt | Fase 2b |

- Per mijlpaal leggen we **"klaar als"-criteria** vast. Bijvoorbeeld: "geen gemiste deadlinemail in 4 weken" en "een
  bord met 1000 rijen binnen 1 seconde".

**R27. Het document zelf.**
- Het plan is 870 regels geworden, met analyse, besluiten, ontwerp en planning door elkaar.
- **Voorstel:** splits het na akkoord in vier stukken:
  1. besluitenlog;
  2. productontwerp (begrippen, schermen);
  3. technisch ontwerp;
  4. planning met mijlpalen.

  Open vragen komen in één lijst die we afvinken.
- **Gebouwd (6 december):** het plan staat nu in `docs/plan/`, in vijf stukken plus een overzicht met een index van
  alle R-nummers. De open vragen staan als afvinklijst in [vragen.md](vragen.md). `docs/integratieplan.md` verwijst
  hierheen.

### 0.6 Tweede ronde: nieuwe invalshoeken

Ik ben er een tweede keer doorheen gegaan. De invalshoeken van de eerste ronde heb ik herhaald, en daar zijn nieuwe
bijgekomen:
- recht en licenties;
- beveiliging;
- vijf mensen die het een week gebruiken;
- wie het geheel bijhoudt;
- wat er uit Homebase naar buiten moet;
- geld en timing;
- de code zelf.

De nieuwe voorstellen lopen door vanaf **R28**. Eerst twee correcties op de eerste ronde.

**Correcties op de eerste ronde**
- **R14:** "Playwright staat al klaar" geldt voor mijn werkomgeving, niet voor jullie GitHub-workflows. Een testjob in
  de Controle-workflow moet nog worden opgezet. Dat is klein werk, maar niet gratis.
- **R1:** "9 tot 12 maanden" is een grove schatting, gebaseerd op de maten L en M. Het hangt vooral af van wie er
  bouwt en hoeveel dagen per week (vraag 28). Na mijlpaal A kunnen we het opnieuw schatten met echte cijfers. Tot dan
  is het een ordegrootte en geen belofte.

#### 0.6.1 Recht, licenties en beveiliging (nieuw)

**R28. De kolommen in pagina's vallen onder GPL-3.0. Dat bijt met externen.**
- `docs/licenties.md` zegt het zelf: `@blocknote/xl-multi-column` (kolommen naast elkaar in een pagina) valt onder
  **GPL-3.0**. Zolang alleen eigen medewerkers Homebase gebruiken, is dat geen probleem. Komen er **externen** bij,
  dan geef je de JavaScript in hun browser in feite aan iemand buiten de organisatie. Dan moet je onder GPL de
  broncode beschikbaar stellen. De repo is openbaar, dus dat gebeurt nu al. Maar dan moet het ook kloppen, en het
  moederbedrijf moet dat goed vinden.
- **Voorstel:** kies vóór mijlpaal D een van drie routes.
  1. Juridisch laten bevestigen dat de openbare repo genoeg is.
  2. Een commerciële BlockNote XL-licentie nemen.
  3. Het kolommenblok vervangen door een eigen variant.
- **Besluit (5 december 2026):** geen actie nu. Externen werken er weinig en licht mee; dat hoeft deze gevolgen nu niet
  te hebben. We komen erop terug als het toch een probleem blijkt.

  Mijn advies: route 3 als het klein blijft. Route 2 als jullie meer XL-onderdelen willen, zoals de PDF-export.
  Externen zien in hun eigen scherm (4.11) toch geen pagina's met kolommen. Juridisch telt waarschijnlijk niet wat ze
  te zien krijgen, maar welke code hun browser ontvangt. Daarom moet het uitgezocht worden.

**R29. Inloggen met een mailcode moet bestand zijn tegen misbruik.**
- Advies a uit 4.11 (externen loggen in met een code per mail) is gebruiksvriendelijk. Een open inlogpagina trekt wel
  pogingen aan. Er is nu **geen rate limiting**, behalve bij de Notion-koppeling en de feedbackknop.
- **Voorstel:**
  - Een code is kort geldig (10 minuten) en kan maar één keer gebruikt worden.
  - Maximaal 5 pogingen per code, en een limiet per IP-adres en per mailadres.
  - De pagina zegt altijd "als dit adres bekend is, krijg je een mail". Zo kan niemand uitzoeken welke adressen bestaan.
  - Elke inlog van een externe komt in `audit_log` (die tabel bestaat al, `schema.ts:388`).
  - Een beheerder ziet per externe wanneer die voor het laatst actief was, en kan het account met één klik afsluiten.

**R30. Bestanden van buiten zijn een nieuw risico.**
- Uploads zijn nu begrensd op 25 MB (`src/lib/files.ts:27`). Er is geen controle op het soort bestand en geen
  virusscan. Tussen collega's is dat acceptabel. Een influencer of leverancier die bestanden uploadt, is een ander
  verhaal: collega's openen die bestanden daarna gewoon.
- **Voorstel:**
  - Externen mogen alleen gangbare types uploaden: afbeeldingen, video, pdf en Office.
  - Een virusscan op de opslag (bijvoorbeeld Defender for Storage in Azure).
  - Tot de scan klaar is, toont Homebase het bestand als "wordt gecontroleerd".

**R31. AVG: influencers en externen zijn persoonsgegevens.**
- *Influencers 2026* bevat namen, handles, contactgegevens en waarschijnlijk afspraken over geld. Met externen erbij
  verwerkt Homebase ook gegevens van mensen buiten EXIT: hun naam, mailadres, inlogmomenten en uploads.
- **Voorstel:**
  - Homebase in het **verwerkingsregister** van EXIT (of DTG) laten opnemen.
  - Een korte **privacytekst** op de inlogpagina voor externen.
  - Een **bewaartermijn**: een extern account dat 90 dagen niet gebruikt is, sluit vanzelf. Na afloop van een
    samenwerking kun je de persoonsgegevens verwijderen zonder het werk te verliezen. De naam wordt dan "Oud-extern".
  - Een beheerder kan voor één persoon alle gegevens opvragen en wissen. Dat is het recht op inzage en vergetelheid.

**R32. AI en de MCP: leg vast wat mag.**
- Alles in Homebase kan via de MCP (`src/lib/api/tools.ts`). Dat is een kracht. Het moederbedrijf laat in Monday geen
  AI toe. Als dat beleid ook voor Homebase gaat gelden zodra het Monday vervangt, kan de MCP ineens een probleem zijn.
  Met externe gegevens erbij helemaal.
- **Voorstel:**
  - Neem de MCP expliciet mee in het akkoord van R2.
  - Bouw een schakelaar per ruimte of bord: "niet beschikbaar via API/MCP".
  - Externe weergaven zijn standaard nooit bereikbaar via de MCP.
- **Gebouwd (versie 1.39.0): de schakelaar.** Bij een bord (Eigenaar → *Niet beschikbaar via API en MCP*) en bij een
  gedeelde ruimte (pagina van de ruimte → *API en MCP*). Mag wie het bord of de ruimte beheert (bij een bord ook de
  eigenaar). Staat hij aan, dan:
  - weigert elke API- en MCP-aanroep het bord of de ruimte met alles erin, ook met iemands eigen sleutel;
  - verdwijnt het uit elk API-antwoord: zoeken, overzicht, Mijn werk, meldingen (een vangnet over alle tools);
  - verandert er in Homebase zelf niets. Boven het bord staat *Niet via API en MCP*.
  - Via de API kan het alleen dicht (`block_api_access`); weer openzetten kan alleen in Homebase zelf, zodat een
    AI-assistent zichzelf nooit toegang geeft.
  - **Besluit (5 december 2026):** standaard blijft alles open; wie wil, schermt een bord of ruimte af. Externe
    weergaven komen met R35.

#### 0.6.2 Een week met vijf mensen (nieuw)

Ik heb het plan doorgelopen alsof ik vijf verschillende mensen ben. Per persoon: wat gaat er mis?

**Nieuwe stagiair, dag 1.**
- Je opent Mijn werk en ziet niets. Er zijn geen to-do's, geen items en geen borden in de zijbalk.
- Je weet niet op welke borden je hoort, en niemand heeft je nog toegevoegd.
- **R33. Lege schermen vertellen wat je moet doen.** Elk leeg scherm krijgt één zin en één knop. Bijvoorbeeld in Mijn
  werk: "Nog niets aan jou toegewezen. Bekijk de borden van je team." Bij het aanmaken van een account kies je een
  team, en dan word je meteen lid van de standaardborden van dat team. Onboarding bestaat al
  (`src/lib/onboarding.ts`), dus dit sluit daarop aan.
  **Gebouwd (versie 1.39.0):** Mijn werk zegt "Nog niets aan jou toegewezen. Bekijk de borden van je team, of zet
  hierboven je eerste to-do." met een knop naar je (eerste) teamruimte, of naar het Overzicht. Met het filter Items
  of To-do's een eigen zin. Het Overzicht zonder gedeelde ruimtes heeft een knop *Gedeelde ruimte maken*. De andere
  lege schermen hadden al een zin met wat je kunt doen (bord zonder groepen met *Nieuwe groep*, automatiseringen,
  sjablonen, focus, meldingen). Nog niet: bij het eerste inloggen een team kiezen en meteen lid worden van de
  standaardborden; dat hoort bij de onboarding van mijlpaal B.

**Marketinglead die Monday al jaren gebruikt.**
- Je wilt in één oogopslag zien hoe de campagnes ervoor staan: wat loopt achter en wie zit vol. Mijn werk gaat over
  jóúw werk, niet over dat van het team.
- **R34. Een teamoverzicht is meer dan een dashboard.** Dashboards als pagina's (4.8) kunnen dit, maar alleen als iemand
  ze bouwt. Lever bij de overstap per team één **kant-en-klaar teamdashboard** mee, met:
  - te laat per persoon;
  - deze week per persoon;
  - status per campagne.

  Dat dashboard moet ook **alleen-lezen te delen** zijn met het management, zonder dat die op alle borden lid hoeven te
  worden.

**Influencer (extern).**
- Je krijgt een Engelse mail, logt in met een code en ziet één bord met je eigen items.
- Je wilt weten wat er van je verwacht wordt: de briefing, de deadline, wat je moet uploaden en waar.
- **R35. Externen hebben een taakscherm nodig, geen bordscherm.** Een bord met kolommen is voor een externe te veel. Toon
  standaard per item een kaart met:
  - titel;
  - deadline;
  - briefing (de itempagina, alleen-lezen);
  - een uploadknop;
  - de updates.

  Het bordscherm voor externen blijft een optie voor leveranciers die er echt mee samenwerken.
- **Besluit (5 december 2026):** er is nog geen eerste externe. Externen (R35 en mijlpaal D) wachten tot dat wel zo is.
  Het gaat bovendien om hooguit één persoon, nooit om influencers of grote groepen (zie 4.11). Een taakscherm of
  externe weergaven komen er dus niet; delen met een gewoon account is genoeg.

**R&D-projectleider (waterval).**
- Een stap schuift drie dagen op. Wat gebeurt er met de stappen die erop wachten? Schuiven die mee? Telt het weekend
  mee? En de kerstsluiting?
- **R36. Werkdagen en feestdagen.** Een waterval zonder werkdagen klopt nooit. Voorstel:
  - een instelling per bord "alleen werkdagen" (standaard aan voor R&D);
  - één lijst met **sluitingsdagen** voor heel Homebase, beheerd door een beheerder;
  - bij een verschuiving vraagt Homebase: **"Ook de 4 stappen die hierop wachten 3 werkdagen opschuiven?"** Dat gebeurt
    niet stilzwijgend.
  - Een basislijn (het oorspronkelijke plan als grijze balk) hangt af van vraag 21.

**Collega die vertrekt.**
- Je privé-to-do's die aan items hangen, verdwijnen met je account. Je automatiseringen stoppen (R10). Je externe
  weergaven blijven open staan. En je was eigenaar van een bord.
- **R37. Vertrek is een vaste procedure.** Er bestaat al `admin_transfer_work`. Breid die uit tot één scherm "Werk
  overdragen", dat in één keer:
  1. items en open subitems toewijst aan een opvolger;
  2. automatiseringen overzet (R10);
  3. externe weergaven van de vertrekker overdraagt of sluit;
  4. bordeigendom overdraagt;
  5. de privé-to-do's bij items **niet** overdraagt. Wel waarschuwt het: "12 privé-to-do's bij items gaan verloren.
     Wil je ze als gewone to-do's op het item zetten?" Privacy gaat voor. De opvolger ziet alleen wat de vertrekker
     kiest te delen.
- **Gebouwd (versie 1.39.0):** één scherm *Werk overdragen* (`src/components/WorkHandover.tsx`), voor beheerders in
  *Instellingen › Beheer* (alle teamruimtes) en voor teamleads op de pagina van hun ruimte (alleen die ruimte; dat is
  de aanname voor vraag 41). Kies wie vertrekt; dan staat er wat overgaat, elk met een vinkje:
  1. open items en subitems (de opvolger komt op de plek van de vertrekker; klaar werk blijft staan);
  2. de automatiseringen die de vertrekker maakte (die draaien voortaan met de rechten van de opvolger, R10);
  3. het eigenaarschap van borden (R40).
  Alleen waar de opvolger het bord mag bewerken; de rest wordt genoemd. Een beheerder die zelf geen lid is van een
  teamruimte, laat het werk daar door de opvolger overnemen (in het activiteitenlog als "Werk overdragen").
  - **Privé blijft privé:** persoonlijke herinneringen op items gaan niet mee; het scherm waarschuwt met het aantal.
    Een to-do aan een item als losse functie bestaat (nog) niet; de waarschuwing vraagt de collega ze zelf als update
    of to-do op het item te zetten. De privé-ruimte (notities, to-do's) blijft standaard privé; een beheerder kan hem
    uitdrukkelijk verhuizen (de bestaande overdracht naar "Werk van …") en het account uitzetten.
  - Externe weergaven (4.11) bestaan nog niet; als ze komen, horen ze in dit scherm.
  - API: `preview_work_handover` en `transfer_work_on_leaving`. Code: `src/lib/offboarding.ts`.

#### 0.6.3 Mijn werk mag niet overlopen

**R38. Duidelijke regels voor wat in Mijn werk komt.**
- Ricardo is eigenaar van de meeste items op Campagneplanning. Met subitems erbij staan er al snel 80 regels in Mijn
  werk. Wie eigenaar is van het item én van de subitems, ziet alles dubbel.
- **Voorstel**, als vaste regels:
  - **Subitems gaan voor.** Ben je eigenaar van een subitem, dan zie je het subitem en niet het hoofditem. Het hoofditem
    staat er dan klein bij als context.
  - **Standaard alleen wat binnen 14 dagen speelt, of te laat is.** De rest staat onder "Later" en is ingeklapt.
  - **Meerdere eigenaren:** het item staat bij ieder van hen. Afvinken in Mijn werk vinkt het item af voor iedereen,
    en Homebase zegt dat ook: "Dit zet het item op Klaar voor jou en Sven."
  - **Klaar met open subitems:** Homebase waarschuwt: "3 subitems staan nog open. Toch afronden?" Het subitem wordt
    niet automatisch afgevinkt.
  - **Lege status:** toon geen "Wijzig status" maar een grijs label "Geen status". Het label laat zien wat er is, niet
    wat je moet doen.
- **Gebouwd (versie 1.36.0):** subitems gaan voor (het hoofditem staat er klein bij), de vakken Te laat, Vandaag,
  Morgen, Deze week, Volgende week (tot 14 dagen), Later en Zonder datum (die laatste twee ingeklapt), en "Geen
  status" als grijs label. To-do's en items staan samen, met een filter. De regels staan in `src/lib/my-work-model.ts`.
  Nog niet gedaan: de waarschuwingen bij meerdere eigenaren en bij open subitems.
- **Gebouwd (versie 1.39.0):** de waarschuwingen. Afvinken van een item in Mijn werk vraagt eerst, in de regel zelf:
  "Dit zet het item op Klaar voor jou en Sven." en/of "3 subitems staan nog open; die blijven open.", met *Toch
  afronden* en *Annuleren*. Zonder andere eigenaren en open subitems vinkt hij meteen af. `complete_task` in de API
  geeft dezelfde zin terug als `note`. Code: `src/lib/completion.ts`.

**R39. Afwezig zijn hoort erbij.**
- Bij Monday is er waarschijnlijk een werkstatus (het huisje, vraag 14b). Wijs je een item toe aan iemand die twee
  weken op vakantie is, dan moet je dat zien.
- **Voorstel:** een eenvoudige **afwezig tot**-instelling per persoon. Bij het toewijzen toont het personenveld
  "afwezig tot 15 dec". Deadlinemails gaan dan ook naar de vervanger, als die is ingesteld.
- **Gebouwd (versie 1.39.0):** *Instellingen › Afwezig*: een dag (tot en met) en een vervanger. Het personenveld op
  borden en in tabellen toont "afwezig tot 15 dec" in de keuzelijst, en een gestippeld rondje met die tekst als
  tooltip. Zolang je afwezig bent, krijgt je vervanger 's ochtends een eigen mail "Deadlines van Ann" met je items
  (geen to-do's), alleen die de vervanger zelf mag zien, en volgens jouw mailinstelling (staat die uit, dan de
  afspraak van het team). Na de dag ben je vanzelf weer aanwezig. API: `get_away`, `set_away`, en `awayUntil` in
  `list_colleagues`. Code: `src/lib/away.ts`.

#### 0.6.4 Wie houdt het geheel bij? (nieuw)

**R40. Zonder regels groeit het vol borden.**
- Bij Monday maakt iedereen borden aan. Na twee jaar zijn er 40, waarvan 10 echt gebruikt. In Homebase kan elk lid een
  bord maken, en een bord is ook nog een pagina. Dat versterkt het.
- **Voorstel:**
  - Elk bord heeft een **eigenaar**, standaard de maker.
  - Een bord dat **90 dagen** niet is bijgewerkt, wordt gemeld bij die eigenaar met de vraag: "Archiveren?"
  - Teams beginnen nieuwe borden bij voorkeur vanuit **teamsjablonen** (4.9).
  - Gedeelde ruimtes per team (vraag 23), met een vaste plek voor borden.
- **Gebouwd (versie 1.39.0):**
  - Elk bord heeft een **eigenaar**, standaard de maker. Boven het bord staat "Eigenaar: Ann"; de eigenaar en wie
    volledige toegang heeft, kiezen daar een andere eigenaar (alleen collega's die het bord mogen bewerken). De
    nieuwe eigenaar krijgt een melding (in de inbox onder Toegewezen). Op Borden staat de eigenaar bij elk bord.
  - Ligt een bord **90 dagen** stil (geen wijziging aan het bord of zijn items), dan krijgt de eigenaar één keer de
    melding "Archiveren?", overdag. Boven het bord staat dan een balk met *Archiveren* en *Nog in gebruik*. De vraag
    komt pas terug als het bord na een nieuwe wijziging weer 90 dagen stil ligt.
  - **Archiveren**: het bord staat onder *Gearchiveerd* (dicht) op Borden, telt niet meer mee in Mijn werk en de
    overzichtsmails, en zijn tijdautomatiseringen staan stil. Je kunt het gewoon openen en met *Terugzetten*
    terughalen. Persoonlijke herinneringen blijven werken.
  - API: `list_boards` (met `ownerName`, `archivedAt`, en `archived: true` voor het archief), `get_board_owner`,
    `set_board_owner`, `archive_board` (ook `keep`). Code: `src/lib/board-owner.ts`.

**R41. Een kolom verwijderen mag niet stil iets anders breken.**
- Nu verwijdert `removeProperty` (`src/components/database/menus.tsx:338`) de kolom uit de weergaven van het bord zelf,
  na "Zeker weten? Klik nog eens". Automatiseringen, regels per kolom (`board_rules`), kalenderblokken op andere
  pagina's en externe weergaven kijkt hij **niet** na. Zij verwijzen straks naar een kolom die niet meer bestaat. Bij
  externe weergaven is dat een **beveiligingsrisico**: een weergave die "alleen kolom X" laat zien, moet nooit
  terugvallen op "alles".
- **Voorstel:**
  - Bij verwijderen toont Homebase wat er nog van de kolom afhangt: "Gebruikt in 2 automatiseringen, 1 kalenderblok
    en 1 externe weergave."
  - Externe weergaven werken alleen met een lijst van kolommen die **wel** zichtbaar zijn (deny-by-default). Een
    verdwenen kolom is dan gewoon weg en lekt niets.
  - Hernoemen is altijd veilig: alles verwijst naar het id van de kolom, niet naar de naam.
  - **Uitzondering:** de notitiekant zoekt velden nu op **naam** (Deadline, Klaar, Prioriteit; zie 1.5). Dat is precies
    waarom `board.dueProperty` en de andere instellingen in het plan staan. Die moeten er dus vóór de proef zijn.
- **Gebouwd (versie 1.39.0):**
  - Bij *Veld verwijderen* toont Homebase eerst wat er van het veld afhangt (`src/lib/property-usage.ts`): de
    deadline- of statuskolom van taken, filters en sorteringen per weergave, formuliervragen, formules, samentellingen
    (ook in databases die hierheen koppelen), automatiseringen, rechten op de kolom en grafieken of blokken op
    pagina's. De groepkolom van een bord kan niet weg. Ook als API-tool `get_property_usage`.
  - Verwijderen ruimt op de server op, ook via de API: verwijzingen in het schema gaan weg (`withoutProperties`, ook
    `board.dueProperty`), regels per kolom gaan weg en automatiseringen die het veld noemen, gaan **uit**.
  - Hernoemen is nu echt veilig: formules gebruiken `prop("Naam")`, die schuiven bij het opslaan mee naar de nieuwe
    naam (`renameInFormulas`).
  - Externe weergaven bestaan nog niet. Als ze komen (mijlpaal D), dan met een lijst zichtbare kolommen
    (deny-by-default), zoals hierboven voorgesteld.

#### 0.6.5 Wat er naar buiten moet (nieuw)

**R42. Deadlines in Outlook.**
- Collega's leven in Outlook. Een deadline die alleen in Homebase staat, zien ze niet naast hun afspraken.
- **Voorstel:**
  - Een persoonlijke **agendafeed (ICS)** van Mijn werk, met deadlines van items en to-do's met een datum. Die
    abonneer je één keer in Outlook. Alleen-lezen, met een geheime link die je opnieuw kunt maken.
  - Eenvoudig en zonder rechten in Microsoft 365. Wel een AVG-afweging: titels van items komen dan in Outlook te
    staan. Mag dat (vraag 36)?
- **Gebouwd (versie 1.39.0):** *Instellingen › Agenda in Outlook* maakt een geheime link
  (`/agenda/<id>.<geheim>.ics`). Erin staan je open to-do's en items met een datum, met titel (vraag 36: "Ja, met
  titels"): zonder tijd als hele dag, met tijd als afspraak van een half uur, met een link terug naar het item. Het
  geheim is een HMAC met `AUTH_SECRET`, dus de database bevat niets waarmee je de link kunt namaken, en je ziet hem
  altijd terug. *Nieuwe link maken* zet de oude meteen uit; *Link uitzetten* haalt hem weg. Ook via de API
  (`get_calendar_feed`, `reset_calendar_feed`). Code: `src/lib/agenda-feed.ts`.

**R43. Bestanden: Box of Homebase?**
- `files.ts` zegt nu "Zet het in Box en plak de link" boven 25 MB. Bij Monday staan bestanden in Monday. Na de overstap
  komen ze óf in Azure-opslag van Homebase (meer kosten, back-up nodig, virusscan via R30), óf in Box (al betaald,
  al beheerd, maar dan alleen links).
- **Voorstel:** spreek één regel af:
  - **Werkbestanden** zoals briefings, ontwerpen en contracten horen in Box. Op het item staat een link, met een
    voorbeeld als dat kan.
  - **Kleine bijlagen** zoals screenshots en een pdf van een offerte mogen in Homebase.
  - Bij de import (R3) gaan Monday-bijlagen naar Homebase-opslag, want Box-mappen per item aanmaken is te veel werk.
- **Gebouwd (versie 1.39.0):** een bestandenkolom neemt naast uploads ook **links** (alleen https), met een eigen
  knop in de cel. Een link naar Box heet in de cel *Box-map* of *Box-bestand*, een SharePoint-link krijgt de
  bestandsnaam. Boven 25 MB zegt de melding nu dat werkbestanden in Box horen en dat je de link toevoegt met de
  linkknop. Via de API (`add_row`, `update_row`) kun je ook links zetten; een ongeldige waarde geeft nu een fout in
  plaats van stil te verdwijnen. Een voorbeeld van een Box-bestand in Homebase kan niet zonder inloggen bij Box; dat
  laten we zo.

**R44. Zoeken moet ook veldwaarden en updates vinden.**
- Zoeken kijkt nu naar de titel en de tekst van de pagina (`search_vector` in `drizzle/0001_editor.sql`), niet naar
  **veldwaarden** en niet naar **reacties/updates**. In Monday zoek je op een influencernaam in een tekstkolom, of op
  een woord uit een update. In Homebase vind je die nu niet.
- **Voorstel:** neem veldwaarden (tekst, keuze, personen) en updates op in de zoekindex. Dat kan in de werkindex
  (R11), die er toch komt. Hoort bij mijlpaal B.
- **Gebouwd (versie 1.39.0):** een kolom `extra_text` naast de tekst van de pagina, bijgehouden door triggers in de
  database (migratie 0034, functie `page_extra_text`): tekstvelden, keuzes en statussen op naam, personen op naam, en
  alle updates bij de pagina of het item. Hij telt mee in de zoekindex (lichter dan titel en inhoud), en het stukje
  tekst bij een treffer komt er ook uit. Relaties, datums en getallen tellen niet mee. Een hernoemde keuze of persoon
  zet de nachtelijke ronde van R11 goed (`refreshExtraText`).

#### 0.6.6 Geld en timing (nieuw)

**R45. Maak de businesscase één keer op papier.**
- De overstap kost bouwtijd, beheer en Azure. Daar staan Monday-licenties tegenover. Ik ken geen van die bedragen, dus
  ik vul ze niet in.
- **Voorstel:** een halve pagina met:
  - Monday-kosten per jaar (stoelen × prijs);
  - Azure nu, en na R2 (zwaarder plan, monitoring, opslag, virusscan);
  - bouw- en beheertijd;
  - wat Homebase extra oplevert (R1).

  Dat is precies het stuk waarmee je het akkoord van R2 haalt.

**R46. Het Monday-contract bepaalt de planning.**
- Wanneer verlengt het Monday-contract, en voor hoe lang? Valt de verlenging vóór mijlpaal C, dan betaal je mogelijk
  nog een jaar door. Of je verlengt met minder stoelen.
- **Voorstel:** zet de verlengdatum als vast ankerpunt in de planning. Plan mijlpaal C minstens 2 maanden ervoor, zodat
  er tijd is om terug te vallen.

#### 0.6.8 Wat dit betekent voor de mijlpalen

| Mijlpaal | Komt erbij |
|---|---|
| **A** | R47 (opruimen), R38 (regels voor Mijn werk), R41 (kolomverwijzingen en `dueProperty`), R50 (vertaalbestand), R33 (lege schermen) |
| **B** | R44 (zoeken), R42 (Outlook-feed), R43 (bestandsregel), R49 (verbinding), R34 (teamdashboard), R48 (één desktop-app), R39 (afwezig) |
| **C** | R37 (werk overdragen), R40 (bordeigenaar en archiveren), R36 als CRO het nodig heeft |
| **D** | R28 (licentie), R29 (inlogcode), R30 (virusscan), R31 (AVG), R32 (MCP), R35 (taakscherm voor externen) |
| **E** | R36 (werkdagen en verschuiven) |
| **Vóór alles** | R45 (businesscase) en R46 (contractdatum), want die bepalen of en wanneer |

## 6. Fasering en de overstap van monday.com

### 6.1 Fases
Per fase komt er een `minor`-versie en gaat de desktop-app mee (AGENTS.md). S = dagen, M = 1–2 weken, L = 3+ weken.
Het is een ruwe schatting voor één ontwikkelaar met Claude Code.

| Fase | Inhoud | Desktop-schil | Grootte |
|---|---|---|---|
| **0. Fundament** | De punten uit 1.5, taakkern, bordinstellingen (deadlinekolom, naam van een item), subitems met eigen kolommen, werkindex | n.v.t. | L |
| **1. Werk centraal** | Mijn werk (3.5), itempaneel, de drie bruggen, snel invoeren, migratie van To Do, zijbalk | Globale sneltoets voor snel invoeren | L |
| **2. Bord op Monday-niveau, borden in pagina's** | Werkbalk (persoon, filter, sorteren, verbergen, groeperen), meerdere rijen tegelijk aanpassen, nieuwe kolomkiezer met alle bestaande types plus Priority, Dropdown, Connect boards en Mirror, de combo "deadline met status" (2.3), opgeslagen weergaven (kanban, kalender, tijdlijn, *Mijn weergave*), leden van een bord, vorm (statusvlak, looptijd met voortgang, ingeklapte groep, archiefgroep), hoofdtabel als blok, gekoppelde weergaven, `/bord`, **kalender- en grafiekblok over borden** met de instellingen uit 2.2. Daarmee kun je *Planning & opvolging* als pagina nabouwen | n.v.t. | L |
| **2b. Projecten (R&D)** | Waterval/Gantt: afhankelijkheden met pijlen, mijlpalen, kritieke pad, basislijn en voortgang per fase, voortbouwend op "Wacht op" en de bestaande tijdlijn. Nodig vóór R&D overstapt, niet vóór marketing | n.v.t. | L |
| **3. Notities → werk** | Actiepunten, chips, gekoppelde notities | n.v.t. | M |
| **4. Samenwerken** | Inbox, bord volgen, meldingsvoorkeuren met mail bij @ en antwoorden, deadlineherinneringen als persoonlijke instelling (3 dagen ervoor en op de dag), betere updates, activiteitenlog, Teams-meldingen (als dat mag) | Een melding opent het itempaneel; de badge telt de Inbox | L |
| **5. Externen** | Vervalt grotendeels: het gaat om één persoon (zie 4.11). Een gewoon account met een gedeelde pagina of een gedeeld bord is genoeg | n.v.t. | S |
| **6. Automatiseren en overzien** | Nieuwe triggers en acties, receptengalerij, dashboards, workload, hubsjablonen | n.v.t. | L |
| **7. Overstap** | Pariteit afronden, import uit Monday-Excel, proefperiode met collega's (6.2–6.4) | n.v.t. | M |

Fase 0 kan meteen. Fase 1 levert het meeste op.

**Fase 2b gebouwd (versie 1.44.0):** de tijdlijn is een waterval.
- **Afhankelijkheden met wachttijd.** *Wacht op* bestond al; een getalkolom *Wachttijd* zegt hoeveel (werk)dagen een
  item na het eind van zijn voorganger begint (negatief = overlap). De pijl toont de wachttijd (*+2*).
- **Mijlpalen.** Een vinkjeskolom *Mijlpaal*: een aangevinkt item is een ruit op de tijdlijn.
- **Werkdagen en sluitingsdagen (R36).** Per bord *Alleen werkdagen* (Tijdlijn › Planning): weekenden en
  sluitingsdagen tellen niet mee in duur, wachttijd en doorschuiven, en zijn grijs (sluitingsdagen gestreept).
  Beheerders zetten de sluitingsdagen voor heel Homebase op de beheerpagina.
- **Doorschuiven met een vraag.** Verschuif je een item waar iets op wacht, dan vraagt de tijdlijn: *"Ook de 4
  stappen die op Ontwerp wachten 3 werkdagen opschuiven?"* Ja schuift ze naar hun vroegste begin met dezelfde duur;
  nee laat ze staan (wat te vroeg begint, krijgt een gestippelde rode rand). Naar voren trekken gebeurt nooit vanzelf.
- **Kritieke pad.** Aan te zetten per bekijker: de stappen zonder speling krijgen een rode rand en rode pijlen; bij
  elke balk staat de speling. De legenda noemt de einddatum van het project.
- **Basislijn.** *Basislijn vastleggen* bewaart per item begin en eind (één basislijn per bord, opnieuw vastleggen
  vervangt hem). Aangezet staat hij als grijze streep onder elke balk, met "3 werkdagen later dan de basislijn".
- **Hubsjabloon *Project (waterval)*** met fases als groepen, Wacht op, Wachttijd, Mijlpaal, alleen werkdagen en een
  tijdlijn *Waterval*, plus de recepten *Je kunt beginnen* (als alles waar een item op wacht klaar is), *Vastgelopen*
  en de herinnering.
- **API en MCP:** `get_board_schedule` (per item duur, speling, kritiek, mijlpaal, basislijn en afwijking),
  `reschedule_board_item` (met of zonder meeschuiven), `set_board_baseline`, `get_closure_days` en
  `set_closure_days`; in het schema `schedule.workdays`, `schedule.lagProperty` en `schedule.milestoneProperty`.
- **Nog open, voor de laptopsessie met R&D:** andere soorten afhankelijkheden dan einde → begin (begin → begin),
  voortgang per fase als balk, en of de basislijn per fase of per project moet. Dat bouwen we als R&D erom vraagt.

**Proefcasus, zoals Liv's werkplek dat was voor Notion.**
- Na fase 2 bouwen we *Campagneplanning* (met subitems) en *Planning & opvolging* na in Homebase, vanuit een
  Excel-export.
- Als die twee daar beter werken dan in Monday, is dat het eerste bewijs voor de collega's.
- De importer bouwen we daarom vroeg, tegen een echte export.
- Exportbestanden en testdata met namen komen **nooit** in de repository, want die is openbaar. Testdata maken we
  anoniem.

### 6.2 Pariteit
- **Wat gebruiken de collega's?** Na de sessie op Ricardo's laptop maken we een lijst. Per team: de borden, de
  kolomtypes, de weergaven, de automatiseringen en integraties, wie gast is, en wat men op de telefoon doet.
- **Elk punt krijgt een label:**
  - *moet vóór de overstap*;
  - *mag later*;
  - *doen we anders*.
- **Wat op "moet" staat, gaat vóór fase 6.**

### 6.3 Import uit Monday
De API mag niet. Daarom gebruiken we de **Excel-export per bord**, die iedere gebruiker zelf kan downloaden. Daarna
kies je in Homebase *Importeren uit Monday*:
- groepen worden groepen;
- kolommen worden kolomtypes;
- items worden items, en subitems worden subitems;
- updates worden updates, voor zover ze in de export staan.

Automatiseringen, rechten en weergaven gaan niet mee. Die zetten we met een overstapchecklist per bord opnieuw op. (**Gebouwd**, zie hieronder.)

**Gebouwd (versie 1.39.0):** *Instellingen › Importeren › Importeren uit Monday*.
- Je kiest de Excel-export. Homebase laat eerst zien wat erin staat (items, subitems, groepen, bijlagen, updates) en
  stelt per kolom een soort voor op naam en inhoud: persoon, status, keuze of meerdere keuzes, datum (ook een periode
  zoals *Timeline*), getal, bestanden, link, e-mail, telefoon, vinkje of tekst. *Subitems*, *Item ID* en de
  logkolommen van Monday gaan standaard niet mee. Per kolom kun je de soort aanpassen of de kolom overslaan.
- Groepen worden groepen, subitems worden subitems met hun eigen kolommen (R6), statussen beginnen met de
  standaardset en krijgen er de eigen labels van het bord bij (met een passende kleur en statusgroep). Personen
  worden op naam (of een unieke voornaam) aan collega's gekoppeld; wie niet gevonden wordt, staat in het voorbeeld
  en in het log.
- Updates uit het tweede blad komen als reactie bij hun item ("Uit Monday (naam, datum): …"), zonder meldingen.
  Ook het importeren zelf stuurt geen meldingen en start geen automatiseringen.
- De import loopt op de achtergrond, net als die uit Notion; het log zegt wat er niet paste. Via de API en MCP:
  `import_monday_board` (met `preview`) en `list_imports`.
- **Overstapchecklist (versie 1.46.0).** Na een import staat er in de bordkop een knopje *Overstap 3/10* met wat je
  nog opnieuw opzet: eigenaar kiezen, delen met je team, personen koppelen, kolommen nalopen en bijlagen overzetten
  (deze drie alleen als de import er iets over meldde, met de namen, kolommen en bestanden erbij), deadlinekolom,
  weergaven, automatiseringen (met een knop naar de recepten, die passen bij de kolommen van het bord), collega's
  laten weten en het Monday-bord op alleen-lezen. Wat Homebase zelf ziet, vinkt vanzelf af: gedeeld met meer mensen,
  een extra weergave, een deadlinekolom (gekozen of zo genoemd) en een automatisering. De rest vink je zelf af.
  Alleen de eigenaar en wie volledige toegang heeft, zien en bewerken de lijst. *Klaar, verbergen* bewaart hem; via
  ⋯ › *Overstapchecklist* open je hem weer, of start je er een voor een bord dat niet uit Monday komt. Tabel
  `board_checklists`, code in `src/lib/board-checklist.ts`. Via de API en MCP: `get_board_checklist` en
  `update_board_checklist`.
- Nog te doen: een echte export van *Campagneplanning* erdoorheen halen. Het voorbeeldbestand in de tests is
  verzonnen, naar de opbouw van een Monday-export; wijkt een echte export af, dan passen we de lezer aan.

### 6.4 Wanneer is iedereen overtuigd? (voorstel)
1. **Eén team werkt 4 weken alleen in Homebase**, met zijn echte borden. Dat gaat in de vorm van het testplan voor
   Notion.
2. **Er staat geen enkel *moet*-punt meer open.**
3. **Elke collega zegt "ja" of "ja, mits".** Elke *mits* wordt een punt op de lijst.
4. **Pas dan stappen de andere teams over**, één voor één. Monday wordt alleen-lezen en daarna opgezegd.

**Volgorde van de teams (voorstel):**
1. **Marketing** stapt als eerste over, met Campagneplanning, Content & creatie en Planning & opvolging.
2. **CRO** volgt, met *Project LP's en PDP's*. Dat bord staat al op het gedeelde dashboard, dus CRO moet kort na
   marketing over. Anders werkt het dashboard half.
3. **R&D** stapt over na fase 2b (waterval).

Het gedeelde dashboard maakt het lastig om team voor team over te stappen. Mogelijke oplossing: CRO zet zijn bord al
tijdens de proefperiode van marketing over. Dat staat als vraag 20.
