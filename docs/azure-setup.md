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

Homebase heeft geen eigen wachtwoorden. Tot 17-12-2026 loopt het nog zoals bij het contractregister en Zipchat
(daarna alleen met Microsoft, zie hieronder):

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

### Inloggen in de desktop-app (vanaf 1.5.0)

Het venster van de app heeft een eigen cookie-opslag. Daarom logt de app in via de gewone browser, waar je meestal al
bent ingelogd (in Homebase of op het dashboard):

```
app                      → PKCE-verifier en state (alleen in de app), luistert op 127.0.0.1:<willekeurige poort>
browser /desktop/login?poort=…&state=…&challenge=…
                         → niet ingelogd: eerst de gewone inlog hierboven, met dit adres als terugkeeradres
                         → eenmalige code van 2 minuten (hash in app_homebase.desktop_login_codes)
http://127.0.0.1:<poort>/homebase-login?code=…&state=…
                         → app controleert de state
app-venster POST /desktop/login/inwisselen (code + verifier)
                         → provider "desktop" in src/auth.ts: PKCE S256, eenmalig, niet verlopen, account aan
                         → inlogcookie in de cookie-opslag van de app
browser /desktop/login/klaar → "Je bent ingelogd in de Homebase-app"
```

- Het sessietoken staat nooit in een adres; de code wel, maar die is zonder de verifier van de app niets waard.
  `/desktop/login/inwisselen` weigert verzoeken van andere websites (Sec-Fetch-Site, Origin) en zonder de
  user-agent van de app.
- Waarom een poort op 127.0.0.1 en geen eigen URL-schema voor de code: geen vraag "App openen?", werkt ook in de
  ontwikkel-app, en de code komt altijd bij precies dit exemplaar aan (RFC 8252 §7.3). `homebase://open` bestaat
  alleen om de app naar voren te halen; daar gaat niets geheims doorheen.
- Uitloggen in de app logt alleen de app uit; de browser blijft ingelogd. De app opent de browser nooit vanzelf,
  anders zou hij je na uitloggen meteen weer inloggen.
- Apps ouder dan 1.5.0 en wie kiest voor *Liever hier in het venster inloggen* loggen in het venster in, zoals
  hierboven.
- Code: `src/lib/desktop-login.ts`, `src/app/desktop/login/`, `src/app/login/BrowserLogin.tsx` en in de app
  `desktop/src/browser-login.ts`.

### Inloggen met Microsoft (overstap december 2026, vanaf 1.49.0)

De eigen SSO hierboven gaat per donderdag 17-12-2026 met pensioen (gedeelde regels:
`dtg-data-platform/docs/entra-login-migratie.md`). Tot die datum werken beide routes naast elkaar. Homebase gebruikt
geen Easy Auth maar de Auth.js-provider `microsoft-entra-id`, omdat de desktop-app een eigen code-uitwisseling heeft.

```
homebase /login          → knop "Inloggen met Microsoft" (serveractie loginMicrosoft, met ?next= als terugkeeradres)
login.microsoftonline.com → app-registratie Homebase (92440268-297c-4dff-b6f6-3280bd24e3e1), toewijzing vereist,
                            groep Homebase-Access
homebase /api/auth/callback/microsoft-entra-id
                         → account in app_homebase.users: op entra_oid, anders op e-mail (hoofdletterongevoelig,
                           Roberts twee adressen tellen als één), en het entra_oid wordt opgeslagen
```

- **App-settings:** `AUTH_MICROSOFT_ENTRA_ID_ID` (client-id), `AUTH_MICROSOFT_ENTRA_ID_SECRET` (Key Vault
  `kv-dtg-data-platform`, secret `entra-homebase-client-secret`) en `AUTH_MICROSOFT_ENTRA_ID_ISSUER`
  (`https://login.microsoftonline.com/5323d8ff-1618-481e-ab65-bb393bf89fd5/v2.0`). Zonder ID en issuer staat de knop uit.
