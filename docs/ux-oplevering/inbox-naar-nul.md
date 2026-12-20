# Oplevering: Inbox naar nul (vlaggenschip 1, Labs)

Stand: 19 december 2026, versie 1.68.1. Achter de Labs-flag `inbox-naar-nul`; wie de flag niet heeft, ziet de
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
`bash scripts/ux-meting/inbox.sh <oud|toetsen|muis> [breedte] [hoogte]` (ververst de demodata en haalt de
demoherinneringen weg, zodat elke meting met dezelfde meldingen begint). In de nieuwe Inbox doet het scenario meer
dan alleen gelezen zetten: één antwoord, één keer later, één keer openen in het zijpaneel, de rest afhandelen.

| Meting | Toetsen | Klikken | Getypt | Tijd | Focus op `body` | CLS (officieel) | Ruwe verschuiving |
|---|---|---|---|---|---|---|---|
| Oud, toetsenbord, 1440 | 112 | 0 | 18 | 11,1 s | 1× | 0 | 0,037 |
| **Nieuw, toetsenbord, 1440** | **12** | 0 | 18 | 5,8 s | 0× | 0 | 0,061 |
| Nieuw, alleen muis, 1440 | 0 | 10 | 18 | 4,0 s | 0× | 0 | 0,001 |
| Oud, toetsenbord, 390 | 54 | 0 | 18 | 7,2 s | 1× | 0 | 0,119 |
| **Nieuw, toetsenbord, 390** | **12** | 0 | 18 | 5,6 s | 0× | 0 | 0,345 |
| Nieuw, aantikken, 390 | 0 | 12 | 18 | 3,9 s | 0× | 0 | 0,018 |

Tijden zijn van een script, niet van een mens; ze laten de verhouding zien. In de audit (1.65) kostte de oude Inbox
87 toetsaanslagen voor 7 meldingen. "CLS (officieel)" laat verschuivingen vlak na je eigen invoer weg, zoals Google
dat doet; "ruwe verschuiving" telt alles wat Chrome meldt. Wat daar nog staat, zie hieronder.

## Muiscontrole (spelregel "de muis verliest nooit iets")

Doorgelopen met alleen de muis (1440) en alleen aantikken (390): afhandelen, later, antwoorden, openen, uitklappen,
bewaren en "Ik pak het op" zijn te vinden en uit te voeren. Knoppen die op de computer pas bij aanwijzen verschijnen,
staan ook in het menu ⋯, met de sneltoets ernaast. Ongedaan maken staat als knop in de toast.

## Wat werkte en wat niet

- Werkt: van 112 naar 12 toetsen, de focus valt nooit meer weg, en na nul staat de focus op "Alles afgehandeld".
- Opgelost in 1.68.1:
  - **Beweging.** Een afgehandelde regel vervaagt op zijn plek; daarna glijden de regels eronder omhoog met een
    transform, in plaats van dat de regel inklapt en alles meeschuift. Hetzelfde bij ongedaan maken en bij het
    openen en sluiten van een antwoordveld; de nul-staat glijdt mee. Met "minder beweging" aan gebeurt het zonder
    animatie. De ruwe verschuiving met de muis ging van 0,17 naar 0,001 (1440) en van 0,52 naar 0,018 (390).
  - **Tabs op 390.** Twee rijen die allebei passen: de weergaven (Te doen, Later, Afgehandeld) en de filters.
  - **Breedte.** De Inbox staat op hetzelfde raster als Borden (1032 px): beide zijn lijsten met kolommen. Is de
    kolom smaller dan 860 px (bijvoorbeeld met de zijbalk breed), dan staat het bord in de samenvatting.
  - **Bel en Te doen.** Met de flag telt de bel (en het icoon van de desktop-app) items, net als Te doen.
  - **Later vanuit Afgehandeld.** Kan nu ook: de nieuwste melding van het item gaat op later, zoals "Terug naar Te
    doen" ook de nieuwste terugzet. Ook via de API (`update_notification`, `mark_notifications_read`).
- Nog eerlijk te melden: open je een antwoordveld binnen een derde seconde nadat je een andere regel afhandelde
  (het toetsenbordscenario doet dat), dan telt Chrome het omlaag glijden één keer als verschuiving (0,06 op 1440,
  0,35 op 390). Op het scherm glijdt het soepel, en in de officiële CLS telt het niet mee (direct na je eigen
  toets). De rest van de ruwe verschuiving op 390 komt van de meldingen onderin die op elkaar stapelen (Ongedaan
  maken), een onderdeel van de hele app.
