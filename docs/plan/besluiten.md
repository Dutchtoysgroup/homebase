# Plan: besluiten

[Overzicht](README.md) · [Besluiten](besluiten.md) · [Planning](planning.md) · [Productontwerp](productontwerp.md) · [Techniek](techniek.md) · [Vragen](vragen.md)

Wat besloten is, met de datum. Een nieuw besluit komt bovenaan bij zijn datum; wat het verandert, staat in 0.7 of bij het hoofdstuk zelf.

## Besluiten (2 december 2026)

- **B3 herzien: Homebase vervangt op den duur monday.com.**
  - Er komt geen hybride werken en geen koppeling met monday.com.
  - We bouwen alsof de overstap zo snel mogelijk komt.
  - De echte overstap gebeurt pas als alle collega's volledig overtuigd zijn (zie hoofdstuk 6).
  - De lat is dus: **alles wat collega's in Monday dagelijks doen, moet in Homebase minstens zo goed gaan.**
- **Monday is niet te koppelen.** Het moederbedrijf beheert het account en staat geen AI toe. Een overzicht van wat
  collega's in Monday gebruiken, maken we later samen, op Ricardo's laptop. Voor de overstap gebruiken we de
  Excel-export per bord (zie 6.3).
- **Externen mogen meekijken en meewerken, maar strikt afgeschermd.** Standaard zien ze niets. Je deelt alleen een
  bepaald bord of een deel ervan (zie 4.11).
- **Taken krijgen een middenweg.** Kleine to-do's blijven licht, zoals in TickTick. Projecten staan op borden. De twee
  zijn wel met elkaar verbonden (zie hoofdstuk 3).

## Besluiten (3 december 2026, uit het vragenformulier)

- **Geen akkoord van buitenaf nodig.** Ricardo heeft vrij spel. Het moederbedrijf gaat alleen over Monday, niet over
  Homebase. Na Ricardo is Sven eigenaar.
- **AI mag in Homebase.** Het AI-verbod geldt alleen voor Monday. De MCP blijft.
- **Externen zijn een handvol vaste partners**: een SEO-bureau, iemand voor de advertenties en het ontwikkelbureau.
  Het gaat niet om influencers of leveranciers. Daarom vervallen de zware voorstellen voor externen (zie 0.7).
- **Monday is per maand opzegbaar.** Er zijn ongeveer 15 stoelen van rond de € 30. Er is dus geen contractdatum om
  rekening mee te houden.
- **Teams per afdeling, met rollen.** De eerste drie teams zijn Marketing (met CRO), Business Automation en R&D. Een
  teamlead of manager bepaalt per team de afspraken, zoals de deadlinemails.
- **Volgorde:** eerst Marketing en CRO samen, dan Business Automation, dan R&D. CRO mag al tijdens de proef over.
- **Taken:** "één taak, twee gewichten" klopt. Collega's mogen zien dát je eigen stappen hebt, maar niet welke. Er
  komt een bord **Verzoeken** per team (zie 0.7).
- **Geen uren via focus.** Een focussessie telt niet als uren. Tijd bijhouden blijft een losse kolom, vooral handig
  bij externen.
- **Kleinere keuzes:**
  - telefoon via een mobiele webversie, vóór de overstap;
  - updates van externen zijn standaard intern;
  - één document per item;
  - één niveau subitems;
  - labels per bord (niet over borden heen);
  - "updates" als woord voor zowel reacties als updates;
  - de zijbalk met vier knoppen;
  - vijf mijlpalen;
  - Box voor werkbestanden;
  - een agendafeed voor Outlook, mét titels;
  - Engels alleen voor externen.
- **R&D:** het aanspreekpunt is Jeroen. R&D gebruikt mijlpalen, een basislijn, het kritieke pad en
  afhankelijkheden met vertraging.