- **Redirect-URI's** in de app-registratie: `https://homebase.dashboard-exit.com/api/auth/callback/microsoft-entra-id`
  en dezelfde op `dtg-homebase-weu.azurewebsites.net`.
- **Wie erin mag:** lid van Homebase-Access (Entra controleert dat; de app niet nog eens). Een nieuw account is een
  gewone gebruiker. **Beheerder** word je alleen via `ADMIN_EMAILS`; `ADMIN_GROUP_ID` wordt niet (meer) gebruikt.
- **Melding:** wie via de oude route is ingelogd (en op de inlogpagina) ziet een balk met de knop "Inloggen met
  Microsoft", tot de datum in `OUDE_LOGIN_TOT` (ISO, standaard `2026-12-17`). Code: `src/lib/oude-login.ts`.
- **Einde oude route:** vanaf die datum, 00:00 Nederlandse tijd, weigert Homebase de oude login en tellen lopende oude
  sessies niet meer, ook in de desktop-app. Uitstellen = de instelling verzetten. API-tokens en connectors werken door.
- **Desktop-app:** de browser-login hierboven werkt ook met Microsoft; de app onthoudt via welke route de browser was
  ingelogd (`desktop_login_codes.login_via`). Wie in het venster inlogt, blijft op `login.microsoftonline.com` in het
  venster (IN_APP_HOSTS in `desktop/src/main.ts`).
- **Open paden:** `src/proxy.ts` slaat `api/auth` (dus ook de Entra-callback), `auth/`, `desktop/login`, `api/v1`,
  `api/mcp`, `mcp`, `oauth` en `agenda/` over. De proxy is geen toegangspoort; elke pagina controleert zelf de sessie.

### Bekijk als testgebruiker

Beheer → Testgebruikers: een beheerder maakt een testgebruiker (naam, eventueel beheerder, en lid van teamruimtes),
zonder login of Microsoft-account. Met *Bekijk als* zie je Homebase met precies die rechten; een balk bovenin zegt
"Je bekijkt als …" met *Terug naar mezelf*. Elke wissel staat in het beheerlog, en elke actie die je in die tijd doet
ook, op jouw naam. Code: `src/lib/test-users.ts`, `src/lib/session.ts`.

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

## Feedbackknop

Onderaan de zijbalk staat **Feedback geven** (ook als tool `send_feedback` in de API en MCP). Wat iemand stuurt,
wordt een issue in deze repo, met het label `bug`, `enhancement` of `feedback` (bestaat een label nog niet, dan maakt
de app hem aan). Code: `src/lib/feedback.ts`, `src/lib/github.ts`, `src/components/FeedbackButton.tsx`.

- **Wie het meldde:** het issue noemt de naam van het account van de melder ("Gemeld door"), automatisch en niet
  aan te passen in het formulier. Het e-mailadres staat er niet in: de repo is openbaar. Verder staat er een
  melding-id (`hb-` + de eerste 8 tekens van het id) in; de volledige koppeling staat in `app_homebase.feedback`
  (kolommen `user_id`, `issue_number`). Opzoeken: `select u.name, f.* from app_homebase.feedback f join app_homebase.users u on u.id = f.user_id where f.issue_number = 12;`
- **Context in het issue:** het pad van de pagina (zonder zoekopdracht), de versie van Homebase, web, desktop-app of
  API, en browser en systeem. De tekst van de gebruiker staat als platte tekst in een codeblok: geen links, HTML of
  @-vermeldingen.
- **Grenzen:** titel 3-120 tekens, omschrijving tot 5000, per persoon 5 per uur en 20 per dag (mislukte pogingen
  tellen niet mee).
- **Zonder sleutel** toont het venster dat feedback nog niet aanstaat; de rest van de app merkt er niets van.

### Sleutel maken en zetten

De app gebruikt een **fine-grained personal access token** dat alleen issues mag schrijven, en alleen in deze repo:

