# Homebase

Eigen werkplek in de stijl van Notion voor de stagiairs van EXIT Toys: plannen, notuleren en ideeën uitwerken.
Draait op Azure op **https://homebase.dashboard-exit.com**. Je logt in met je account van het EXIT-dashboard
(via admin.dashboard-exit.com, dezelfde aanmelding als het contractregister en Zipchat).

- Onderzoek, eisen en beoordeling: [`docs/beoordeling-eisen.html`](docs/beoordeling-eisen.html)
- Bouwplan en besluiten: [`docs/bouwplan.md`](docs/bouwplan.md)
- Azure inrichten: [`docs/azure-setup.md`](docs/azure-setup.md)
- Importeren uit Notion: [`docs/notion-import.md`](docs/notion-import.md)
- Testplan (twee weken naast Notion): [`docs/testplan.md`](docs/testplan.md)

Ook als app voor macOS en Windows: https://homebase.dashboard-exit.com/download (zie
[`desktop/README.md`](desktop/README.md)). **Werkafspraken, waaronder dat de apps altijd meegaan met de web-versie:
[`AGENTS.md`](AGENTS.md).**

Eigenaar: Ricardo. Azure en uitrol: Sven.

## Herkomst

Gebouwd door Ricardo als `Ricoflexx/EXITnotion` en met de volledige geschiedenis
overgezet naar `Dutchtoysgroup/homebase`. Er staan geen geheimen in: wachtwoorden, tokens en sleutels komen alleen
in de GitHub-omgeving `productie` en in Azure (zie `docs/azure-setup.md`).

Ingericht in deze repository: de GitHub-omgeving `productie` (variable `AZURE_WEBAPP_NAME`, ook op repo-niveau,
en secret `AZURE_PUBLISH_PROFILE`). De workflow **Controle** draait bij elke push, **Uitrollen** rolt elke push naar `main`
uit. Nog open: Ricardo (en wie verder meebouwt) schrijfrechten geven, en branch protection op `main`.

`docs/beoordeling-eisen.html` is het gearchiveerde onderzoek en de beoordeling van de eisen. Het stemmen werkte alleen
op de oorspronkelijke gedeelde pagina; in de repository is het een naslagdocument.

## Stand van zaken

| Blok | Inhoud | Status |
|---|---|---|
| 0. Fundament | Inloggen, privé-ruimtes, teamruimtes, delen, rechten, beheerlog, verplaatsen, overdragen, prullenbak, favorieten, Azure-uitrol | **Klaar** |
| 1. Schrijven | Editor met blokken, /-menu, sneltoetsen, slepen, tabellen, kolommen, uitklapblokken, uploads, @-verwijzingen, automatisch opslaan, zoeken (Ctrl+K), wijzigingen van anderen binnen enkele seconden | **Klaar** |
| 2. Plannen | Databases met tabel, bord en kalender, eigen velden en statussen, filteren, sorteren en groeperen, database midden op een pagina, Notities & taken (één plek voor notities en persoonlijke taken in de stijl van TickTick: slimme lijsten, mappen, prioriteit, herinneringen, herhalen, en optioneel de taken die je op borden zijn toegewezen; een eigen to-do kan bij een item op een bord horen, alleen voor jou zichtbaar), stagiair-werkplek, sjablonen (notulen, logboek, contentplanning, idee) | **Klaar** |
| 3. Import en test | Import uit Notion (Instellingen → Importeren uit Notion) en het testplan voor twee weken naast Notion | **Import klaar**; draait sinds 29-11-2026 op Azure, de test kan starten |
| 4. Uitbreiding | Databases met 20 veldtypes (o.a. relatie, samentelling, formule, ID, gemaakt/bewerkt om/door, telefoon, e-mail, plaats), lijst en galerij, voorwaardelijke kleur, weergavelink, vergrendelen, verwijderde rijen terugzetten; @-vermelden op gedeelde pagina's en een meldingencentrum; API en MCP | **Klaar** |
| 5. Borden | Borden in de stijl van Monday: groepen, items, statuskolommen, slepen tussen groepen; rechten per kolom en per groep (wie ziet, wie past aan), op de server afgedwongen in app, API, zoeken en Notities & taken | **Klaar** |
| 6. Automatiseringen | Per bord "als … en alleen als … dan …": 9 triggers (o.a. kolom van/naar, groep, toegewezen, datum komt eraan, elke dag/week/maand, knop op een item), voorwaarden, 14 acties (o.a. waarde zetten, verplaatsen, toewijzen, melding, e-mail, item maken op een ander bord, update schrijven), recepten, logboek en lusbeveiliging. Tijdtriggers draaien elke minuut in de server (uit met `AUTOMATIONS_POLL=off`) | **Klaar** |
| 7. Focus | Pomodoro in de stijl van TickTick (`/focus`, onder Uren): 25/5 of 50/10 in één klik, stopwatch, lange pauze na een aantal pomo's, vanzelf starten, dagdoel, geluid en achtergrondgeluid, systeemmelding, overzicht (pomo's en focustijd vandaag en totaal), focusrecords per dag (ook achteraf toe te voegen, met controle op overlap) en statistieken per week, maand en jaar (per dag en per uur van de dag; nooit per taak of lijst: focustijd wordt niet aan taken gekoppeld); ook via API en MCP | **Klaar** |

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

## Controleren

```bash
npm run typecheck
npm test          # unit- en integratietests; gebruikt de database homebase_test
npm run build
npm run desktop:typecheck
```

GitHub Actions draait dezelfde controles bij elke push (`.github/workflows/ci.yml`).

## Een nieuwe versie uitbrengen

```bash
npm run release -- patch   # of minor
```

Dit zet de web-app en de desktop-apps op dezelfde nieuwe versie. Na de push naar `main` rolt **Uitrollen** de web-app
uit en brengt **Desktop** de apps uit als GitHub Release; geïnstalleerde apps werken zichzelf bij.

## Hoe het in elkaar zit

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
| `src/auth.ts`, `src/lib/sso.ts` | Inloggen via admin met het dashboard-account (SSO-ticket), en de lokale testlogin |
| `src/app/` | Schermen (Next.js App Router) en serveracties (`actions.ts`) |
| `infra/main.bicep` | Azure-resources |
| `tests/` | Tests voor rechten en database |

### Hoe de editor opslaat
De inhoud van een pagina is een Yjs-document. De browser stuurt elke wijziging na een korte pauze naar de server, en
de server voegt hem samen met wat er al stond. Typen twee mensen tegelijk, dan blijft beider werk staan. Elke 4 seconden
haalt de browser wijzigingen van anderen op en laat zien wie er nog meer bewerkt. In versie 1.1 komt hier live samen
bewerken (Hocuspocus over websockets) voor in de plaats, op hetzelfde Yjs-document.

Licenties: zie [`docs/licenties.md`](docs/licenties.md). Let op de GPL-licentie van de kolommen-functie.

### Rechten in het kort
- Je eigen privé-ruimte: volledige toegang. Teamruimte: het niveau van je lidmaatschap.
- Een pagina delen geeft rechten op die pagina en alle subpagina's: lezen, reageren, bewerken of volledig.
- Beheerders hebben **geen** extra leesrechten: een privé-ruimte is ook voor hen privé (sinds 29-11-2026; daarvoor mochten ze alles lezen, met inzagelog). Wel kunnen ze accounts aan- en uitzetten, teamruimtes beheren, en werk overdragen bij vertrek. Importeren uit Notion kan iedereen, naar een ruimte waar je zelf mag bewerken.
  Bewerken via de beheerdersrol kan niet.
- Een uitgezet account heeft nergens toegang.
