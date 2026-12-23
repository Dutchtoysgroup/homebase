# Oplevering: de zijbalk blijft kort, ook met veel borden

Stand: 23 december 2026, versie 1.77.0. Achter de bestaande Labs-schakelaar *Zijbalk per team*.

## Wat er is

- **Meer dan acht regels in een team?** Dan zie je je favorieten en wat je het laatst opende, samen zeven regels. De
  rest zit achter *Nog 13*. Een kleiner team staat er helemaal.
- **Favorieten** staan bovenaan in hun eigen team, met een ster. Het blok *Favorieten* toont in deze zijbalk alleen nog
  wat in geen team staat, zoals een los item.
- **Een team bovenaan zetten** kan met de ster naast de teamnaam. De andere teams zitten dan achter *Nog 5 teams*.
- **Niets verschuift onder je hand.** De volgorde is die van het team. Wat je opent komt erbij; pas na opnieuw laden
  kiest Homebase weer zeven regels.
- **Nieuw van een collega** telt mee in *Nog 13 · 2 nieuw* en krijgt een stip, tot je het opent of na 14 dagen.
- **Zoeken** boven de teams vindt ook pagina's en alles wat verborgen is. Het veld verschijnt vanaf twaalf borden en
  pagina's samen.

![Op de computer](zijbalk-kort/computer.png)
![Opengeklapt](zijbalk-kort/opengeklapt.png)
![Op de telefoon](zijbalk-kort/telefoon.png)

## Data, privacy en API

- Twee nieuwe tabellen: `space_pins` (welke teams je vastzette) en `page_visits` (wanneer je iets het laatst opende, één
  regel per pagina, geen geschiedenis). Alleen je eigen zijbalk gebruikt ze; er is geen scherm of tool waarmee een ander
  of een beheerder ze ziet. Het staat in de privacymelding voor nieuwe collega's.
- Bezoeken worden alleen onthouden bij wie *Zijbalk per team* aanstaat, en niet tijdens *Bekijk als*.
- API en MCP: nieuwe tool `pin_team`; `get_overview` geeft per team `pinned`. Favorieten konden al met `set_favorite`.

## Goed om te weten

- Een favoriet die onder een andere pagina hangt, staat in de zijbalk alleen bovenaan en niet ook nog op zijn oude plek.
- De eerste keer weet Homebase nog niet wat je gebruikt. Een groot team begint dan met de eerste zeven regels.
