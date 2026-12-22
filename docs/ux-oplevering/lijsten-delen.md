# Oplevering: hele lijsten delen

Stand: 22 december 2026, versie 1.73.0. Gebouwd volgens `docs/ux-voorstel-lijsten-delen.md`, variant A, met de vijf
goedgekeurde besluiten. Alles staat achter de Labs-schakelaar **Hele lijsten delen** en is uit tot een beheerder het aanzet.

## Wat je krijgt

- **Lijst delen** in het menu van een lijst, met een collega of een team: lezen, reageren of bewerken. Wat je er later
  in zet, is ook gedeeld.
- Je collega vindt de lijst als één regel onder *Gedeeld met mij*, bij jouw naam. Ook zonder de schakelaar.
- Boven de lijst staat wie er meeleest, vóór je schrijft. Een klik erop opent het delen. Een gedeelde lijst heeft een
  klein teken achter de naam.
- Leest er door verplaatsen iemand anders mee, dan zegt de melding wie, met *Ongedaan maken*.
- Bij *bewerken* zet een collega zelf notities in je lijst, met de naam van de maker erbij. Verwijderen kan een collega
  alleen wat die zelf toevoegde.
- Stopt het delen terwijl je collega de notitie open heeft, dan ziet die waarom hij sluit.
- API en MCP: `share_note_list`, `unshare_note_list`, `get_note_list_sharing`, `sharedList` bij `add_note` en
  `sharedLists` bij `list_notes`.

![Delen](lijsten-delen/delen.png)
![Bij je collega](lijsten-delen/collega.png)
![Telefoon](lijsten-delen/telefoon.png)

## Onderweg gevonden en opgelost, voor iedereen

- Een los gedeelde notitie gaf in de gegevens achter het scherm ook de namen van al je andere lijsten, labels en mappen
  mee, en de titel van de hoofdtaak. Dat is dicht.
- *Ongedaan maken* na een nieuwe notitie uit een sjabloon deed niets. Nu wel.
- Klikte je op een lijst terwijl Notities nog laadde, dan kon het scherm terugspringen.

## Gemeten met 2.000 notities in één gedeelde lijst

Mediaan van negen keer, op de testdatabase, bij de collega met wie de lijst gedeeld is.

| | Voor delen | Na delen |
|---|---|---|
| Mijn werk | 6,9 ms | 4,9 ms |
| Zoeken (Ctrl+K) | 10,9 ms | 14,5 ms |
| Zijbalk | 2,1 ms | 1,7 ms |
| Notitie openen (rechten) | 2,2 ms | 4,8 ms |
| Notities laden (gedeeld deel) | 5,4 ms | 27,6 ms |
| Zoeken in Notities | 12,8 ms | 20,8 ms |

In de gewone zijbalk (zonder *per team*) komt daar het ophalen van de gedeelde lijsten bij: 7 ms bij 2.000 notities,
1 ms zonder gedeelde lijst.

Bij de eigenaar verandert er niets merkbaars. De grens uit het voorstel (merkbaar trager is niet live) is niet geraakt.

## Goed om te weten

- Je collega ziet een wijziging in het delen binnen een minuut, of meteen als die terugkomt in het venster.
- De eigenaar krijgt geen melding als een collega iets toevoegt; je ziet het aan de naam van de maker.
- Zet je de schakelaar uit, dan blijven bestaande delingen werken en kun je ze nog stoppen. Nieuw delen kan dan niet.
- Uitdraaien: de tabel `list_grants` staat los van het gewone delen. Hem legen stopt alle gedeelde lijsten.
