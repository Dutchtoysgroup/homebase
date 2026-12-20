# Oplevering: batch 2 "Rust en raster"

Stand: 20 december 2026, versie 1.69.0. Voor iedereen, zonder Labs-flag. De onderdelen komen uit `docs/ux-visie.md`
3.3: de bouwstenen F1, F2 en F7, Mijn werk boven de vouw (MW-5, besluit 38), en de groepsvoet en het geplaatste
item op het bord (besluiten 26 en 27).

## Wat er is veranderd

**Eén rijsysteem (F1)**
- **Eén datumnotatie** (`src/lib/datum.ts`, `formatDay`): "Vandaag", "Morgen", "Gisteren", anders "vr 25 dec". In
  een ander jaar komt het jaar erbij en een tijd komt erachter als die er is. Alles staat in de tijdzone
  Europe/Amsterdam; notities toonden eerder 22:33 in plaats van 23:33.
- **Eén rij** (`src/components/Rij.tsx`, `.rij` in `globals.css`): een raster met vaste vakken voor vinkje, titel
  met context, status, datum en acties. Knoppen die alleen bij hover verschijnen houden hun plek. De tijdelijke rij
  en het skelet gebruiken hetzelfde raster. Op touch zijn tikdoelen 44 px.
- **Toegepast op vier lijsten:** Mijn werk, Notities & taken, Zoeken en Archief.
  - In elke lijst staan de datums op één x-positie. In Mijn werk stonden de statuslabels voorheen op 13 posities.
  - Bij hover, een snelle sprong en laden verspringen de rijen niet meer (layout shift 0).

**Staten per scherm (F2)**
- Mijn werk, Notities & taken, Zoeken, Archief en de Inbox kregen:
  - een lege staat met uitleg en een volgende stap;
  - een laadscherm in de echte maat;
  - een foutstaat met *Opnieuw*.
- Zoeken zonder treffers biedt "Zoeken in het archief".
- Weergavekeuzes van Mijn werk en Notities & taken staan in een cookie, zodat de server de pagina meteen goed tekent
  (besluit 12). Het gaat om open of dicht per vak, de gekozen lijst, weergave en sortering.

**Mijn werk boven de vouw (MW-5, besluit 38)**
- **Compacte kop:**
  - de begroeting staat met de datum op één regel en de strook staat eronder;
  - het landschap is een lage band, met dezelfde illustratie;
  - er is één tabrij in plaats van twee;
  - "Terug na afwezigheid" staat alleen open na echte afwezigheid.
- **Mijn dag begint nu hoger:** op desktop op 269 px (was 410) en op de telefoon op 408 px (was 494).

**Eén bron per begrip (F7)**
- **"Te laat"** volgt overal één regel (`src/lib/te-laat.ts`): open, en de deadline ligt vóór vandaag in Nederland.
  Die regel geldt in Mijn werk, de kop en voet van een bordgroep, het bordenoverzicht, het teamoverzicht, de
  werkblokken, de mail met de samenvatting en Notities.
- **Eén ongelezen-teller** voor de bel, de nieuwe teller bij Inbox in de zijbalk (besluit 35), Mijn werk en het
  icoon van de desktop-app. Lees je iets, dan werken ze tegelijk bij.
- **"Gedeeld met mij"** heeft één bron. De zijbalk, de lijst Gedeeld in Notities en Zoeken tonen dezelfde notities.

**Bord (besluiten 26 en 27)** — zie [bord-voor-na.png](batch-2/bord-voor-na.png)
- **Groepsvoet:** telt en noteert zoals de kop, bijvoorbeeld "16 dec → 22 dec · 4 te laat". Hij telt dus niet meer
  "4 verlopen" met "15-12" naast "3 te laat" in de kop. Afgeronde items tellen niet mee.
- **Geplaatst item van een ander bord:**
  - het is een gewone rij met dezelfde kolommen, avatars, statuskleur en te-laat-kleur, en een klein label "van
    <bord>";
  - het telt mee in de kop en de voet;
  - weghalen heeft *Ongedaan maken*, ook met Ctrl+Z.

## Voor en na

Zelfde demodata (Sanne), met een geplaatst item van Google Ads NL/BE op Campagneplanning. Tussen voor en na is de
demodata een dag verder gelopen, dus datums en aantallen te laat verschillen een dag. De kleur van een avatar hangt
aan het id van de gebruiker, en dat id verandert bij het verversen van de demodata.

| Scherm | Voor | Na |
|---|---|---|
| Mijn werk | [1440](batch-2/voor-mijn-werk-1440.png) · [390](batch-2/voor-mijn-werk-390.png) | [1440](batch-2/na-mijn-werk-1440.png) · [390](batch-2/na-mijn-werk-390.png) |
| Notities & taken | [1440](batch-2/voor-notities-1440.png) · [390](batch-2/voor-notities-390.png) | [1440](batch-2/na-notities-1440.png) · [390](batch-2/na-notities-390.png) |
| Zoeken "campagne" | [1440](batch-2/voor-zoeken-1440.png) · [390](batch-2/voor-zoeken-390.png) | [1440](batch-2/na-zoeken-1440.png) · [390](batch-2/na-zoeken-390.png) |
| Archief | [1440](batch-2/voor-archief-1440.png) · [390](batch-2/voor-archief-390.png) | [1440](batch-2/na-archief-1440.png) · [390](batch-2/na-archief-390.png) |
| Bord Campagneplanning | [1440](batch-2/voor-bord-campagneplanning-1440.png) · [390](batch-2/voor-bord-campagneplanning-390.png) | [1440](batch-2/na-bord-campagneplanning-1440.png) · [390](batch-2/na-bord-campagneplanning-390.png) |
| Bord Google Ads NL/BE | [1440](batch-2/voor-bord-google-ads-1440.png) · [390](batch-2/voor-bord-google-ads-390.png) | [1440](batch-2/na-bord-google-ads-1440.png) · [390](batch-2/na-bord-google-ads-390.png) |

## Wat de API anders teruggeeft

Er is geen nieuwe tool en er zijn geen nieuwe velden.

- **`get_board_work`:** bij een looptijd als deadline telt nu de einddatum, net als op het bord. "Vandaag" is nu
  Nederland in plaats van de tijdzone van de server.
- **`search_pages`:** een gedeelde notitie van een collega heeft `type` note of todo (was item) en `spaceName` "Van
  <naam>" (was "Privé").

## Nog open, eerlijk gezegd

- **Vandaag staat nog niet boven de vouw.** De kop is veel kleiner, maar Te laat staat ervoor en houdt zijn plek. Op
  desktop begint Vandaag op ongeveer 916 px, het doel was 500. Dat oplossen hoort bij de triage van Te laat (MW-11)
  of de Dagstart (vlaggenschip 2).
- **Titelruimte in Mijn werk.** Status, datum en de vaste ruimte voor de knoppen nemen op desktop ongeveer 330 px.
  Lange titels worden eerder afgekapt.
- **Looptijden.** Mijn werk gebruikt bij een looptijd nog de startdatum, de rest van de app de einddatum.
- **Inbox naar nul (Labs).** De teller Te doen werkt niet direct bij als je in de bel iets leest. Bel, zijbalk en
  Mijn werk doen dat wel.
- **Nog niet in een cookie:**
  - open of dicht in de zijbalk (NAV-9);
  - het laden van pagina's (PB-1);
  - versleepte kolombreedtes in Notities.
