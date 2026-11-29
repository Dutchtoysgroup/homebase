# Azure inrichten voor Homebase

Homebase draait sinds 29 november 2026 op **https://homebase.dashboard-exit.com**, in de resourcegroep
**EXITNotion-RG**, en gebruikt de database van het DTG-dataplatform.

## Wat er staat

| Onderdeel | Naam | Waar |
|---|---|---|
| App Service-plan (Linux, B1) | `asp-homebase-weu` | EXITNotion-RG |
| Web-app (Node 22, managed identity, VNet-integratie) | `dtg-homebase-weu` | EXITNotion-RG |
| Opslag voor uploads (container `uploads`) | `dtghomebaseweu` | EXITNotion-RG |
| Domein | `homebase.dashboard-exit.com` (CNAME + `asuid.homebase` TXT in de DNS-zone `dashboard-exit.com`), gratis beheerd certificaat dat zichzelf verlengt | zone in Marketing-Dashboard-RG |
| Database | schema `app_homebase` in `dtg_data` op `dtg-data-platform-pg` | Data-Platform-PRD-RG |
| Netwerk | subnet `snet-app-integration` in `vnet-dtg-data-platform-prd` (gedeeld met o.a. Marketing en Zipchat) | Data-Platform-PRD-RG |
| Inloggen | via admin.dashboard-exit.com (app `homebase` in `sso-uitgifte.ts`) | dtg-data-platform |

Kosten: het plan B1 is ongeveer €12 per maand, de opslag een paar euro. De database draait op de bestaande
dataplatformserver.

## Inloggen

Homebase heeft geen eigen wachtwoorden en gebruikt geen Entra-app-registratie meer. Het loopt zoals bij het
contractregister en Zipchat:

```
homebase /auth/login     → cookie hb_sso_state, door naar
admin.dashboard-exit.com/sso/homebase/start?state=…
                         → (zo nodig) aanmelden bij het Marketing-dashboard: wachtwoord + 2FA, of passkey
homebase /auth/callback?ticket=…
                         → handtekening, iss "admin", aud "homebase", verlooptijd, state, jti eenmalig
                         → account in app_homebase.users (op marketing_id, anders e-mail), sessie
```

- **Geheim:** `ADMIN_SSO_SECRET` hier, `SSO_HOMEBASE_SECRET` op `dtg-data-platform-dashboard-weu`. Admin kent ook
  `SSO_HOMEBASE_URL=https://homebase.dashboard-exit.com`. Roteren: nieuw geheim op beide apps tegelijk zetten;
  lopende sessies blijven geldig.
- **Wie erin mag:** elk Marketing-account (allemaal `@dutchtoysgroup.com`). Wie er niet meer in mag, zet een
  beheerder uit in Homebase (Beheer). Een stagiair zonder Marketing-account krijgt er een via het
  Marketing-dashboard (Instellingen → Gebruikers).
- **Beheerders:** `ADMIN_EMAILS` in de app-instellingen (nu `sdijk@dutchtoysgroup.com`), komma-gescheiden.
  Wordt bij elke aanmelding opnieuw toegepast.
- Code: `src/lib/sso.ts` (ticket), `src/auth.ts` (provider `sso`), `src/app/auth/{login,callback}`.
  Aan de kant van admin: `dashboard/src/lib/sso-uitgifte.ts` in `dtg-data-platform`.
- Uitloggen in Homebase logt je niet uit bij het dashboard: wie daar nog is aangemeld, is na "Inloggen" meteen
  weer binnen.

De oude Entra-app-registratie **Homebase** (`92440268-297c-4dff-b6f6-3280bd24e3e1`) wordt niet meer gebruikt en
kan weg. De code voor Entra staat nog in `src/auth.ts`, maar is alleen actief als `AUTH_MICROSOFT_ENTRA_ID_*` is
gezet.

## API en MCP

Alles wat een gebruiker kan, ook als API en MCP. Eén register van tools (`src/lib/api/tools.ts`) roept dezelfde
functies aan als de app, met de rechten van de gebruiker. Drie ingangen:

| Ingang | Waar | Wie ben je |
|---|---|---|
| **Claude-connector (OAuth)** | `https://homebase.dashboard-exit.com/mcp` als aangepaste connector in Claude (Chat, Cowork, Code) | inloggen via admin + toestemming op `/oauth/authorize`; Claude krijgt een eigen sleutel (`hbo_…`, 1 uur, ververst 90 dagen) |
| DTG Platform-MCP | `dashboard-exit.com/api/mcp`, tools `homebase__…` | het Marketing-account van de koppeling; het marketing dashboard tekent het verzoek naar `/platform/mcp` met `PLATFORM_SECRET` (daar `SSO_HOMEBASE_SECRET`). Wie Homebase nog nooit opende, krijgt dan een account. |
| Eigen MCP | `POST /api/mcp` (JSON-RPC, geen sessies) | persoonlijke API-sleutel (`Authorization: Bearer hb_…`) |
| REST | `POST /api/v1/<tool>`, overzicht op `/api/v1`, OpenAPI op `/api/v1/openapi.json` | idem |

De connector volgt de MCP-autorisatiespecificatie: een 401 op `/mcp` wijst naar `/.well-known/oauth-protected-resource/mcp`
(RFC 9728), die naar `/.well-known/oauth-authorization-server` (RFC 8414). Clients registreren zichzelf op
`/oauth/register` (RFC 7591, alleen publieke clients met PKCE S256), wisselen codes in op `/oauth/token` en kunnen
intrekken op `/oauth/revoke`. Een code die twee keer wordt ingewisseld, sluit de koppeling. Code: `src/lib/oauth.ts`,
tabellen `oauth_clients`, `oauth_codes`, `oauth_tokens`. Gekoppelde apps zie en sluit je onder **API en MCP**.

