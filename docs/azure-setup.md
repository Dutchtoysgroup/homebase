# Azure inrichten voor Homebase

Homebase draait in de resourcegroep **EXITNotion-RG** en gebruikt de database van het DTG-dataplatform.

## Wat er staat (of komt)

| Onderdeel | Naam | Waar |
|---|---|---|
| App Service-plan (Linux, B1) | `asp-homebase-weu` | EXITNotion-RG |
| Web-app (Node 22, managed identity) | `dtg-homebase-weu` | EXITNotion-RG |
| Opslag voor uploads (container `uploads`) | `dtghomebaseweu` | EXITNotion-RG |
| Database | schema `app_homebase` in `dtg_data` op `dtg-data-platform-pg` | Data-Platform-PRD-RG |
| Inloggen | app-registratie **Homebase** (`92440268-297c-4dff-b6f6-3280bd24e3e1`) | Entra ID, tenant DTG |

Kosten: het plan B1 is ongeveer €12 per maand, de opslag een paar euro. De database draait op de bestaande
dataplatformserver.

## Inloggen

- De app-registratie **Homebase** is single-tenant: iedereen met een DTG-account kan inloggen, zonder
  toewijzing. Beheerderstoestemming voor `openid profile email User.Read` is gegeven, dus niemand krijgt een
  toestemmingsscherm.
- Terugkeer-URL's: `https://dtg-homebase-weu.azurewebsites.net/api/auth/callback/microsoft-entra-id` en
  (voor lokaal testen met Entra) `http://localhost:3100/api/auth/callback/microsoft-entra-id`.
- Beheerders van Homebase: `ADMIN_EMAILS` in de app-instellingen, of `ADMIN_GROUP_ID` met een Entra-groep.
- Iedereen kan zelf gedeelde ruimtes maken en collega's toevoegen; een beheerder is daar niet voor nodig.

## Database op het dataplatform

Het dataplatform staat alleen Entra-login toe, dus geen wachtwoord: de web-app logt in met zijn managed identity
(`DATABASE_AUTH=entra`, gebruikersnaam = naam van de web-app). Alles staat in het eigen schema `app_homebase`.

Het schema en de login komen uit migraties in de repo `dtg-data-platform` (toegepast met
`scripts/apply_migration.py` door een lid van Data-Platform-Beheer):

1. **postgres**: de login `dtg-homebase-weu` op het object-id van de managed identity
   (`az webapp identity show -g EXITNotion-RG -n dtg-homebase-weu --query principalId -o tsv`).
2. **dtg_data**: schema `app_homebase` met eigenaar `r_homebase` (functionele rol), de login lid van `r_homebase`
   met `search_path = app_homebase`, en de regels in `meta.schema_register`, `meta.app_rol` en
   `meta.persoonsgegevens`.

De tabellen maakt de app zelf bij elke start (`startup.sh` draait `migrate.ts` met de SQL uit `drizzle/`).

## Infrastructuur aanmaken

Vereist **Contributor** en **Role Based Access Control Administrator** (of Owner) op EXITNotion-RG; de
rolverdeling voor de opslag (Storage Blob Data Contributor voor de app) zit in de Bicep.

```bash
APPID=92440268-297c-4dff-b6f6-3280bd24e3e1
CSECRET=$(az ad app credential reset --id $APPID --display-name dtg-homebase-weu --years 2 --append --query password -o tsv)
az deployment group create -g EXITNotion-RG --template-file infra/main.bicep \
  --parameters entraClientId=$APPID entraClientSecret="$CSECRET" authSecret="$(openssl rand -base64 32)" \
               adminEmails="sdijk@dutchtoysgroup.com"
```

## App uitrollen

Handmatig: `npm ci && npm run build && bash scripts/package.sh`, daarna
`az webapp deploy -g EXITNotion-RG -n dtg-homebase-weu --src-path deploy/app.zip --type zip`.

Automatisch bij elke push naar `main` met de workflow **Uitrollen** zodra in de GitHub-omgeving `productie` de
variable `AZURE_WEBAPP_NAME` en de OIDC-secrets (`AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`)
staan. De identiteit daarachter heeft **Website Contributor** op de web-app nodig.

## Beheer en veiligheid

- Geen wachtwoorden of opslagsleutels in de configuratie: database en opslag via de managed identity.
- De testlogin werkt nooit op Azure en nooit in een productiebuild.
- Back-ups van de database lopen mee met het dataplatform (point-in-time restore op `dtg-data-platform-pg`).
- Verwijderde opslag is 30 dagen terug te halen (soft delete op blobs en containers).
