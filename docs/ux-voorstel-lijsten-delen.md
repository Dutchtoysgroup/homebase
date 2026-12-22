# Voorstel: een hele notitielijst delen

Status: **goedgekeurd en gebouwd** in 1.73.0, achter Labs. Zie `docs/ux-oplevering/lijsten-delen.md`.
Hieronder staat het voorstel zoals het was.

## Wat er nu niet kan

Je deelt nu een notitie per stuk. Houd je met een collega een lijst bij, zoals "Overleg marketing", dan moet je elke
nieuwe notitie opnieuw delen. Vergeet je dat, dan ziet je collega hem niet en merkt niemand het.

## Wat het moet worden

1. Je opent het menu van een lijst en kiest **Lijst delen**. Je kiest een collega of een team, en *bekijken*,
   *reageren* of *bewerken*.
2. Alles in die lijst is meteen gedeeld. Een notitie die je er later in zet, ook.
3. Bij je collega staat de lijst onder **Gedeeld met mij**, bij jouw naam, als één regel met het aantal notities.
4. Haal je een notitie uit de lijst, dan is hij niet meer gedeeld, tenzij je hem ook los deelde.

Een gedeelde lijst krijgt overal hetzelfde kleine teken met de namen erbij. Zo zie je vóór het schrijven wie er meeleest.

## Drie manieren om het te bouwen

| | Hoe het werkt | Goed | Minder goed |
|---|---|---|---|
| **A. Regel per lijst** (advies) | Homebase bewaart "deze lijst is gedeeld met Lotte". Wie wat mag, volgt uit de lijst waar de notitie nu in staat. | Klopt altijd, ook na verplaatsen. Eén plek om te stoppen. | Nieuwe tabel, en de rechtencontrole krijgt een bron erbij. |
| **B. Elke notitie apart delen** | Homebase zet bij elke notitie in de lijst dezelfde deling. | Geen nieuwe tabel. | Loopt uit de pas bij verplaatsen, importeren en de API. Je kunt niet meer zien of iemand een notitie los deelde of via de lijst. |
| **C. Een gedeelde lijst wordt een eigen bord** | De lijst verhuist naar een gedeelde ruimte. | Gebruikt de rechten van borden. | Een notitie verlaat je eigen Notities, links en geschiedenis moeten mee, en terug is lastig. |

**Advies: A.** Bij B gaat het vroeg of laat mis zonder dat iemand het ziet, en bij rechten is dat het ergste wat kan
gebeuren. C is te zwaar voor "ik wil samen aantekeningen bijhouden".

## Wat A technisch vraagt

- **Datamodel:** één tabel `list_grants` met het bord (je Notities), het veld en de keuze (de lijst), een persoon of een
  team, het niveau, wie het deelde en wanneer. Een index op de lijstwaarde van een rij.
- **Rechten:** de view `effective_page_grants` voegt nu al delen per persoon en per team samen. Daar komt "via de lijst"
  bij. Openen, zoeken, meldingen en de API lezen die view, dus die doen het dan in één keer goed. Het hoogste niveau
  telt, net als nu.
- **Alleen de naam van de lijst** gaat mee naar je collega. Je andere lijsten, labels en mappen blijven onzichtbaar.
- **Zijbalk:** een lijst met honderd notities is daar één regel, geen honderd.
- **API en MCP:** `share_note_list`, `unshare_note_list` en `get_note_list_sharing`, met dezelfde controle als op het
  scherm. `list_notes` zegt erbij via welke lijst iets gedeeld is.

## Waar het mis kan gaan

| Risico | Wat we doen |
|---|---|
| Je zet iets persoonlijks in een lijst die gedeeld is | Een teken bij de lijst, en bij het verplaatsen een melding: "Lotte ziet deze notitie nu ook", met Ongedaan maken |
| Iemand verliest toegang terwijl die zit te typen | Wat al is opgeslagen, blijft bij jou staan. De ander krijgt te zien dat de notitie niet meer gedeeld is |
| Je verwijdert de lijst | Delen stopt. Ongedaan maken zet ook het delen terug |
| Een grote lijst maakt laden traag | Vooraf meten met 2.000 notities. Wordt Mijn werk of zoeken merkbaar trager, dan gaat het niet live |
| Je collega gaat uit dienst | Een team-deling vervalt als iemand het team verlaat, zoals nu al bij pagina's |

## Besluiten voor jou

1. **Mag een collega zelf een notitie toevoegen aan jouw lijst?** Advies: ja, bij *bewerken*. De notitie staat dan in
   jouw Notities, met de naam van de maker erbij. Dit is het zwaarste deel, dus als tweede stap.
2. **Mag een collega een notitie uit jouw lijst verwijderen?** Advies: nee, alleen wat die zelf toevoegde.
3. **Ook takenlijsten delen?** Advies: nee. Werk dat je samen doet, hoort op een bord. Dan staat er ook een eigenaar en
   een status bij.
4. **Met een heel team delen?** Advies: ja, dat kan bij losse notities ook al.
5. **Eerst achter een schakelaar in Labs?** Advies: ja, eerst met één team.

## Volgorde

1. Tabel, rechten en tests, zonder dat iemand iets ziet. De tests controleren vooral wat je **niet** mag zien.
2. Lijst delen met bekijken, reageren en bewerken, achter een schakelaar in Labs.
3. Collega's kunnen zelf toevoegen (besluit 1).

Stap 1 en 2 zijn samen ongeveer zo groot als een batch uit de visie. Stap 3 is ongeveer de helft daarvan.
