# Oplevering: batch 1 "Fouten"

Stand: 19 december 2026, versie 1.68.2. Voor iedereen, zonder Labs-flag: het zijn fouten uit de audit
(`docs/ux-audit.md`) en de besluiten 5, 6, 10, 16 en 42 uit `docs/ux-visie.md` 3.3.

## Wat er is veranderd

**Ongedaan maken op het bord (BO-2, BO-3, BO-4)**
- Ctrl+Z draait altijd je laatste stap terug, ook als de focus op een cel staat. Er wordt nooit een oudere stap
  overgeslagen.
- Elke knop *Ongedaan maken* in een melding draait precies zijn eigen stap terug.
- Een item met subitems komt in één stap helemaal terug. Hetzelfde geldt voor plakken, bulkacties, slepen naar een
  andere groep en meeschuiven in de tijdlijn.
- Is een veld intussen door iemand anders gewijzigd, dan wordt dat veld niet overschreven. Je krijgt dan de melding
  "Niet teruggezet: dit is intussen weer gewijzigd."
- Het pure model staat in `src/lib/undo-model.ts`, de stapel in `useDatabase.ts`.

**Invoer en datums (MW-1, MW-2, MW-7, MW-15, MW-17, NT-1, NT-2)**
- **Mijn werk:**
  - Een nieuwe to-do staat er meteen. Wat je direct na Enter doortypt, gaat niet meer verloren.
  - Een to-do zonder datum komt op Mijn dag, met de chip "Mijn dag" in het veld. Weghalen kan met een klik op de
    chip of met Backspace.
  - De melding biedt *Openen* en *Ongedaan maken*.
  - Mislukt opslaan, dan komt de tekst terug met *Opnieuw*.
- **Eén ontleding voor alle ingangen.** Notities (ook in Alles en Postvak In), Snel vastleggen, Ctrl+K en de API
  (`quick_capture`) gebruiken dezelfde. Nieuw daarin zijn "12 dec", "3 januari" en "!!" voor hoge prioriteit.
- **Snel vastleggen:** Enter bewaart, Shift+Enter geeft een nieuwe regel. De melding zegt wat er herkend is.
- **Tellers:** de tellers bovenaan Mijn werk tellen nu met dezelfde regel als de vakken.
- **API:**
  - `quick_capture` ontleedt standaard. Met `parse: false` wordt de tekst bewaard zoals hij is. Het antwoord geeft
    `kind` en `recognized`.
  - `add_task` kreeg `myDay: true`, zodat de API kan wat Mijn werk kan.

**Kleine fouten en teksten (IB-12, IB-13, PB-2, PB-5, NAV-6, besluit 6)**
- Een zelfgezette herinnering heet overal "Herinnering: …", in de bel, de Inbox, push, mail en de desktop-app.
- Na *Oudere meldingen* blijft wat al geladen is staan als je iets afhandelt.
- Enter in een paginatitel zet de cursor aan het begin van de inhoud.
- Het slash-menu heeft nu "Bord" en "Leeg bord" met unieke titels. Er blijven geen spookregels meer hangen.
- Ctrl+K toont borden en pagina's uit de zijbalk meteen. Tijdens het zoeken staat er "Zoeken…" en pas daarna
  eventueel "Niets gevonden.".
- De eerste Tab geeft de knop "Naar de inhoud". De inhoud staat in één `<main>`.
- Verwijzingen naar schermen die niet meer bestaan zijn weg: Overzicht, To Do, Kalender en taken, en werken in
  Monday. Dat geldt voor de gids, de startchecklist en de sjablonen voor nieuwe pagina's. Bestaande pagina's van
  gebruikers zijn niet aangeraakt.
- Een nieuwe test (`tests/verwijzingen.test.ts`) bewaakt dat deze verwijzingen niet terugkomen.

**Na de screenshots nog gerepareerd**
- Op 390 liep het invoerveld van Mijn werk met de chip buiten beeld.
- Een melding met twee knoppen brak op een smal scherm in drie regels.
- De knoppen na Snel vastleggen hadden geen ruimte tussen elkaar.

## Voor en na

Zelfde demodata (Sanne). Gemaakt met dezelfde stappen voor en na.

| Scenario | Voor | Na |
|---|---|---|
| Mijn werk: to-do zonder datum, Enter, meteen doortypen | [1440](batch-1/voor-mijn-werk-nieuw-1440.png) · [390](batch-1/voor-mijn-werk-nieuw-390.png) | [1440](batch-1/na-mijn-werk-nieuw-1440.png) · [390](batch-1/na-mijn-werk-nieuw-390.png) |
| Notities, Alles: "Box bellen morgen !hoog" | [1440](batch-1/voor-notities-datum-1440.png) · [390](batch-1/voor-notities-datum-390.png) | [1440](batch-1/na-notities-datum-1440.png) · [390](batch-1/na-notities-datum-390.png) |
| Ctrl+K, "camp", vóór het antwoord van de server | [1440](batch-1/voor-ctrl-k-zoeken-1440.png) · [390](batch-1/voor-ctrl-k-zoeken-390.png) | [1440](batch-1/na-ctrl-k-zoeken-1440.png) · [390](batch-1/na-ctrl-k-zoeken-390.png) |
| Slash-menu "/bord" | [1440](batch-1/voor-slash-bord-1440.png) · [390](batch-1/voor-slash-bord-390.png) | [1440](batch-1/na-slash-bord-1440.png) · [390](batch-1/na-slash-bord-390.png) |
| Snel vastleggen | [1440](batch-1/voor-vastleggen-1440.png) · [390](batch-1/voor-vastleggen-390.png) | [1440](batch-1/na-vastleggen-1440.png) · [390](batch-1/na-vastleggen-390.png) |

## Nog open, eerlijk gezegd

- **Geen muisroute voor één celwijziging en een nieuw item op het bord.** Ctrl+Z werkt wel, maar er komt bewust nog
  geen melding met een knop. Dat hoort bij de app-brede undo-laag in batch 3.
- **Wijzigingen in het itempaneel staan nog niet op de stapel van het bord.**
- **Ctrl+Z vlak na het aanmaken van een item.** Druk je Ctrl+Z voordat de server een nieuw item heeft gemaakt, dan
  valt die stap weg.
- **Ctrl+K schuift nog een beetje.** Komen de treffers van de server binnen, dan schuiven *Ga naar* en *Maken* een
  stukje omlaag. Wat al in beeld stond blijft staan, en de gekozen regel blijft gekozen.
- **Ctrl+K en Mijn dag.** Een to-do zonder datum uit Ctrl+K komt niet op Mijn dag. Alleen de invoer op Mijn werk
  doet dat (besluit 42).
- **Prioriteit zonder datum.** Een prioriteit zonder datum maakt van een notitie nog geen to-do. Alleen een datum
  doet dat.
- **Namen van bordsjablonen.** "Kalender en taken" en "To Do" staan nog als bordsjabloon in het slash-menu. Die
  namen hangen vast aan de API, de migratie van de oude To Do en tests.
- **Desktop.** Nog niet getest: of het Herstel-menu van de desktop-app Ctrl+Z eerst afvangt. Dat staat op de lijst
  voor batch 3.
