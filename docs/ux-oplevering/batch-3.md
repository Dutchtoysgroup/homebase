# Oplevering: batch 3 "Alles terug te draaien"

Stand: 20 december 2026, versie 1.70.0. Voor iedereen, zonder Labs-flag. De onderdelen komen uit `docs/ux-visie.md`
3.3:
- F3, één ongedaan-maken-laag voor de hele app;
- F6, snelheid zonder spinners;
- besluit 13, een batch-id in het activiteitenlog;
- besluit 47, `confirm()` weg waar ongedaan maken het vervangt;
- besluit 48, Bewerk › Herstel in de desktop-app.

## Wat er is veranderd

**Eén stapel voor de hele app (F3)**
- **Ctrl/Cmd+Z buiten een tekstveld** draait je laatste stap terug, op welk scherm je die ook deed. In een tekstveld
  blijft het gewone tekst-ongedaan-maken van de browser werken.
- **De knop *Ongedaan maken* in een melding** draait precies die ene stap terug, ook als je daarna iets anders deed.
  Verdwijnt de melding, dan blijft de stap op de stapel staan.
- **Wat er in de stapel zit:**
  - maximaal 50 stappen per tabblad;
  - een bulkactie is één stap;
  - herhaald typen in dezelfde cel wordt samengevoegd tot één stap.
- **De conflictregel:** een stap zet alleen terug wat nog zo staat als jij het achterliet. Heeft iemand het intussen
  gewijzigd, dan blijft dat staan en zegt de melding wat er wel en niet terugging.
- **Stappen die het open scherm nodig hebben**, zoals een cel op een bord of een verplaatsing, werken alleen met dat
  bord open; anders meldt de app dat de stap verlopen is.
- **Stappen die alleen de server raken**, zoals archiveren of een nieuw item, werken ook als het scherm dicht is.
- **Mislukt het terugdraaien,** dan komt de stap terug op de stapel en biedt de melding *Opnieuw*.

**Wat nu terug kan, per scherm**
- **Bord en tabel:** alles wat in batch 1 al terug kon, nu op de gedeelde stapel. Nieuw zijn bulk verwijderen en
  bulk archiveren (elk één stap) en de fotobundeling opheffen.
- **Mijn werk (MW-9):**
  - afvinken en archiveren;
  - op of van Mijn dag zetten;
  - schuiven en overnemen;
  - deadline verzetten;
  - naam aanpassen;
  - koppelen aan een item;
  - een nieuwe to-do.
- **Inbox (IB-11):** gelezen, ongelezen, bewaren en *Alles gelezen*. Ongedaan maken van *Alles gelezen* zet precies die
  meldingen terug op ongelezen. *Inbox naar nul* (Labs) gebruikt nu dezelfde stapel; de eigen kleine stapel is weg.
- **Notities:** verwijderen, afvinken (ook vanuit de felicitatiemelding), labels en lijsten.
- **Pagina's (PB-9):**
  - naar de prullenbak, vanuit de paginavoet, het bordmenu en de zijbalk; de melding heeft ook *Prullenbak*;
  - terugzetten uit de prullenbak;
  - verplaatsen;
  - een pagina of bord dupliceren (ongedaan maken zet de kopie in de prullenbak);
  - een bord of actiepunt maken in de pagina-editor.
- **Versie terugzetten** uit de geschiedenis, met de conflictregel. Is de pagina intussen gewijzigd, dan staat er "Niet
  teruggezet: dit is intussen weer gewijzigd."
- **Archief:** terugzetten (ook meerdere tegelijk, als één stap, met *Openen*) en naar de prullenbak.
- **Uren:** tijd weghalen.
- **Fotobundeling** opheffen.
- **Notities (NT-11):** naar een andere lijst, vastzetten, labels, prioriteit, deadline en een subtaak losmaken.
- **Een melding in een open venster,** zoals bij de fotobundeling, is nu ook met de muis aan te klikken.

**Snel zonder spinners (F6)**
- **Wat je maakt of weghaalt, staat er meteen,** met een tijdelijk id; de server volgt. Geldt voor:
  - een nieuw item op het bord;
  - archiveren, los of in bulk;
  - een item van een ander bord tonen of weghalen;
  - to-do, notitie en item via Ctrl+K;
  - een nieuwe pagina;
  - gelezen in de Inbox.
- **Mislukt het,** dan staat alles weer op zijn plek, met de melding "Niet opgeslagen · Opnieuw". *Opnieuw* probeert
  precies hetzelfde nog een keer.
  - Mijn werk liet een mislukt gearchiveerd item voorheen ten onrechte weg.
  - De Inbox zette een melding ten onrechte op gelezen.
- **Wat je doet terwijl de server nog bezig is,** zoals de naam wijzigen, het paneel openen of een subitem toevoegen,
  gaat mee naar het echte id zodra dat er is.
- **Zonder verbinding** blijft een nieuw item staan en gaat het mee met de wachtrij.
- **De titel van een notitie** wordt al tijdens het typen bewaard (NT-10). Voorheen was hij weg als je binnen een
  seconde herlaadde.
