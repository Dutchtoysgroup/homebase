# Oplevering: batch 4 "Toetsenbord en Ctrl+K"

Stand: 22 december 2026, versie 1.71.0. Voor iedereen, zonder Labs-flag. Het onderdeel is F4 uit
`docs/ux-visie.md` (3.1, 3.2 en 3.3), met de besluiten 19, 31, 45 en 48.

De spelregel is "De muis verliest nooit iets": alles wat met een toets kan, kan ook met de muis, en wie alleen de muis
gebruikt, ziet Mijn werk, Inbox, Notities en het bord zoals ze waren. Alleen Ctrl+K zelf en enkele tooltips zijn anders.

## Wat er is veranderd

**Eén lijst met commando's (F4).** `src/lib/commandos.ts` is de enige plek waar toetsen en namen staan. Daaruit komen
Ctrl+K, de sneltoetsen, het overzicht onder `?`, de toets in de tooltip en het Ga-menu van de desktop-app.

**Ctrl+K (NAV-3, NAV-4, NAV-5, NAV-10, NAV-11, BO-10)**
- **Alle vaste schermen en acties staan erin**, ook met gewone woorden: "voorkeuren" vindt Instellingen, "vakantie" vindt
  Afwezig melden.
- **"Op dit scherm" staat bovenaan:** op een bord *Nieuw item op …*, met een open item *Snel vastleggen bij dit item*, en
  in een lijst de acties voor de regel waar je op staat. Zonder gekozen regel staan die er niet.
- **Na Esc sta je weer op dezelfde regel of cel.** Voorheen viel de focus weg.
- **Een bekend bord of team** staat er meteen, zonder op de server te wachten.
- **De sneltoets staat achter de actie:** ⌘ op een Mac, Ctrl elders, niets op een telefoon.

**Mijn werk, Inbox en Notities: dezelfde toetsen (3.2)**

| Toets | Mijn werk | Inbox | Notities |
|---|---|---|---|
| J/K of ↓/↑ | regel | regel | regel |
| Enter | item openen | melding openen | notitie bewerken (zoals het al was) |
| Spatie of E | afvinken | gelezen, door naar de volgende | afvinken |
| L of H | naar morgen | – | – |
| D | deadline | – | – |
| M | op of van Mijn dag | – | – |
| R | – | antwoorden | – |
| N | – | – | nieuwe notitie |
| T | naar de invoerregel | Snel vastleggen | naar de invoerregel |
| / | naar het filter | – | zoeken |

Overal: `G` en dan `M`, `I`, `N` of `B` om ergens heen te gaan, `?` voor het overzicht en Ctrl/Cmd+Z. Letters werken nooit
in een tekstveld.

**Het bord (BO-6, BO-11, besluit 31)**
- **Eén tabstop per groep;** daarna de pijltjes. Voorheen was elke knop in elke cel een tabstop.
- **Enter** opent status, persoon of datum, met de focus in het venster. ↑/↓ kiest, Enter zet, Esc sluit, en je staat weer
  op dezelfde cel.
- **Enter op de naam** opent het item, net als een klik; Shift+Enter doet dat vanaf elke cel. **F2** bewerkt.
- **Typen** op een naam-, tekst- of getalcel begint met bewerken. **Spatie** selecteert de rij.
- **N** maakt een nieuw item en zet je op de naam. Op een gekozen cel doet N niets; druk eerst op Esc.

**Desktop-app (besluit 48).** Het Ga-menu en *Help › Sneltoetsen…* (Ctrl/Cmd+/) komen uit dezelfde lijst. Een oude app houdt
zijn eigen menu; een nieuwe app met een oude web-app ook.

**Snel vastleggen (BO-10).** Annuleren brengt je terug naar waar je was, met het item weer open. De weg terug kan alleen
binnen Homebase zijn; een link die naar een andere website wil, gaat naar Mijn werk.

## Voor en na

| | Voor | Na |
|---|---|---|
| Ctrl+K op Mijn werk, met een regel gekozen | [voor](batch-4/voor-ctrlk-mijn-werk.png) | [na](batch-4/na-ctrlk-mijn-werk.png) |
| Ctrl+K, "instellingen" | [voor](batch-4/voor-ctrlk-instellingen.png): "Niets gevonden" | [na](batch-4/na-ctrlk-instellingen.png) |
| De gekozen regel, alleen met het toetsenbord | – | [na](batch-4/na-mijn-werk-regel.png) |
| Het overzicht onder `?` | – | [na](batch-4/na-overzicht.png) |
| Bord: status kiezen met de pijltjes | – | [na](batch-4/na-bord-status.png) |

## Hoeveel toetsen

| Taak | Toetsen |
|---|---|
| Mijn werk: naar de eerste taak | 1 (J), of Tab en Enter |
| Mijn werk: drie to-do's afvinken vanaf het laden | 4 |
| Inbox: vijf meldingen op gelezen | 6 |
| Bord: de volgende status zetten op een gekozen cel | 3 (Enter, ↓, Enter) |

## Wijzigingen aan datamodel, API en rechten

Geen. Elke kernactie in de lijst verwijst naar een bestaande tool in de API en MCP; een test bewaakt dat (besluit 19).

## Wat je moet weten, of nog niet kan

- **Enter op de naam in een bord** wijzigde voorheen de naam en opent nu het item. Naam wijzigen kan met F2 of door te typen.
- **Een kleine toevoeging, alleen met het toetsenbord:** de regel die je met de pijltjes kiest in de lijst van personen of
  keuzes, krijgt het grijs dat je ook ziet als je er met de muis op staat.
- **Mensen staan niet in Ctrl+K:** er is nog geen pagina per persoon.
- **Inbox naar nul (Labs)** heeft dezelfde toetsen, maar zijn acties staan nog niet onder "Op dit scherm" in Ctrl+K.
- **`/` in Mijn werk** gaat naar het filter; een zoekveld is er niet.
- **Een bord als blok op een pagina** heeft de toetsen in de tabel, maar niet N, omdat de toetsen daar bij de pagina horen.
- **Subitems en items van een ander bord** zitten nog niet in het raster; hun knoppen zijn gewone tabstops.
- **macOS en Windows zijn niet getest,** alleen Linux. Op een Mac nalopen: Cmd+/ en Cmd+Shift+H, T en F doen het precies één
  keer, en de namen in de menubalk kloppen.

## Controle

- `npm run typecheck`, `npm run desktop:typecheck` en `npm run build` slagen; `npm test`: 145 bestanden, 1145 tests, groen.
- **Met alleen de muis,** oud tegen nieuw, op 1440×900 en 390×844: 16 schermafbeeldingen van het bord zijn pixel voor pixel
  gelijk. Mijn werk, Inbox en Notities (16 stuks) verschillen alleen in "14 min geleden" en onzichtbare afronding van randen.
- **Met alleen het toetsenbord:** Ctrl+K met en zonder gekozen regel, `?`, status zetten en Ctrl+Z, persoon, snel typen in een
  naam, rij selecteren, item openen en sluiten, groep hernoemen via het menu. Mijn werk en Inbox ook op 390.
- **Electron op Linux:** het menu met en zonder lijst, één keer uitvoeren per toetsaanslag, en een oude app.
