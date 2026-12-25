# Oplevering: de rest van de visie

Stand: 23 december 2026, versie 1.76.0. Hiermee is de visie ([ux-visie.md](../ux-visie.md)) gebouwd, op de punten onder
*Niet gebouwd* na. De keuzes onderweg zijn gemaakt door de maker, omdat de eigenaar daarom vroeg; ze staan hieronder.

## Voor iedereen

- **Ctrl+K kent het scherm.** Op een bord en in een open item: status, deadline, toewijzen, groep en archiveren, voor
  één item of alles wat je koos, met één keer ongedaan maken. Collega's zijn ook te vinden.
- **Borden.** De toetsen N (nieuw item) en J (het bord in). In een cel begin je gewoon te typen: status, persoon en
  datum openen dan met wat je typte. De pijltjes lopen door subitems en geplaatste items. Bij een nieuw item in de
  tabel worden "morgen" en "@Nikita" chips.
- **Geschiedenis van dit bord**, met terugzetten. Wijzigde een collega hetzelfde na jou, dan zegt Homebase wie en
  wanneer, en blijft diens werk staan.
- **Terug te draaien in plaats van "weet je het zeker?"**: updates, groepen, sjablonen, automatiseringen, uren en
  privékolommen.
- **Lukt opslaan niet**, dan springt de waarde terug met *Niet opgeslagen · Opnieuw*.
- **Pagina's** laden zonder verspringen. *Delen* staat bovenin. Delen, verplaatsen en verwijderen zitten in het menu ⋯.
- **Zoeken, Archief en Prullenbak** werken met j, k en /.
- **Telefoon.** Grotere knoppen, het kruisje van een item is één stap terug, en Te laat staat boven de updates.

![Nieuw item met chips](batch-10/bord-n.png)
![Ctrl+K op een item](batch-10/toewijzen.png)
![Geschiedenis van een bord](batch-10/geschiedenis.png)

## Achter Labs

| Schakelaar | Nieuw |
|---|---|
| Eén regel, juiste plek | `#` kiest een bord met groep (in Notities ook een label), plakken van meer regels, de invoer blijft open |
| Dagstart | Parkeren, *Doorlopen* voor to-do's zonder datum, vandaag afgeronde to-do's weer openzetten |
| Inbox naar nul | De acties staan ook in Ctrl+K; M plant voor vandaag |
| Mobiel met je duim | + als blad boven het toetsenbord dat de plek van het scherm kent, lang drukken op een item, delen vanuit een andere app |
| Slim verwijzen | `@team` in een pagina |
| Bord als venster (nieuw) | Een bord of kalender in een pagina is een venster op dat bord, met *Mijn items* en een weekkalender |
| Notities zonder taken | De cursor staat klaar in de invoer |

Elke Labs-functie legt zich één keer uit op de plek zelf, en een tester zet hem zelf uit bij Instellingen.

![Vastleggen op de telefoon](batch-10/telefoon-plus.png)
![Te laat boven de updates](batch-10/mijn-werk-telefoon.png)

## Keuzes

- **Nieuwe accounts** krijgen de zijbalk per team meteen. Uit te zetten bij Labs in Beheer. Bestaande accounts merken niets.
- **Een kolom verwijderen** die in gebruik is, vraagt nog wel eerst om bevestiging. Een groep verwijderen niet meer.
- **Enter in de Prullenbak** bekijkt alleen; terugzetten is een eigen toets.
- **Tab** wisselt de plek van een to-do op een pagina alleen direct na Ctrl+Enter; daarna springt Tab gewoon in.
- **Vage datums** ("eind volgende week") blijven tekst. Liever geen datum dan een verkeerde.

## API en MCP

Geen wijziging aan de database en geen nieuwe dependencies.

- Nieuw: `undo_delete`, met een bon van 24 uur die alleen werkt voor wie verwijderde. `delete_comment`,
  `delete_board_automation`, `delete_row_template` en `delete_focus_record` geven die bon terug.
- Nieuw: `reopen_task`.
- `revert_activity` neemt meer wijzigingen tegelijk en slaat over wat een collega daarna wijzigde.
- `my_tasks` geeft `addedAt`; `list_notifications` geeft per groep `deadline` en `question`; `quick_capture` en items
  maken kennen een groep.

## Meting M1 tot en met M7

Gemeten met `scripts/ux-meting/` op de demodata, tegen de ontwikkelserver. De testlogin bestaat niet in een productiebuild,
dus de tijden zijn eerder te hoog dan te laag. **De proeven met collega's uit hoofdstuk 7 zijn nog niet gedaan.**

| Ambitie | Uitkomst | Oordeel |
|---|---|---|
| M1 één regel + Enter | 11 van 11 ingangen goed; corpus van ruim 200 zinnen in de tests | Gehaald |
| M2 zonder muis | 4 van 4 stromen, 0 keer Tab; de vijfde stroom is M4 | Gehaald |
| M3 vandaag binnen 10 s | Eerste regel na 0,5 tot 0,7 s, boven de vouw op computer en telefoon | Gehaald |
| M4 Inbox naar nul | 20 meldingen in 8 regels: 12 toetsen plus het getypte antwoord, 0 klikken, focus nooit kwijt | Gehaald |
| M5 rust | 33 van 33, verschuiving 0 op alle schermen | Gehaald |
| M6 nieuwe collega | Eerste to-do na 4 tot 6 s en 2 klikken (script, geen mens), geen lijsten van een ander team | Gehaald |
| M7 gedeelde notitie | 1 of 2 klikken vanaf elk scherm; Ctrl+K zegt van wie hij is | Gehaald |

Het venster van de desktop-app en een echte telefoon zijn niet gemeten.

## Niet gebouwd

- **NAV-16** en één rijsysteem voor de tabellen van Archief en Prullenbak: veel zichtbare verandering, weinig winst.
- **Per persoon "Nieuw voor mij" of een pagina verbergen**, een dagplanning met tijdblokken, AI en tips: de visie
  verwerpt die zelf (hoofdstuk 8).
- **Een laadskelet** voor losse pagina's, de Gids en Productcontrole.
- **Chips bij een nieuw item** werken in de tabel, niet in de kanban- of kalenderweergave.
- **Besluit 7, 8, 36 en 46** gaan over de werkwijze; daar hoort geen code bij.