- **Akkoord met de review:** alle voorstellen R1–R50, behalve R29, R30, R31, R35 en R46 (zie 0.7).
- **Eerst één grote laptopsessie in Monday.** Daarin verzamelen we alle gegevens. Daarna start de opruimronde
  (fase 0).
- **Aanvulling (antwoorden 42–47):**
  - Borden die overgaan: alles uit Marketing, CRO en Business Automation dat de afgelopen drie maanden is
    bijgewerkt. Van *Overig* alleen wat Ricardo aanwijst.
  - Het dashboard Uren gaat over gemaakte uren (R57).
  - Externe partner bij Business Automation is het ontwikkelbureau. Isabel bepaalt de afscherming.
  - Verzoeken zijn voorlopig alleen **dealeraanvragen**, meestal voor beeld (R56).
  - De uitgeschakelde automatiseringen mogen weg, als je ze in Homebase wel weer kunt maken. Daarvoor zijn de actie
    *archiveren* (R21) en "de maker wordt eigenaar" (bestaat al) nodig.

### 0.7 Wat de antwoorden van 3 december veranderen

**Vervallen of kleiner**
- **R29, R30 en R31 vervallen grotendeels.** Externen zijn een paar vaste partners die al nauw betrokken zijn.
  Daarom komt er geen virusscan, geen apart AVG-traject en geen eigen inlogsysteem met beveiliging tegen misbruik.
- **Inloggen voor externen wordt eenvoudiger dan in 4.11.** Homebase logt al in via Microsoft (Entra), met de
  Authenticator-app. Nodig je de paar externen uit als **gast in Entra**, dan loggen ze op dezelfde manier in, ook met
  de Authenticator. Er hoeft dan niets gebouwd te worden voor inloggen, en tweestapsverificatie zit er al in. Dit
  vervangt mijn eerdere advies (een code per mail). Het kan alleen als iemand bij jullie in Entra gasten mag
  uitnodigen (vraag 44). Lukt dat niet, dan wordt het toch een code per mail, met alleen een eenvoudige limiet op het
  aantal pogingen.
- **R35 (een apart taakscherm voor externen)** komt er alleen als het nodig blijkt. Externen zien gewoon het bord, of
  een deel ervan.
- **R46 vervalt.** Monday is per maand opzegbaar.
- **R45 wordt één regel.** Monday kost nu ongeveer 15 × € 30 = **zo'n € 450 per maand, ruim € 5.000 per jaar**. Een
  zwaarder Azure-plan (R2) kost een fractie daarvan. De businesscase is dus vooral een vraag van tijd, niet van geld.
- **R34 (teamdashboard)** komt later, als optie. Er is nu geen behoefte aan.
- **R48 (één desktop-app):** Electron blijft voorlopig. Je vindt de app traag. De traagheid zit waarschijnlijk vooral
  in de web-app zelf, niet in de schil. Electron en Tauri laden dezelfde pagina, en een bord laadt nu elke 15
  seconden helemaal opnieuw (R5). Na mijlpaal A meten we daarom twee dingen: hoe snel het bord is na R5 en R47, en
  hoeveel Tauri dan nog scheelt. Daarna beslissen we pas over overstappen.
- **Mijlpaal D (externen)** wordt veel kleiner:
  - gasten in Entra;
  - leden per bord, met afscherming per bord en per kolom;
  - updates die standaard intern zijn;
  - een eventuele Engelse versie (R24).

**Nieuw of groter**
- **R51. Verzoeken en aanvraagformulieren.** Er zijn twee soorten verzoeken:
  1. **Verzoek aan een collega:** "kun jij dit doen?". Dat wordt een item op het bord Verzoeken van het team van die
     collega. De aanvrager krijgt een melding bij *geaccepteerd*, *afgewezen* of *na X dagen nog niets mee gedaan*.
  2. **Aanvraag via een formulier:** een collega krijgt bijvoorbeeld een aanvraag van een dealer, en dient die in bij
     Marketing. Het formulier heeft eigen vragen (de velden van het item) en een deadline. Monday doet dit met
     WorkForms. Homebase heeft **formulieren al** (`src/lib/forms.ts`): elke inzending wordt een item op het bord.

  Wat er bij de formulieren nog bij moet:
  - een vaste plek in de app, "Verzoek indienen", met de formulieren van alle teams;
  - een status die de aanvrager kan volgen;
  - de drie meldingen van soort 1.

  Dit past in mijlpaal B (Marketing), want daar komen de dealeraanvragen binnen.
