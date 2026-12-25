<div align="center">

<img src="desktop/build/icon.png" alt="Homebase-icoon" width="96">

# Homebase

**De werkplek van EXIT Toys: plannen, notuleren en ideeën uitwerken op één plek.**

[![Controle](https://github.com/Dutchtoysgroup/homebase/actions/workflows/ci.yml/badge.svg)](https://github.com/Dutchtoysgroup/homebase/actions/workflows/ci.yml)
[![Uitrollen](https://github.com/Dutchtoysgroup/homebase/actions/workflows/deploy.yml/badge.svg)](https://github.com/Dutchtoysgroup/homebase/actions/workflows/deploy.yml)
[![Release](https://img.shields.io/github/v/release/Dutchtoysgroup/homebase?label=release&color=1f7a35)](https://github.com/Dutchtoysgroup/homebase/releases/latest)
![Next.js 16](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Drizzle-4169e1?logo=postgresql&logoColor=white)

[Openen](https://homebase.dashboard-exit.com) · [App voor macOS en Windows](https://homebase.dashboard-exit.com/download) · [Lokaal starten](#lokaal-starten) · [Werkafspraken](AGENTS.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/mijn-werk-donker.webp">
  <img src="docs/assets/readme/mijn-werk.webp" alt="Mijn werk: de dagplanning, to-do’s en items van borden bij elkaar" width="100%">
</picture>

<sub>Alle schermafbeeldingen tonen een testomgeving met verzonnen namen en verzonnen werk.</sub>

| 23 | 8 | 6 | 13 + 20 | 203 | 53 | 178 |
|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| kolomtypes | weergaven | teamsjablonen | triggers en acties | API- en MCP-tools | tabellen | testbestanden |

<sub>Stand 1.78.0, 26 december 2026.</sub>

## Inhoud

- [Rondleiding](#rondleiding)
- [Wat kan het?](#wat-kan-het)
- [Wie ziet wat?](#wie-ziet-wat)
- [Lokaal starten](#lokaal-starten)
- [Controleren](#controleren)
- [Een nieuwe versie uitbrengen](#een-nieuwe-versie-uitbrengen)
- [Hoe het in elkaar zit](#hoe-het-in-elkaar-zit)
- [API en MCP](#api-en-mcp)
- [Ontwikkeling in cijfers](#ontwikkeling-in-cijfers)
- [Documentatie](#documentatie)
- [Herkomst, eigenaar en licenties](#herkomst-eigenaar-en-licenties)

## Rondleiding

### Borden

Items in groepen, met statussen, eigenaren en datums. Dezelfde gegevens bekijk je als tabel, kanban, kalender of tijdlijn.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/bord-donker.webp">
  <img src="docs/assets/readme/bord.webp" alt="Een bord met de contentplanning, in groepen per week" width="100%">
</picture>

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/kanban.webp" alt="Kanban per status"><br><b>Kanban</b><br>Sleep een kaart naar de volgende status.</td>
<td width="50%"><img src="docs/assets/readme/waterval.webp" alt="Waterval met fases en mijlpalen"><br><b>Waterval</b><br>Fases, mijlpalen en wat op wat wacht.</td>
</tr>
<tr>
<td><img src="docs/assets/readme/pagina.webp" alt="Een pagina met kopjes, een checklist en een tabel"><br><b>Pagina’s</b><br>Schrijven met blokken, checklists en tabellen.</td>
<td><img src="docs/assets/readme/dashboard.webp" alt="Dashboard met kalender en grafieken over drie borden"><br><b>Dashboards</b><br>Kalenders en grafieken over maximaal tien borden.</td>
</tr>
<tr>
<td><img src="docs/assets/readme/notities.webp" alt="Notities en taken met slimme lijsten"><br><b>Notities &amp; taken</b><br>Je eigen notities en to-do’s, naast wat je op borden is toegewezen.</td>
<td><img src="docs/assets/readme/focus.webp" alt="Focus-timer van 25 minuten met overzicht"><br><b>Focus</b><br>Werken in blokken van 25 of 50 minuten.</td>
</tr>
</table>

<details>
<summary><b>Op je telefoon</b></summary>
<br>

<img src="docs/assets/readme/mobiel.webp" alt="Mijn werk, Notities en een bord op een telefoon" width="100%">

</details>

## Wat kan het?

| Onderdeel | Wat je ermee doet |
|---|---|
| **Mijn werk** | Al je to-do’s en items van borden bij elkaar, met een eigen dagplanning (Mijn dag) |
| **Pagina’s** | Blokken via het /-menu, tabellen, kolommen, uitklapblokken, bestanden, @-vermeldingen, versiegeschiedenis |
| **Borden** | Groepen, subitems, eigen kolommen, afhankelijkheden, formulieren, rechten per kolom en per groep |
| **Dashboards** | Kalenders, grafieken en werkverdeling over meerdere borden |
| **Notities & taken** | Slimme lijsten, mappen, labels, prioriteit, herinneringen en herhalen |
| **Inbox** | Vermeldingen, updates en toewijzingen, ook als pushmelding |
| **Focus en uren** | Pomodoro, stopwatch, dagdoel en statistieken; uren schrijven op items |
| **Zoeken** | Ctrl+K of ⌘K door alles waar je bij mag |
| **Importeren** | Uit Notion, Monday en Excel |

<details>
<summary><b>Alle 23 kolomtypes en 8 weergaven</b></summary>
<br>

| Soort | Kolomtypes |
|---|---|
| Basis (13) | Tekst, Getal, Keuze, Meerkeuze, Status, Datum, Persoon, Vinkje, Link, Telefoon, E-mail, Plaats, Bestanden |
| Gekoppeld en berekend (5) | Relatie, Samentelling, Formule, ID, Tijdregistratie |
| Automatisch (5) | Gemaakt om, Laatst bewerkt om, Gemaakt door, Laatst bewerkt door, Afgerond op |

**Weergaven:** Tabel, Bord, Kalender, Tijdlijn, Lijst, Galerij, Formulier en TickTick.

</details>

<details>
<summary><b>De 6 teamsjablonen</b></summary>
<br>

| Sjabloon | Borden die je krijgt |
|---|---|
| 📣 Campagne | Campagneplanning en Campagne-aanvragen, met aanvraagformulier |
| 🗓️ Contentplanning | Contentplanning, met ideeënformulier |
| 🤝 Influencers | Influencers, met voordrachtformulier |
| 📸 Fotoshoot | Shootplanning en Shotlist, met formulier om shots aan te vragen |
| 🚀 Productlancering | Lancering, met formulier om taken aan te melden |
| 🧭 Project (waterval) | Projectplanning met fases, afhankelijkheden en mijlpalen |

Elk sjabloon zet ook passende automatiseringen aan.

</details>

### Automatiseringen

Per bord maak je regels: **als** er iets gebeurt, en **alleen als** het klopt, **dan** doet Homebase iets.

```mermaid
flowchart LR
    T["<b>Als</b><br/>status wordt Vastgelopen"] --> C{"<b>Alleen als</b><br/>de deadline<br/>deze week is"}
    C -->|klopt| A1["<b>Dan</b><br/>melding aan de eigenaar"]
    A1 --> A2["<b>En</b><br/>update op het item"]
    C -->|klopt niet| X["niets doen"]
    A2 --> L[("logboek")]
```

<details>
<summary><b>Alle 13 triggers en 20 acties</b></summary>
<br>

| Triggers | Acties op het item | Acties naar mensen en apps |
|---|---|---|
| Item gemaakt, verwijderd of hernoemd | Waarde zetten of leegmaken | Persoon toewijzen |
| Kolom of groep verandert | Datum zetten of verschuiven | Melding sturen |
| Iemand toegewezen | Getal verhogen | E-mail sturen |
| Datum komt eraan | Naar een andere groep | To-do maken |
| Elke dag, werkdag, week of maand | Item maken of dupliceren | Afspraak in de agenda |
| Knop op het item | Hernoemen, afronden | Bericht in Teams |
| Nieuwe update of nieuw formulier | Archiveren of verwijderen | Webhook aanroepen |
| Alle subitems klaar | Update schrijven | |
| Alles waar het item op wacht is klaar | | |

Er staan 21 recepten klaar die je met één klik aanzet. Tijdtriggers draaien elke minuut in de server; uitzetten kan met `AUTOMATIONS_POLL=off`.

</details>

## Wie ziet wat?

```mermaid
flowchart TD
    U([Iemand opent een pagina]) --> A{"Account actief?"}
    A -->|nee| N["Geen toegang"]
    A -->|ja| P{"Eigen privé-ruimte?"}
    P -->|ja| V["Volledige toegang"]
    P -->|nee| M["Niveau als lid van het team"]
    P -->|nee| D["Niveau waarmee de pagina<br/>of een bovenliggende pagina is gedeeld"]
    M --> H["Het hoogste niveau telt"]
    D --> H
```

| Niveau | Lezen | Reageren | Bewerken | Delen en beheren |
|---|:---:|:---:|:---:|:---:|
| Kan lezen | ✓ | | | |
| Kan reageren | ✓ | ✓ | | |
| Kan bewerken | ✓ | ✓ | ✓ | |
| Volledige toegang | ✓ | ✓ | ✓ | ✓ |

- **Privé is privé.** Beheerders hebben geen extra leesrechten, ook niet in de privé-ruimte van een ander.
- **Delen werkt door.** Wie bij een pagina mag, mag ook bij alle subpagina's.
- **Beheerders** zetten accounts aan en uit, beheren teams en dragen werk over als iemand vertrekt.
- **Dezelfde controle overal.** De server controleert de rechten in de app, de API, de MCP en bij het zoeken. De regels staan als pure functies in [`src/lib/permissions.ts`](src/lib/permissions.ts).

## Lokaal starten

Nodig: [Node.js 22](https://nodejs.org) (LTS), Git, en [Docker Desktop](https://www.docker.com/products/docker-desktop/)
(of een eigen PostgreSQL 16). Werkt op Windows, Mac en Linux.

```bash
git clone https://github.com/Dutchtoysgroup/homebase.git homebase
cd homebase
npm install
docker compose up -d db
```

Maak een bestand `.env.local` in de map met deze inhoud (zet achter `AUTH_SECRET` de uitkomst van
`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`):

```
DATABASE_URL=postgres://homebase:homebase@localhost:5432/homebase
AUTH_SECRET=
AUTH_URL=http://localhost:3000
AUTH_DEV_LOGIN=true
```

```bash
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://localhost:3000 en log in met de **testlogin** (Beheerder Test, Stagiair Een of Stagiair Twee). De testlogin
werkt alleen lokaal en nooit op Azure. Wissel van gebruiker via Uitloggen, of gebruik een tweede browser(venster) om
samen bewerken te proberen.

> [!TIP]
> Een lege werkplek zegt weinig. `bash scripts/demo/run.sh` vult je lokale database met collega's, teams, borden en to-do's. Let op: het script **wist** eerst de lokale database `homebase`.

## Controleren

```bash
npm run typecheck
npm test          # unit- en integratietests; gebruikt de database homebase_test
npm run build
npm run desktop:typecheck
```

GitHub Actions draait dezelfde controles bij elke push ([`ci.yml`](.github/workflows/ci.yml)).

## Een nieuwe versie uitbrengen

```bash
npm run release -- patch   # of minor
```

Dit zet de web-app en de desktop-apps op dezelfde versie. De rest gaat vanzelf na de push naar `main`:

```mermaid
flowchart LR
    P["push naar main"] --> C["<b>Controle</b><br/>typecheck, tests, build"]
    P --> U["<b>Uitrollen</b><br/>web-app naar Azure"]
    P --> Q{"nieuwe versie in<br/>package.json?"}
    Q -->|ja| D["<b>Desktop</b><br/>macOS en Windows"]
    D --> R["GitHub Release"]
    R --> G["apps werken<br/>zichzelf bij"]
    Q -->|nee| S["geen nieuwe apps"]
```

> [!IMPORTANT]
> Elke push naar `main` rolt de web-app uit, ook als alleen documentatie is gewijzigd. De drie workflows draaien naast elkaar: Uitrollen wacht niet op Controle. Alleen documentatie gewijzigd? Zet dan `[skip ci]` in het commitbericht.

## Hoe het in elkaar zit

```mermaid
flowchart LR
    subgraph toegang["Toegang"]
        W["Browser"]
        E["App voor macOS<br/>en Windows"]
        K["Claude en andere<br/>MCP-clients"]
    end
    subgraph azure["Azure"]
        N["<b>Homebase</b><br/>Next.js 16"]
        B[("Blob Storage<br/>uploads")]
        DB[("PostgreSQL<br/>schema app_homebase")]
    end
    W --> N
    E --> N
    K -->|"API en MCP"| N
    M["Microsoft Entra"] -.->|inloggen| N
    N --> DB
    N --> B
    DB -.->|"seintje bij wijziging"| N
```

| Laag | Techniek |
|---|---|
| Web | Next.js 16, React 19, TypeScript |
| Editor | BlockNote op Yjs |
| Database | PostgreSQL met Drizzle ORM |
| Inloggen | Auth.js met Microsoft Entra; lokaal een testlogin |
| Desktop | Electron, laadt de live web-app |
| Hosting | Azure App Service en Blob Storage ([`infra/main.bicep`](infra/main.bicep)) |

### Samen bewerken

- **Pagina's** zijn Yjs-documenten. De browser stuurt elke wijziging na een korte pauze naar de server, die hem samenvoegt met wat er al stond. Typen twee mensen tegelijk, dan blijft beider werk staan. Elke 4 seconden haalt de browser op wat anderen deden, en wie er nog meer is.
- **Borden** krijgen een seintje van de database zodra er iets verandert, en halen dan zelf de wijziging op, met de gewone rechtencontrole.

<details>
<summary><b>Waar staat wat in de code?</b></summary>
<br>

| Map | Inhoud |
|---|---|
| `src/db/schema.ts` | Datamodel (Drizzle ORM). Na een wijziging: `npm run db:generate` voor een nieuwe migratie in `drizzle/` |
| `src/lib/permissions.ts` | Rechtenmodel als pure functies. **Begin hier** als je wilt snappen wie wat mag |
| `src/lib/access.ts` | Alles wat pagina's leest of wijzigt, altijd via de rechtencontrole |
| `src/lib/admin.ts` | Beheerfuncties: gebruikers, teamruimtes, overdragen, beheerlog |
| `src/lib/docs.ts` | Pagina-inhoud als Yjs-document: opslaan, samenvoegen, ophalen, wie er nog meer is |
| `src/components/editor/` | De editor (BlockNote) met /-menu, kolommen en @-verwijzingen |
| `src/lib/db-model.ts` | Databases: veldtypes, weergaven, filteren, sorteren, groeperen (pure functies, ook in de browser) |
| `src/lib/db-compute.ts`, `src/lib/formula.ts` | Uitgerekende velden (relaties, samentellingen, formules, ID, gemaakt/bewerkt) en de formuletaal, met eigen parser (geen eval) |
| `src/lib/notifications.ts` | Meldingen: @-vermelden, delen, toegevoegd aan een ruimte, in een persoonsveld gezet |
| `src/lib/db-templates.ts` | Databasesjablonen: Kalender en taken, To Do, Contentkalender, Notities, Afgeronde projecten |
| `src/lib/databases.ts` | Databases en rijen opslaan, je openstaande taken (myTasks), de stagiair-werkplek inrichten |
| `src/lib/notes.ts`, `src/lib/notes-model.ts`, `src/lib/personal.ts` | Notities & taken: je persoonlijke databases, lijsten, afvinken, herhalen, toegewezen taken |
| `src/components/database/` | Tabel, bord, kalender, cellen per veldtype, menu's voor velden en weergaven |
| `src/components/editor/templates.ts` | Inhoud van sjabloonpagina's (werkplek, tips, notulen, logboek, …) |
| `src/lib/notion/` | Import uit Notion: API-client, omzetten van blokken en databases, achtergrondtaak |
| `src/components/editor/schema.tsx` | Het editorschema; ook gebruikt door de server (import) |
| `src/lib/api/` | API en MCP: het register met tools (`tools.ts`), Markdown ↔ editor (`content.ts`), sleutels, MCP-protocol, OpenAPI |
| `src/lib/search.ts` | Zoeken met de Nederlandse full-text search van PostgreSQL |
| `src/lib/files.ts`, `storage.ts` | Uploads: Azure Blob Storage, lokaal een map op schijf |
| `src/auth.ts` | Inloggen met Microsoft (Auth.js) en de lokale testlogin |
| `src/app/` | Schermen (Next.js App Router) en serveracties (`actions.ts`) |
| `infra/main.bicep` | Azure-resources |
| `tests/` | Tests voor rechten en database |

</details>

## API en MCP

Bijna alles wat je in de app kunt, kan ook via de API en de MCP, met precies jouw rechten. Uitzonderingen zijn uploads, de import uit Notion en het live meetypen in de editor.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/api-donker.svg">
  <img src="docs/assets/readme/api.svg" alt="Aantal API- en MCP-tools per onderwerp; borden en items heeft er met 62 de meeste" width="100%">
</picture>

| Ingang | Adres | Inloggen met |
|---|---|---|
| Claude-connector | `https://homebase.dashboard-exit.com/mcp` | OAuth: inloggen en toestemming geven |
| Eigen MCP-client | `POST /api/mcp` | persoonlijke sleutel |
| REST | `POST /api/v1/<tool>` | persoonlijke sleutel |
| OpenAPI | `/api/v1/openapi.json` | |

Een sleutel maak je zelf onder **API en MCP** in Homebase:

```bash
curl -X POST https://homebase.dashboard-exit.com/api/v1/my_tasks \
  -H "Authorization: Bearer $HOMEBASE_KEY" \
  -H "Content-Type: application/json" -d '{}'
```

Een nieuwe functie krijgt ook een tool in [`src/lib/api/tools.ts`](src/lib/api/tools.ts). Meer uitleg staat in [`docs/azure-setup.md`](docs/azure-setup.md#api-en-mcp).

## Ontwikkeling in cijfers

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/commits-donker.svg">
  <img src="docs/assets/readme/commits.svg" alt="Commits per week: 24, 191, 35, 320 en 125 in week 48 tot en met 52" width="100%">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/releases-donker.svg">
  <img src="docs/assets/readme/releases.svg" alt="Releases per week: 1, 56, 22, 21 en 9 in week 48 tot en met 52" width="100%">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/code-donker.svg">
  <img src="docs/assets/readme/code.svg" alt="Regels TypeScript per onderdeel; src/lib is met 43.960 regels het grootst" width="100%">
</picture>

<sub>Momentopname van 26 december 2026. De grafieken lopen niet vanzelf mee.</sub>

## Documentatie

| Document | Waarover |
|---|---|
| [`AGENTS.md`](AGENTS.md) | Werkafspraken, waaronder: de desktop-apps gaan altijd mee met de web-versie |
| [`desktop/README.md`](desktop/README.md) | De apps voor macOS en Windows |
| [`docs/azure-setup.md`](docs/azure-setup.md) | Azure, inloggen, API en MCP, mail en meldingen |
| [`docs/plan/`](docs/plan/README.md) | Productplan: besluiten, planning en techniek |
| [`docs/bouwplan.md`](docs/bouwplan.md) | Het oorspronkelijke bouwplan |
| [`docs/notion-import.md`](docs/notion-import.md) | Importeren uit Notion |
| [`docs/testplan.md`](docs/testplan.md) | Testplan: twee weken naast Notion |
| [`docs/ux-visie.md`](docs/ux-visie.md) | UX-visie, met de [audit](docs/ux-audit.md) en het [onderzoek](docs/ux-onderzoek.md) |
| [`docs/beoordeling-eisen.html`](docs/beoordeling-eisen.html) | Gearchiveerd onderzoek en beoordeling van de eisen. Het stemmen werkte alleen op de oorspronkelijke pagina |

## Herkomst, eigenaar en licenties

Gebouwd door Ricardo als `Ricoflexx/EXITnotion` en met de volledige geschiedenis overgezet naar `Dutchtoysgroup/homebase`.

- **Eigenaar:** Ricardo. **Azure en uitrol:** Sven.
- **Geheimen** staan niet in deze openbare repository. Wachtwoorden, tokens en sleutels staan in GitHub (de omgeving `productie` en de repo-secrets) en in Azure.
- **Licenties** van gebruikte onderdelen staan in [`docs/licenties.md`](docs/licenties.md). Let op de GPL-licentie van de kolommen-functie.
