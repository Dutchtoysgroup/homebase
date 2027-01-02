# Homebase voor macOS en Windows (oude Electron-app)

> De opvolger is Homebase Blood: [macOS](../desktop-blood/README.md) en [Windows](../blood-beta/README.md). Deze app gaat
> nog mee tot iedereen over is, maar wordt daarna niet meer ondersteund.

Een Electron-app die de live web-app (https://homebase.dashboard-exit.com) in een eigen venster laadt, met een
Nederlands menu, meldingen, een offline-scherm en automatische updates. De bestanden staan
in de nieuwste [GitHub Release](https://github.com/Dutchtoysgroup/homebase/releases/latest); de downloadpagina biedt Blood aan.

**Versie:** altijd gelijk aan de web-app. Zie `AGENTS.md` in de hoofdmap: elke gebruikersgerichte web-wijziging
verhoogt met `npm run release` beide versies, en de workflow **Desktop** brengt de apps uit.

## Hoe het werkt

| Onderdeel | Bestand |
|---|---|
| Venster, menu, links, rechten, updates | `src/main.ts` |
| Brug naar de web-app (`window.homebaseDesktop`) | `src/preload.ts` |
| Systeemmeldingen, teller op Dock/taakbalk | `src/meldingen.ts` |
| Menubalk- en systeemvak-icoon | `src/tray.ts` (iconen in `resources/`, bron `build/tray.svg`) |
| Inloggen via de gewone browser | `src/browser-login.ts` |
| Scherm zonder verbinding | `src/offline.html` |
| Bouwen, signeren, bestandsnamen, update-feed | `electron-builder.yml` |
| Icoon (bron en 1024px PNG) | `build/icon.svg`, `build/icon.png` |

- **Inloggen** gaat vanaf 1.5.0 via de gewone browser, waar je meestal al bent ingelogd. Het inlogscherm in de app
  toont *Inloggen in je browser* (`homebaseDesktop.loginInBrowser()`). De app maakt een PKCE-verifier en een state,
  luistert op `127.0.0.1` op een willekeurige poort en opent `/desktop/login` in de browser. Daar log je in zoals
  altijd; de browser komt terug op `http://127.0.0.1:<poort>/homebase-login?code=…&state=…`, de app wisselt de code
  in het eigen venster in (POST `/desktop/login/inwisselen` met de verifier) en krijgt zo de inlogcookie. De browser
  toont daarna *Je bent ingelogd in de Homebase-app*, met (in de geïnstalleerde app) een knop `homebase://open` die
  de app naar voren haalt; op Windows probeert de pagina dat meteen. Uitloggen in de app logt alleen de app uit.
  Uitleg en veiligheid: `docs/azure-setup.md` (*Inloggen in de desktop-app*) en `src/lib/desktop-login.ts`.
- **In het venster inloggen** kan nog steeds (*Liever hier in het venster inloggen*, en in apps ouder dan 1.5.0).
  Dat gaat via het platformdashboard of Microsoft; die domeinen blijven in de app (`IN_APP_HOSTS`). Andere links openen in de
  standaardbrowser.
- **homebase://** registreert alleen de geïnstalleerde app (macOS via `protocols` in `electron-builder.yml`,
  Windows bij het starten met `app.setAsDefaultProtocolClient`). Het haalt alleen het venster naar voren. De
  ontwikkel-app registreert het niet; het inloggen via de browser werkt daar wel, zonder de knop naar de app.
- **Herkenning:** de user-agent eindigt op `HomebaseDesktop/<versie> (<platform>)`. De web-app zet daarmee
  `html[data-desktop]` (ruimte voor de verkeerslichten op macOS, geen downloadknop in de app) en vergelijkt de versie
  met de nieuwste release (`/api/desktop/latest`).
- **Updates:** electron-updater kijkt bij het starten en daarna elke vier uur in de nieuwste GitHub Release
  (`latest-mac.yml`, `latest.yml`), downloadt op de achtergrond en installeert bij afsluiten. De web-app krijgt de
  status via `homebaseDesktop.onUpdate` en toont *Nu herstarten*. Op macOS werkt dit alleen met een gesigneerde app.
- **Meldingen:** de app vraagt elke 45 seconden (en bij focus, na de slaapstand en na inloggen)
  `/api/desktop/notifications` op, met de inlogcookie van het venster. Een nieuwe, ongelezen melding wordt een
  systeemmelding (niet als je net in het venster werkt); klikken opent de pagina en markeert hem als gelezen. Welke
  meldingen al getoond zijn staat in `meldingen.json` in de app-map: nooit dubbel, en na inloggen geen stapel oude.
  Het aantal ongelezen staat op het Dock-icoon (macOS) of als rode stip op de taakbalk (Windows). De web-app houdt
  het belletje gelijk via `homebaseDesktop.refreshNotifications()` en `onNotifications()` (vanaf 1.1.0; oudere apps
  hebben die niet en de web-app slaat ze dan over).
- **Menubalk (macOS) en systeemvak (Windows):** aantal ongelezen, de laatste vijf ongelezen meldingen, Alles gelezen,
  Overzicht, Mijn taken, Zoeken, Nieuwe pagina (in je privé-ruimte, via `/api/desktop/new-page`), Homebase openen,
  Controleren op updates… en Stop. Op Windows stuurt sluiten het venster naar het systeemvak, zodat meldingen blijven
  komen; stoppen gaat via het icoon. Het macOS-icoon is een template (zwart op transparant); nieuwe PNG's maken uit
  `build/tray.svg` kan met `sharp` (18 en 36 px, `trayTemplate.png` en `trayTemplate@2x.png`).
- **Focus-timer (vanaf 1.33.0, `src/focus.ts`, rekenwerk in `src/focus-view.ts`):** loopt er een focus, dan staat de
  resterende tijd op macOS als tekst naast het menubalk-icoon (zoals TickTick) en op Windows als voortgangsbalk op de
  taakbalkknop en in de tooltip van het systeemvak-icoon. Bovenaan het menu van het icoon: de focus met Pauzeren of
  Doorgaan, Stoppen (of Pauze overslaan) en Naar Focus. De web-app geeft de stand door met
  `homebaseDesktop.setFocus()` (tijden op de klok van deze computer; de app telt zelf door, ook met het venster dicht);
  knoppen gaan terug via `onFocusCommand()`. Uit te zetten in de focusinstellingen ("Timer in de menubalk").
  Loopt een focus of pauze af terwijl er geen venster open is (macOS: venster dicht, Homebase in de menubalk), dan
  geeft de app zelf één systeemmelding ("Focus klaar" of "Pauze voorbij", `endNotice` in `src/focus-view.ts`), als
  meldingen aan staan in de focusinstellingen. Met een venster doet de web-app dat. Afronden gebeurt bij het openen.
- **Oude versie:** de banner in de web-app (`src/components/DesktopUpdate.tsx`) verschijnt zodra de app ouder is
  dan de nieuwste release; apps zonder brug krijgen een link naar de downloadpagina.

## Lokaal

```bash
npm install
npm run dev     # laadt http://localhost:3100
npm start       # laadt productie
HOMEBASE_SMOKE=1 npx electron .   # rooktest, na npm run build
```

`HOMEBASE_URL` laadt een ander adres. Niet-ingepakt gebruikt de app een eigen map (`Homebase (ontwikkeling)`), zodat
hij naast een geïnstalleerde Homebase kan draaien, en schrijft hij meldingen en de stand van de menubalk naar de
terminal. Let op: macOS laat de ongesigneerde ontwikkel-Electron vaak geen systeemmeldingen tonen
(`UNErrorDomain fout 1`); de gesigneerde app vraagt daar gewoon toestemming voor.

## Uitbrengen

Gaat vanzelf via `.github/workflows/desktop.yml` bij een nieuwe versie op `main` (of met de hand via *Run workflow*):

1. maakt een draft-release `vX.Y.Z`;
2. bouwt op macOS (universeel: Apple silicon en Intel) en Windows (x64) en uploadt de bestanden;
3. publiceert de release pas als alle vijf bestanden er zijn.

Signeren en notariseren op macOS gebruikt de repo-secrets `CSC_LINK` (base64 van `Certificaten.p12`, Developer ID
Application), `CSC_KEY_PASSWORD`, `APPLE_API_KEY_P8`, `APPLE_API_KEY_ID` en
`APPLE_API_ISSUER`. Ontbreekt er één, dan faalt de macOS-build en blijft de release een draft (een ongesigneerde
Mac-app kan zichzelf niet bijwerken). Zet de secrets en start **Desktop** opnieuw via *Run workflow*.

De Windows-installer is niet gesigneerd: Windows SmartScreen toont bij de eerste installatie *Meer info → Toch
uitvoeren*. Updates daarna gaan vanzelf.