API-sleutels maakt iedereen zelf (zijbalk → **API en MCP**); ze staan als SHA-256 in `app_homebase.api_tokens` en
werken niet meer zodra ze zijn ingetrokken of het account uitstaat. Pagina-inhoud gaat als Markdown (of
BlockNote-JSON) en wordt als Yjs-update samengevoegd met wat iemand tegelijk in de browser typt.

Bewust niet via de API: uploads, de Notion-import en de live-sync van de editor.

## Database op het dataplatform

Het dataplatform staat alleen Entra-login toe, dus geen wachtwoord: de web-app logt in met zijn managed identity
(`DATABASE_AUTH=entra`, gebruikersnaam = naam van de web-app), via het private endpoint (VNet-integratie).

Schema en login komen uit de migraties in `dtg-data-platform`, op 29 november 2026 toegepast:

1. **V363** (database `postgres`): de login `dtg-homebase-weu` voor de managed identity.
2. **V364** (database `dtg_data`): schema `app_homebase` met eigenaar `r_homebase`; de login is lid en werkt
   standaard als die rol (`SET role`), met `search_path = app_homebase`. Plus de regels in
   `meta.schema_register`, `meta.app_rol` en `meta.persoonsgegevens`.

De tabellen maakt de app zelf bij elke start (`startup.sh` draait `migrate.ts` met de SQL uit `drizzle/`); ze zijn
dus van `r_homebase`. Meekijken als lid van Data-Platform-Beheer: `SET ROLE r_homebase;`.

## Infrastructuur bijwerken

Met de hand (er is geen workflow voor; de geheimen staan alleen in de app-instellingen). Neem bij elke run de
**bestaande** geheimen over, anders wordt iedereen uitgelogd (`AUTH_SECRET`) of breekt het inloggen
(`ADMIN_SSO_SECRET`):

```bash
AUTH=$(az webapp config appsettings list -g EXITNotion-RG -n dtg-homebase-weu --query "[?name=='AUTH_SECRET'].value" -o tsv)
SSO=$(az webapp config appsettings list -g EXITNotion-RG -n dtg-homebase-weu --query "[?name=='ADMIN_SSO_SECRET'].value" -o tsv)
PLAT=$(az webapp config appsettings list -g EXITNotion-RG -n dtg-homebase-weu --query "[?name=='PLATFORM_SECRET'].value" -o tsv)
az deployment group create -g EXITNotion-RG --template-file infra/main.bicep \
  --parameters authSecret="$AUTH" adminSsoSecret="$SSO" platformSecret="$PLAT" adminEmails="sdijk@dutchtoysgroup.com" assignStorageRole=false
```

`assignStorageRole=false`: met alleen **Contributor** op EXITNotion-RG mag je geen rollen toekennen. De rol
voor de uploads staat daarom los (zie hieronder). Het domein en het certificaat zijn met de hand gekoppeld en
staan niet in de Bicep; een nieuwe run laat ze staan.

## Nog open: uploads

De app schrijft uploads naar `dtghomebaseweu` met zijn eigen identiteit (geen sleutels). Daarvoor moet iemand
met Owner of RBAC-beheer (DLA) eenmalig deze rol toekennen; tot dan geven uploads een fout:

```bash
az role assignment create --assignee-object-id 4fd33181-93d4-4e3a-a059-52ec0fef6b4f \
  --assignee-principal-type ServicePrincipal --role "Storage Blob Data Contributor" \
  --scope /subscriptions/84ff5beb-cfa4-4f6e-994f-749e6c079d8c/resourceGroups/EXITNotion-RG/providers/Microsoft.Storage/storageAccounts/dtghomebaseweu
```

## App uitrollen

Automatisch bij elke push naar `main` met de workflow **Uitrollen** (GitHub-omgeving `productie`: variable
`AZURE_WEBAPP_NAME`, secret `AZURE_PUBLISH_PROFILE`). `AZURE_WEBAPP_NAME` staat ook op repo-niveau: de `if` van
de job wordt geëvalueerd vóórdat de omgeving geldt, en zonder die variable slaat de workflow de uitrol over. Het publish-profile vernieuwen:
`az webapp deployment list-publishing-profiles -g EXITNotion-RG -n dtg-homebase-weu --xml | gh secret set AZURE_PUBLISH_PROFILE --env productie`.

Handmatig: `npm ci && npm run build && bash scripts/package.sh`, daarna
`az webapp deploy -g EXITNotion-RG -n dtg-homebase-weu --src-path deploy/app.zip --type zip`.

## Desktop-apps

De macOS- en Windows-app staan niet op Azure maar in GitHub Releases van deze (openbare) repo; de workflow
**Desktop** bouwt ze bij elke nieuwe versie op `main` en de apps werken zichzelf daaruit bij. De web-app leest de
nieuwste release via de GitHub-API (`/api/desktop/latest`, tien minuten gecachet) voor de downloadpagina en de
updatemelding; daar is geen sleutel voor nodig. Zie `AGENTS.md` en `desktop/README.md`.

## Beheer en veiligheid

- Geen wachtwoorden of opslagsleutels in de configuratie: database en opslag via de managed identity.
- De testlogin werkt nooit op Azure en nooit in een productiebuild.
- Back-ups van de database lopen mee met het dataplatform (point-in-time restore op `dtg-data-platform-pg`).
- Verwijderde opslag is 30 dagen terug te halen (soft delete op blobs en containers).