- **R52. Teams met rollen.** Een team is een afdeling met leden en een **teamlead** (of manager). De teamlead:
  - bepaalt de standaardafspraken van het team, zoals deadlinemails (vraag 18);
  - beheert de sjablonen en de formulieren voor verzoeken;
  - mag werk overdragen bij een vertrek (vraag 41).

  Een gebruiker kan zelf afwijken waar dat mag, bijvoorbeeld door zich uit te schrijven voor mails. De eerste teams
  zijn Marketing (met CRO), Business Automation en R&D. Hoort bij mijlpaal A, omdat Mijn werk, de meldingen en de
  zijbalk ervan afhangen.

  **Gebouwd (versie 1.35.0):** een team is een gedeelde ruimte; een lid kan teamlead zijn (meer dan één mag). Een
  teamlead heeft altijd volledige toegang en kan op het scherm van de ruimte (en via `transfer_team_work`) het open
  werk van een lid overdragen aan een ander lid. De standaardafspraken voor deadlinemails volgen met R53. De teams
  zelf (Marketing met CRO, Business Automation, R&D) maak je aan als gedeelde ruimte en wijs je een teamlead toe.
- **R53. Deadlinemails, gebruiksvriendelijk ingesteld.** Gangbaar, ook in Monday, is: wie **eigenaar** is, krijgt de
  mail automatisch; wie alleen volgt, niet. Voorstel:
  - de eigenaar(s) automatisch, 3 dagen ervoor en op de dag zelf;
  - leden en volgers alleen als ze dat zelf aanzetten;
  - onder elke mail staat "Geen mails meer over dit bord";
  - de teamlead kan het standaardgedrag voor het team wijzigen.

  Zo krijgt niemand mail over werk dat niet het zijne is.

  **Gebouwd (versie 1.37.0, standaard uit sinds 1.37.2):** eigenaren (wie als persoon bij een item of subitem staat)
  krijgen om 8 uur één gebundelde mail: op de dag zelf en 3 dagen ervoor. **Voorlopig staat dat voor elk team en voor
  privé-borden uit** (besluit 4 december), zodat niemand ongevraagd mail krijgt zolang Homebase nog niet overal in
  gebruik is; de teamlead zet het aan zodra het team overgaat. De teamlead stelt per team in of dat aan staat en hoeveel dagen
  vooraf (0, 1, 2, 3, 5 of 7), op het scherm van de ruimte en via `set_team_deadline_mail`. Ieder kiest in Instellingen
  "zoals mijn team", "altijd" of "nooit". Onder elke mail staat per bord "Geen mails meer over …" (met een knop ter
  bevestiging, zodat een mailscanner niets uitzet); de lijst staat in Instellingen en via `set_board_mail_muted`. Borden
  in je privé-ruimte volgen de standaard (dus uit; met "altijd" wel). Leden en volgers krijgen niets; mail voor volgers komt met R12.
- **R54. "Volgende deadline" wordt een berekening.** In Content & creatie vult iemand hem nu met de hand in. In
  Homebase berekent een samentelling (R7) hem: **de vroegste deadline van de open subitems**. Dat vraagt om
  datums in samentellingen (R7) plus een filter "alleen open subitems".
- **R55. Automatiseringen die over subitems gaan.** Zie 2.4. De helft van jullie automatiseringen begint bij een
  subitem en kijkt naar, of verandert iets in, het hoofditem. Homebase kan dat nog niet. Dit hoort in mijlpaal B.