1. GitHub → *Settings* → *Developer settings* → *Personal access tokens* → *Fine-grained tokens* → *Generate new
   token*. Naam bijvoorbeeld `homebase-feedback`, *Resource owner* **Dutchtoysgroup** (keurt de organisatie tokens
   goed, dan moet een eigenaar hem eerst goedkeuren), verlooptijd zo lang als de organisatie toestaat (zet een
   herinnering).
2. *Repository access*: **Only select repositories** → `Dutchtoysgroup/homebase`.
3. *Permissions* → *Repository permissions* → **Issues: Read and write**. Verder niets (*Metadata: Read-only* komt
   er vanzelf bij).
4. Zet hem in de app-instellingen van `dtg-homebase-weu` (resourcegroep `EXITNotion-RG`). Geef het token door
   stdin of plak het in de portal (*Instellingen* → *Omgevingsvariabelen*), zodat het niet in je shellgeschiedenis
   belandt:

```bash
read -rs GH_FEEDBACK && az webapp config appsettings set -g EXITNotion-RG -n dtg-homebase-weu \
  --settings GITHUB_FEEDBACK_TOKEN="$GH_FEEDBACK" GITHUB_FEEDBACK_REPO=Dutchtoysgroup/homebase -o none; unset GH_FEEDBACK
```

De app herstart daarna vanzelf. `GITHUB_FEEDBACK_REPO` is niet verplicht (standaard `Dutchtoysgroup/homebase`).
Testen: zijbalk → **Feedback geven**, of `send_feedback` via de MCP. Werkt de sleutel niet meer (ingetrokken of
verlopen), dan zegt het venster dat de koppeling niet werkt; zet dan een nieuwe op dezelfde manier. Lokaal kun je hem
in `.env.local` zetten, maar gebruik daar liever een eigen testrepo (`GITHUB_FEEDBACK_REPO=jouwnaam/test`).
Zonder echte sleutel testen kan ook: `GITHUB_API_URL=http://localhost:<poort>` laat de app een nep-GitHub aanroepen
(alleen voor lokaal; op Azure niet zetten).

Een GitHub App kan ook (issues schrijven op naam van de app in plaats van een persoon), maar vraagt een eigen
installatie en sleutelbeheer; voor een handvol meldingen per week is het token genoeg.

### Mail als feedback is opgelost

Wordt het issue van een melding gesloten als **opgelost** (*Close as completed*, of automatisch door `Fixes #12` in
een commit of pull request), dan krijgt de melder binnen tien minuten een mail uit automation@dutchtoysgroup.com.
Daarin staan de titel van de melding, **wie het oploste** (de auteur van de commit die het issue sloot; is het met de
hand gesloten, dan de laatste commit die naar het issue verwees, en anders wie het sloot) en een **link naar die
commit** en naar het issue. Code: `src/lib/feedback-resolved.ts` (gestart in `src/instrumentation.ts`),
`src/lib/mail.ts` en `resolvedMail` in `src/lib/feedback-format.ts`.

- **Geen mail** bij *Close as not planned* of dubbel, bij een melder wiens account uit staat, en bij issues die al
  meer dan zeven dagen dicht zijn (zo krijgt niemand bij het aanzetten mails over oude meldingen).
- **Eén keer:** de status staat in `app_homebase.feedback.resolved_mail` (`sent`, `skipped`, `failed`, `sending`). Een
  mislukte mail wordt elke ronde opnieuw geprobeerd, hooguit vijf keer; de fout staat in `resolved_mail_error`.
- **Uitzetten** zonder uitrol: app-instelling `FEEDBACK_MAIL_POLL=off`. Zonder mailinstellingen gebeurt er ook niets.

### Herinneringen en overzichtsmail

Elk kwartier, vanaf 8 uur Nederlandse tijd (`src/lib/digest.ts`, gestart in `src/background-jobs.ts`):

- **Herinneringen bij deadlines**: een melding in Homebase de dag vóór en op de dag van een deadline van iemands
  taken. Staat standaard aan; per persoon uit te zetten in Instellingen.