- **De focus in de Inbox** gaat na "gelezen" naar dezelfde knop bij de volgende melding; voorheen viel hij weg.

**Een bulkactie is ook na herladen in één keer terug te draaien (besluit 13)**
- Een bulkactie krijgt één batch-id in het activiteitenlog. Het gaat om:
  - bulk aanpassen, verplaatsen, verwijderen en archiveren;
  - plakken en slepen;
  - verschuiven op de tijdlijn;
  - Excel toepassen;
  - werk overdragen;
  - `update_rows` en `add_rows` via de API.
- **Het paneel Activiteit van een bord** toont zo'n actie als één groep ("Sanne wijzigde 4 items in één keer"), met
  één knop **Alles terugdraaien**.
- **Terugdraaien volgt de bordrechten en de conflictregel.** Wat iemand intussen wijzigde, blijft staan, en je ziet wie
  dat deed en wanneer. Het terugdraaien is zelf weer één batch.

**Desktop-app: Bewerk › Herstel (besluit 48)**
- **Herstel en Opnieuw** in het menu Bewerk gaan naar de web-app, die de laatste stap terugdraait als de focus buiten
  een tekstveld staat. In een tekstveld doet het menu het gewone tekst-ongedaan-maken.
- **Windows en Linux:** de menusneltoets staat uit, zodat Ctrl+Z niet twee keer telt; de pagina vangt hem zelf.
- **Oude apps** zonder de nieuwe brug houden hun gedrag.

## `confirm()` weg (besluit 47)

Een vraag vooraf kun je niet als screenshot vastleggen. Daarom staat hieronder per plek wat er gebeurde en wat er nu
gebeurt.

Er waren 11 plekken met `confirm()`; er zijn er nog 7.

| Plek | Voor | Na |
|---|---|---|
| Bord, meerdere items verwijderen | vraag vooraf | geen vraag; één stap met *Ongedaan maken* |
| Fotobundeling opheffen | vraag vooraf | geen vraag; ongedaan maken maakt de bundel opnieuw |
| Versie terugzetten | vraag vooraf | geen vraag; ongedaan maken met de conflictregel |
| Archief, naar de prullenbak | vraag vooraf | geen vraag; ongedaan maken zet het terug in het archief |
| Uren, tijd weghalen | vraag vooraf | geen vraag; ongedaan maken boekt dezelfde tijd opnieuw. Een **lopende** timer houdt de vraag |

Deze blijven staan, omdat terugdraaien er een wijziging aan het datamodel of de API voor nodig heeft:

| Plek | Waarom nog een vraag |
|---|---|
| Update verwijderen (Comments) | wordt echt verwijderd, met de reacties; nodig is "verwijderd op" in het datamodel |
| Automatisering verwijderen | het logboek gaat mee; nodig is zacht verwijderen in het datamodel |
| Sjabloon verwijderen | nodig is een functie om een sjabloon terug te zetten, met API-tool |
| Privékolom wissen | opnieuw maken verliest de plek en waarden op verborgen items |
| Startchecklist geven (beheer) | raakt iedereen tegelijk; nodig is een nieuwe beheerfunctie |
| Snel vastleggen, tekst weggooien | beschermt tekst die nog niet is opgeslagen; blijft volgens besluit 47 |

## Na

| | |
|---|---|
| Activiteit van een bord na herladen: een bulkactie als één groep, met *Alles terugdraaien* (rechtsboven de groep) | [activiteit-bulkactie.png](batch-3/activiteit-bulkactie.png) |
| Bord: twee items in bulk gearchiveerd en met Ctrl+Z terug ("2 items teruggezet") | [bord-bulk-ctrl-z.png](batch-3/bord-bulk-ctrl-z.png) |
| Zijbalk op 390: pagina naar de prullenbak, met *Prullenbak* en *Ongedaan maken* | [zijbalk-prullenbak-390.png](batch-3/zijbalk-prullenbak-390.png) |
| Inbox op 390: gelezen, daarna Ctrl+Z ("Weer ongelezen", teller weer 10) | [inbox-ctrl-z-390.png](batch-3/inbox-ctrl-z-390.png) |

Elke schermafbeelding heeft een "voor" zonder iets om te laten zien: er was geen knop, geen groep en geen Ctrl+Z.

## Hoe snel (F6)

Klik tot zichtbaar resultaat, gemeten met Playwright en alleen de muis, met 300 ms extra serverlatentie zoals op
Azure. "Voor" is 1.69.0, "na" deze batch, beide in dev-modus.

