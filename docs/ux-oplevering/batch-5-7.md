# Oplevering: Mijn werk, Notities, batch 5, 6 en 7, en de vlaggenschepen Dagstart en Eén regel

Stand: 22 december 2026, versie 1.72.0. Alles in één oplevering. Wat het scherm echt anders maakt, staat achter
Homebase Labs en is uit tot een beheerder het aanzet. De rest van dit stuk zegt per onderdeel voor wie het geldt.

## Voor iedereen, meteen

**Mijn werk is de plek voor al je to-do's**
- Elke to-do heeft een lijst, prioriteit, herhaling en herinnering, met Ongedaan maken. Filteren op lijst kan bovenaan.
- "+ To-do toevoegen" onder elk vak; de dag van het vak komt er vanzelf bij (Deze week wordt vrijdag).
- *Alles tegelijk* bij Te laat: verzet of parkeer alles in één keer.

**Typen zoals je praat (batch 5)**
- Eén ontleding voor alle invoervelden: dag, tijd, termijn, herhaling, prioriteit en label. Je ziet het als chip en haalt
  het met een klik weg.
- Op het bord verschijnen chips alleen als er iets herkend wordt. Een nieuw item neemt over waar je op filtert. Valt
  het toch buiten je filter, dan zegt de melding dat, met *Toon*.
- Meer regels plakken geeft de vraag of het losse items moeten worden.

**Van notitie naar actie.** Elke regel in een notitie wordt met Ctrl+Enter of een klik een to-do voor jou.

**Delen.** Na het delen zie je waar je collega de notitie vindt.

**Nieuwe collega (batch 6).** Een nieuw account begint neutraal, kiest een team, krijgt het startpakket van dat team en
drie eerste stappen. Bestaande accounts merken hier niets van.

**Telefoon (batch 7)**
- Tikdoelen van 44 px zonder ander uiterlijk; Mijn dag en Vandaag bovenaan; meldingen op één regel.
- Bord: het potlood en ⋯ in de naamkolom zijn weg, zodat de naam leesbaar is (besluit 32). Gemeten: van 100 naar 159 px,
  en met een gesprek erbij van 66 naar 125 px. Het menu komt met lang drukken of als je de regel aanvinkt; hernoemen
  doe je in het geopende item.
- De rondleiding heeft op de telefoon vier stappen in plaats van acht.

## Achter Labs, per persoon of voor iedereen aan te zetten

| Schakelaar | Wat je krijgt |
|---|---|
| Dagstart | Een voorstel voor vandaag, met de reden erbij, en *Doorlopen* voor wat te laat is |
| Eén regel, juiste plek | `Banner checken #campagne vrijdag @Nikita`: een item op het bord, in Mijn werk, Ctrl+K en Snel vastleggen. Eén zin zegt vooraf waar het komt en wie een melding krijgt |
| Notities zonder taken | Notities heet Notities: Recent, Vastgezet, Gedeeld met mij per collega, je lijsten, sjablonen en zoeken in de hele tekst. To-do's staan in Mijn werk |
| Zijbalk per team | Borden en pagina's van een team bij elkaar |
| Mobiel met je duim | Onderbalk met +, vegen in Mijn werk, Inbox en Notities (rechts klaar of vastzetten, links later), lang drukken voor het menu, en vegen omdraaien in Instellingen |
| Inbox naar nul | Bestond al |

## Voor en na

| | Voor | Na | Na, met Labs |
|---|---|---|---|
| Mijn werk | [voor](batch-5-7/voor-mijn-werk.png) | [na](batch-5-7/na-mijn-werk.png) | [Labs](batch-5-7/na-mijn-werk-labs.png) |
| Notities | [voor](batch-5-7/voor-notities.png) | gelijk | [Labs](batch-5-7/na-notities-labs.png) |
| Mijn werk, telefoon | [voor](batch-5-7/voor-mijn-werk-telefoon.png) | [na](batch-5-7/na-mijn-werk-telefoon.png) | [Labs](batch-5-7/na-mijn-werk-telefoon-labs.png) |
| Bord, telefoon | [voor](batch-5-7/voor-bord-telefoon.png) | [na](batch-5-7/na-bord-telefoon.png) | |
| Nieuwe collega, telefoon | | [na](batch-5-7/na-nieuwe-collega.png) | |
| Eén regel | | | [Ctrl+K](batch-5-7/na-een-regel-ctrlk.png), [Snel vastleggen](batch-5-7/na-een-regel-vastleggen.png) |

## API, MCP en rechten

- **Rechten:** alleen beheerders maken nog een team, ook via `create_shared_space`. Anderen vragen een team aan.
- **Nieuw:** `get_day_proposal`, `get_team_requests`, `request_team`, `cancel_team_request`, `answer_team_request`,
  `get_starter_pack`, `set_starter_pack`.
- **Uitgebreid:** `parse` op `add_task`, `add_note` en `add_row`; `boardId` en `assignees` op `quick_capture`; extra
  velden in `list_notes`; `template` op `add_note`. Zonder die velden werkt alles als voorheen; alleen `quick_capture`
  leest nu ook een tijd en een herhaling.
- Geen wijziging in het databaseschema. Nieuwe instellingen staan in `app_settings`.

## Controle

- Zonder Labs zijn op de computer het bord, de zijbalk, Borden, Inbox en Notities tot op de pixel gelijk aan 1.71.0
  (1440×900, dezelfde gegevens). Op de telefoon is op het bord alleen de naamkolom anders.
- 1433 tests groen, typecheck van web en desktop groen, productiebuild gelukt.
- Met alle schakelaars tegelijk aan: geen fouten in de console en geen horizontale overloop, 1440 en 390 breed.

**Niet getest:** een echte iPhone of Android (alleen nagebootst), inloggen met een echt nieuw Microsoft-account, en de
installatie op een echt beginscherm.

## Wat niet is gebouwd, of anders

- **In Notities blijft `#` een label**, geen bord. Twee betekenissen in één veld bleek verwarrend.
- **"+ item toevoegen" op een bord kent geen `#` en `@`:** je bent al op het bord.
- **Een notitie kent geen "later".** Links vegen doet daar niets; rechts zet vast.
- **Goedkeuren van een teamverzoek** heeft geen Ongedaan maken; de beheerder haalt iemand uit het team in Beheer.
- **De desktop-app** zegt in zijn menu nog "Notities & taken" zolang die schakelaar niet voor iedereen aan staat.
- **Nog niet gedaan:** de kaart "Even afhandelen" en het bordblok als venster. De regel "Zonder datum", het `@`- en
  `[[`-menu, de hoverkaart en "Hier genoemd" kwamen in 1.74.0 (`batch-8.md`).
- **Een hele lijst delen** is een voorstel zonder code: `docs/ux-voorstel-lijsten-delen.md`.