- **Per mail** (standaard uit, per persoon aan te zetten): één herinneringsmail per ochtend, en een dagoverzicht (werkdagen)
  of weekoverzicht (maandag). Alleen als er iets in staat.
- **Eén keer:** wat verstuurd is, staat in `app_homebase.sent_log` (60 dagen bewaard). Mislukt een mail, dan wordt hij
  het volgende kwartier opnieuw geprobeerd.
- **Herinneringen op notities en taken** (scherm Notities & taken, `src/lib/note-reminders.ts`): elke minuut, op het
  moment dat iemand zelf koos (Nederlandse tijd; alleen een dag = 9:00). Een melding in Homebase en de desktop-app, en
  een mail als herinneringen per mail aan staan. Wat al afgevinkt is, of langer dan een etmaal geleden had moeten
  komen, gaat niet meer. Ook deze staan in `sent_log` (sleutel `noterem:<rij>:<moment>`), dus verzetten = opnieuw.
- **Uitzetten** zonder uitrol: app-instelling `REMINDERS_POLL=off` (beide soorten herinneringen).

Mailinstellingen (in de app-instellingen van `dtg-homebase-weu`). Op 30 november 2026 gezet via Graph, met dezelfde
app-registratie als `dtg-data-platform-dashboard-weu` (Data-Platform-PRD-RG), die ook al uit automation@ mailt. Overzetten
zonder de secret in beeld te krijgen:

```bash
SRC="-g Data-Platform-PRD-RG -n dtg-data-platform-dashboard-weu"
T=$(az webapp config appsettings list $SRC --query "[?name=='MS_GRAPH_TENANT_ID'].value|[0]" -o tsv)
C=$(az webapp config appsettings list $SRC --query "[?name=='MS_GRAPH_CLIENT_ID'].value|[0]" -o tsv)
S=$(az webapp config appsettings list $SRC --query "[?name=='MS_GRAPH_CLIENT_SECRET'].value|[0]" -o tsv)
az webapp config appsettings set -g EXITNotion-RG -n dtg-homebase-weu -o none --settings \
  "MAIL_GRAPH_TENANT_ID=$T" "MAIL_GRAPH_CLIENT_ID=$C" "MAIL_GRAPH_CLIENT_SECRET=$S" \
  "MAIL_FROM=automation@dutchtoysgroup.com" "MAIL_FROM_NAME=Homebase"; unset T C S
```

Verloopt die secret, dan moet hij hier ook opnieuw gezet worden. Staat Graph ingesteld, dan gaat het via Graph, anders
via SMTP:

| Instelling | Betekenis |
|---|---|
| `MAIL_GRAPH_TENANT_ID`, `MAIL_GRAPH_CLIENT_ID`, `MAIL_GRAPH_CLIENT_SECRET` | App-registratie in Entra met de toepassingsmachtiging **Mail.Send** (mag versturen uit `MAIL_FROM`) |
| `SMTP_HOST`, `SMTP_PORT` (587), `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` | Of SMTP. Poort 465 gebruikt TLS meteen, andere poorten STARTTLS |
| `MAIL_FROM` | Afzender, standaard `automation@dutchtoysgroup.com` |
| `MAIL_FROM_NAME` | Naam van de afzender, standaard `Homebase` |

Testmail met dezelfde instellingen (bijvoorbeeld lokaal met de waarden in `.env.local`):

```bash
node --env-file-if-exists=.env.local --experimental-strip-types scripts/test-mail.ts sdijk@dutchtoysgroup.com
```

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
**bestaande** geheimen over, anders wordt iedereen uitgelogd (`AUTH_SECRET`), breekt het inloggen
(`ADMIN_SSO_SECRET`), staat de feedbackknop weer uit (`GITHUB_FEEDBACK_TOKEN`) of stoppen de mails over opgeloste
feedback (`MAIL_GRAPH_*`):

