# Oplevering: Inbox naar nul (vlaggenschip 1, Labs)

Stand: 19 december 2026, versie 1.68.0. Achter de Labs-flag `inbox-naar-nul`; wie de flag niet heeft, ziet de
huidige Inbox. Visie en scenario: `docs/ux-visie.md` 4.1.

## Wat er is

- **Homebase Labs** (F0): functies per gebruiker aan of uit, in Instellingen › Beheer (fase uit, testers of
  iedereen) en voor jezelf in Instellingen. Ook via de API en MCP (`admin_set_lab`, `get_settings`).
- **Gelezen volgt wat je doet** (besluit 1, voor iedereen, zonder flag): wie de updates van een item ziet, een
  gedeelde pagina opent of antwoordt, heeft de meldingen daarover gelezen. De API markeert nooit vanzelf.
- **Inbox naar nul** (met flag): één regel per item in plaats van per melding; Te doen, Later en Afgehandeld;
  afhandelen (E), later (L, met terugkomen op tijd of eerder bij nieuwe activiteit), antwoorden en meteen
  afhandelen (R, Ctrl+Enter), openen in het zijpaneel (Enter), ongedaan maken in de toast en met Ctrl+Z. Elke
  actie staat ook als knop of in het menu ⋯, met de sneltoets erbij. Na de laatste regel: "Alles afgehandeld",
  met wat er terugkomt en wat er vandaag in Mijn werk staat.

## Voor en na

| | Voor (flag uit) | Na (flag aan) |
|---|---|---|
| 1440 × 900 | [voor-1440.png](inbox/voor-1440.png) | [na-1440.png](inbox/na-1440.png) |
| 390 × 844 | [voor-390.png](inbox/voor-390.png) | [na-390.png](inbox/na-390.png) |

## M4-meting

Zelfde demodata (Sanne, 10 ongelezen meldingen = 8 items), opnieuw te draaien met
`bash scripts/ux-meting/inbox.sh <oud|toetsen|muis> [breedte] [hoogte]`. In de nieuwe Inbox doet het scenario meer
dan alleen gelezen zetten: één antwoord, één keer later, één keer openen in het zijpaneel, de rest afhandelen.

| Meting | Toetsen | Klikken | Getypt | Tijd | Focus op `body` | CLS zonder eigen invoer |
|---|---|---|---|---|---|---|
| Oud, toetsenbord, 1440 | 112 | 0 | 18 | 11,2 s | 1× | 0 |
| **Nieuw, toetsenbord, 1440** | **12** | 0 | 18 | 5,8 s | 0× | 0 |
| Nieuw, alleen muis, 1440 | 0 | 10 | 18 | 3,4 s | 0× | 0 |
| Oud, toetsenbord, 390 | 54 | 0 | 18 | 7,2 s | 1× | 0 |
| **Nieuw, toetsenbord, 390** | **12** | 0 | 18 | 5,7 s | 0× | 0 |
| Nieuw, aantikken, 390 | 0 | 12 | 18 | 3,7 s | 0× | 0 |

Tijden zijn van een script, niet van een mens; ze laten de verhouding zien. In de audit (1.65) kostte de oude Inbox
87 toetsaanslagen voor 7 meldingen.

## Muiscontrole (spelregel "de muis verliest nooit iets")

Doorgelopen met alleen de muis (1440) en alleen aantikken (390): afhandelen, later, antwoorden, openen, uitklappen,
bewaren en "Ik pak het op" zijn te vinden en uit te voeren. Knoppen die op de computer pas bij aanwijzen verschijnen,
staan ook in het menu ⋯, met de sneltoets ernaast. Ongedaan maken staat als knop in de toast.

## Wat werkte en wat niet

- Werkt: van 112 naar 12 toetsen, focus valt nooit meer weg, en na nul staat de focus op "Alles afgehandeld".
- Eerlijk: het inklappen van een afgehandelde regel schuift de regels eronder omhoog. Dat is bedoelde beweging
  direct na je eigen actie (CLS zonder recente invoer is 0), maar opgeteld is het 0,17 op 1440 en 0,62 op 390. Als
  het in gebruik onrustig voelt, kan de regel eerst vervagen en pas daarna inklappen.
- De tabs passen op 390 niet naast elkaar en schuiven horizontaal (zoals in de oude Inbox).
- De nieuwe Inbox is breder dan de oude (de kolom begint verder links), om plaats en tijd op één regel te houden.
- Te doen telt items, de bel telt meldingen; bij 8 items kan de bel dus 10 zeggen.
- "Later" werkt alleen op open meldingen; een afgehandelde melding zet je eerst terug naar Te doen.
