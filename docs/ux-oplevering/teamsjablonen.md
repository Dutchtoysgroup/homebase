# Oplevering: eigen pagina's als teamsjabloon

Stand: 29 december 2026, versie 1.79.0. Achter dezelfde Labs-schakelaar **Sjablonen per team**.

## Wat je krijgt

- Rechtsboven op een pagina: ⋯, *Bewaren als sjabloon*. Je team krijgt een kopie; je eigen pagina verandert niet.
- Het venster vult al in wat het weet. Van "Weekstart 22 december" wordt de naam "Weekstart", en nieuwe pagina's krijgen de
  datum van die dag. Het team van de pagina staat klaar.
- Op een lege pagina staan de sjablonen van dat team vooraan, met altijd nog minstens één van Homebase erbij. In de galerij
  is er een filter *Eigen*, en zoeken gaat ook door de eigen sjablonen heen.
- Een sjabloon pas je aan als elke andere pagina. Bovenaan staat dat het een sjabloon is. Pagina's die er al uit gemaakt
  zijn, veranderen niet mee.
- Bewaren, gebruiken en weghalen zijn terug te draaien met *Ongedaan maken*.
- API en MCP: `save_page_template`, `update_page_template` (ook weghalen en terugzetten), `create_page` met `teamTemplateId`,
  en de eigen sjablonen vooraan in `list_page_templates`.

![Bewaren](teamsjablonen/bewaren.png)
![Galerij](teamsjablonen/galerij.png)
![Het sjabloon zelf](teamsjablonen/sjabloon.png)

## Wie mag wat

| | Lezen in het team | Bewerken in het team | Volledige toegang |
|---|---|---|---|
| Vinden en gebruiken | ja | ja | ja |
| Maken en aanpassen | nee | ja | ja |
| Weghalen | nee | alleen wat je zelf maakte | ja |

Dit zijn de gewone rechten van het team, op één punt na: de maker mag een eigen sjabloon weghalen zonder volledige toegang.

## Wat er meegaat

- Tekst, tabellen, afbeeldingen en verwijzingen naar pagina's. Elke nieuwe pagina krijgt een eigen kopie van de afbeeldingen,
  zodat iedereen die de pagina ziet ook de afbeelding ziet.
- Vinkjes gaan uit. Genoemde collega's, teams en to-do's worden gewone tekst: anders krijgt een collega een melding bij elke
  pagina die iemand uit het sjabloon maakt.
- Een bord alleen als het al in dat team staat. De andere borden blijven achter, en het venster zegt vooraf hoeveel. Voor een
  pagina met een eigen bord eronder is *Dupliceren* de weg.

## Hoe het werkt

Een teamsjabloon is een gewone pagina in het team met een kenmerk in `pages.content`, net als een dashboard. Geen nieuwe tabel
en geen migratie. Bewerken, versies, prullenbak en rechten werken daardoor vanzelf. De zijbalk, zoeken, verwijzingen en
*Verplaatsen naar* slaan hem over (`geenTeamSjabloon` in `src/lib/access.ts`). Omdat hij nergens in een lijst staat, kan er geen
subpagina of bord onder, en kan hij alleen naar de bovenste laag van een ander team.

## Nog niet

- Een sjabloon alleen voor jezelf, of voor alle teams tegelijk.
- Een bestaand sjabloon vervangen door een nieuwere pagina. Je past het sjabloon zelf aan.
- Niet getest op een echte telefoon, alleen op telefoonformaat in de browser.