```bash
AUTH=$(az webapp config appsettings list -g EXITNotion-RG -n dtg-homebase-weu --query "[?name=='AUTH_SECRET'].value" -o tsv)
SSO=$(az webapp config appsettings list -g EXITNotion-RG -n dtg-homebase-weu --query "[?name=='ADMIN_SSO_SECRET'].value" -o tsv)
PLAT=$(az webapp config appsettings list -g EXITNotion-RG -n dtg-homebase-weu --query "[?name=='PLATFORM_SECRET'].value" -o tsv)
GHF=$(az webapp config appsettings list -g EXITNotion-RG -n dtg-homebase-weu --query "[?name=='GITHUB_FEEDBACK_TOKEN'].value" -o tsv)
MGT=$(az webapp config appsettings list -g EXITNotion-RG -n dtg-homebase-weu --query "[?name=='MAIL_GRAPH_TENANT_ID'].value" -o tsv)
MGC=$(az webapp config appsettings list -g EXITNotion-RG -n dtg-homebase-weu --query "[?name=='MAIL_GRAPH_CLIENT_ID'].value" -o tsv)
MGS=$(az webapp config appsettings list -g EXITNotion-RG -n dtg-homebase-weu --query "[?name=='MAIL_GRAPH_CLIENT_SECRET'].value" -o tsv)
az deployment group create -g EXITNotion-RG --template-file infra/main.bicep \
  --parameters authSecret="$AUTH" adminSsoSecret="$SSO" platformSecret="$PLAT" githubFeedbackToken="$GHF" \
  mailGraphTenantId="$MGT" mailGraphClientId="$MGC" mailGraphClientSecret="$MGS" adminEmails="sdijk@dutchtoysgroup.com" assignStorageRole=false \
  alertEmail="<adres van de beheerder>"
```

`assignStorageRole=false`: met alleen **Contributor** op EXITNotion-RG mag je geen rollen toekennen. De rol
voor de uploads staat daarom los (zie hieronder). Het domein en het certificaat zijn met de hand gekoppeld en
staan niet in de Bicep; een nieuwe run laat ze staan.

## Monitoring en meldingen (R2)

De Bicep maakt naast de app ook:

- **Application Insights** (`dtg-homebase-weu-ai`, met Log Analytics `dtg-homebase-weu-logs`, 30 dagen bewaard). De
  app meet zichzelf via de agent van App Service (`ApplicationInsightsAgent_EXTENSION_VERSION=~3`): verzoeken,
  fouten, trage pagina's en databaseaanroepen, zonder code in de app.
- **Een beschikbaarheidstest** die elke 5 minuten vanuit Amsterdam, Dublin en Parijs `/api/health` opvraagt. Die
  route geeft 200 als de server draait én de database antwoordt, anders 503. App Service gebruikt dezelfde route
  als health check.
- **Twee meldingen per mail** (alleen als `alertEmail` gezet is): *onbereikbaar* (minstens twee plekken falen binnen
  5 minuten) en *serverfouten* (meer dan 10 keer een 5xx in 5 minuten).

Na het uitrollen: in de Azure-portal bij `dtg-homebase-weu-ai` › *Beschikbaarheid* zie je de test; bij *Fouten* en
*Prestaties* de rest. Test de melding eenmalig door de app 10 minuten te stoppen (`az webapp stop`), in een rustig
moment.

## Pushmeldingen (R23)

Pushmeldingen naar telefoon en browser werken zonder extra instelling: bij de eerste keer maakt Homebase een
sleutelpaar (VAPID) en bewaart het in de database (`app_settings`, sleutel `vapid`). Wil je de sleutels liever in
Azure beheren, zet dan `VAPID_PUBLIC_KEY` en `VAPID_PRIVATE_KEY` (maak ze met `npx web-push generate-vapid-keys`) en
eventueel `VAPID_SUBJECT` (een mailadres). Andere sleutels maken bestaande abonnementen ongeldig; iedereen zet push
dan opnieuw aan in Instellingen. De server stuurt alleen naar `fcm.googleapis.com`, `*.push.apple.com`,
`updates.push.services.mozilla.com` en `*.notify.windows.com`.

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