| Actie | 1440×900 voor → na | 390×844 voor → na |
|---|---|---|
| Bord "+ item toevoegen" (Enter) | 538 → 80 ms | 478 → 68–91 ms |
| Bord "Nieuw item" | 507 → 72 ms | 483 → 62–65 ms |
| Item archiveren (⋯ › Archiveren) | 902 → 95 ms | 890 → 64 ms |
| Meerdere items archiveren (zonder extra latentie) | 589 → 65 ms | niet gemeten |
| Item van ander bord tonen | 1270 → 64 ms | 1229 → 47 ms |
| Plaatsing weghalen | 1187 → 60 ms | 1173 → 40 ms |
| Ctrl+K to-do | 491 → 50 ms | 478 → 10 ms |
| Ctrl+K item op bord | 460 → 67 ms | 440 → 11 ms |
| Ctrl+K notitie (palet dicht) | 457 → 113 ms | 475 → 10 ms |
| Nieuwe pagina (regel in de zijbalk) | 705 → 29 ms | 866 → 35 ms |
| Inbox "Alleen ongelezen" → gelezen | 1068 → 18 ms | 1079 → 18 ms |

- **Ctrl+K item:** het paneel opent meteen met een laadskelet en vult zich zodra het echte id er is.
- **Ctrl+K notitie en nieuwe pagina:** de regel staat er meteen; de notitie of pagina zelf opent na de serverronde,
  ongeveer 0,5 tot 0,8 seconde.

## Wijzigingen aan datamodel en API (besluit 13, goedgekeurd)

**Migratie `drizzle/0066_activiteit_batch.sql`**
- Een kolom `batch_id uuid` op `item_activity`. Hij mag leeg zijn, dus bestaande regels houden hun waarde.
- Een gedeeltelijke index op `batch_id`.
- De migratie draait bij het starten van de app.

**API en MCP**
- **`revert_activity`** neemt `{ id }` zoals voorheen, of nieuw `{ batchId }`.
  - Met `batchId` krijg je `{ batchId, revertBatchId, restored, skipped, reverted[], notReverted[] }`.
  - Bij `notReverted` staat de reden: `gewijzigd` (met wie en wanneer), `geenRecht`, `weg`, `kanNiet` of `alTerug`.
- **`get_activity`** geeft per regel `batchId` en `canRevertBatch`.
- **`update_rows` en `add_rows`** geven het `batchId` van hun wijziging terug.
- **Server-acties** voor rijen kregen een optioneel laatste argument `batchId`; oude aanroepen werken zoals voorheen.
- **Nieuwe server-acties** in de app, zonder nieuwe rechten: `restorePageAction` (de API had `restore_page` al) en
  `createPageAction` (de API had `create_page` al). `trashPageAction` en `movePageAction` geven nu ook terug waar de
  pagina stond. De oude formulier-acties `newPage`, `trash`, `restore` en `move` zijn weg.

## Wat nog niet kan, of twijfelachtig is

- **"Vandaag klaar" in Mijn werk** kan nog niets weer openzetten (FU-2). Dat vraagt een actie die een afgevinkt item
  heropent zonder te weten welke status het had; zie de besluiten.
- **Verplaatsen ongedaan maken** zet de pagina achteraan bij de oude plek; de oude volgorde komt niet terug.
- **Uren ongedaan maken** boekt dezelfde duur opnieuw, met begintijd 09:00 en een nieuw id.
- **Herladen wist de stapel.** Na herladen kan een bulkactie nog wel terug via Activiteit (besluit 13); losse stappen
  niet.
- **Een deadline verzetten vanaf "geen datum"** kan niet terug. Daarvoor is een actie nodig die een datum leeg maakt,
  en dat is een API-wijziging; zie de besluiten.
- **Automatiseringen vallen buiten een batch,** net als bij *Ongedaan maken*. Zet een bulkactie een item op "klaar" en
  verplaatst een automatisering het daardoor, dan blijft het na terugdraaien in de nieuwe groep.
- **Een item dat een batch maakte,** gaat bij terugdraaien naar de prullenbak, ook als iemand het daarna nog aanpaste.
  Uit de prullenbak is het terug te halen.
- **Nog met een spinner:** "Uit sjabloon" en "Bord" op een lege pagina, en Snel vastleggen. "To-do erbij" in Mijn werk
  heeft nog een eigen tijdelijk id.
- **macOS is niet getest.** Linux is getest: de rooktest en Playwright in Electron (Herstel, Ctrl+Z precies één stap,
  Herstel in een tekstveld). Op een Mac moet iemand nalopen dat Cmd+Z en Bewerk › Herstel precies één stap terugdraaien.

## Controle

- `npm run typecheck`, `npm run desktop:typecheck` en `npm run build` slagen.
- `npm test`: 136 bestanden, 1031 tests, allemaal groen. Nieuw zijn de tests van de ongedaan-maken-laag, het
  batch-id, optimistisch opslaan en de nieuwe stappen per plek.
- In de browser nagelopen op 1440 en 390, met de muis en met Ctrl+Z:
  - Inbox, gelezen en terug;
  - bulk archiveren en terug;
  - *Alles terugdraaien* na herladen;
  - pagina naar de prullenbak via de zijbalk en terug;
  - een nieuwe pagina.

  De overige plekken zijn door de bouwers zelf in de browser getest. Bord dupliceren en verplaatsen via het
  paginamenu zijn alleen door tests gedekt.
- Desktop: de rooktest en Playwright in Electron slagen op Linux. macOS is niet getest.
