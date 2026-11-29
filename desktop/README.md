# Homebase voor macOS en Windows

Een Electron-app die de live web-app (https://homebase.dashboard-exit.com) in een eigen venster laadt, met een
Nederlands menu, meldingen, een offline-scherm en automatische updates. Downloaden:
https://homebase.dashboard-exit.com/download (of de nieuwste
[GitHub Release](https://github.com/Dutchtoysgroup/homebase/releases/latest)).

**Versie:** altijd gelijk aan de web-app. Zie `AGENTS.md` in de hoofdmap: elke gebruikersgerichte web-wijziging
verhoogt met `npm run release` beide versies, en de workflow **Desktop** brengt de apps uit.

## Hoe het werkt

| Onderdeel | Bestand |
|---|---|
| Venster, menu, links, rechten, updates | `src/main.ts` |
| Brug naar de web-app (`window.homebaseDesktop`) | `src/preload.ts` |
| Scherm zonder verbinding | `src/offline.html` |
| Bouwen, signeren, bestandsnamen, update-feed | `electron-builder.yml` |
| Icoon (bron en 1024px PNG) | `build/icon.svg`, `build/icon.png` |

- **Inloggen** gaat net als in de browser via admin.dashboard-exit.com; die domeinen blijven in de app
  (`IN_APP_HOSTS`). Andere links openen in de standaardbrowser.
- **Herkenning:** de user-agent eindigt op `HomebaseDesktop/<versie> (<platform>)`. De web-app zet daarmee
  `html[data-desktop]` (ruimte voor de verkeerslichten op macOS, geen downloadknop in de app) en vergelijkt de versie
  met de nieuwste release (`/api/desktop/latest`).
- **Updates:** electron-updater kijkt bij het starten en daarna elke vier uur in de nieuwste GitHub Release
  (`latest-mac.yml`, `latest.yml`), downloadt op de achtergrond en installeert bij afsluiten. De web-app krijgt de
  status via `homebaseDesktop.onUpdate` en toont *Nu herstarten*. Op macOS werkt dit alleen met een gesigneerde app.
- **Oude versie:** de banner in de web-app (`src/components/DesktopUpdate.tsx`) verschijnt zodra de app ouder is
  dan de nieuwste release; apps zonder brug krijgen een link naar de downloadpagina.

## Lokaal

```bash
npm install
npm run dev     # laadt http://localhost:3100
npm start       # laadt productie
HOMEBASE_SMOKE=1 npx electron .   # rooktest, na npm run build
```

`HOMEBASE_URL` laadt een ander adres.

## Uitbrengen

Gaat vanzelf via `.github/workflows/desktop.yml` bij een nieuwe versie op `main` (of met de hand via *Run workflow*):

1. maakt een draft-release `vX.Y.Z`;
2. bouwt op macOS (universeel: Apple silicon en Intel) en Windows (x64) en uploadt de bestanden;
3. publiceert de release pas als alle vijf bestanden er zijn.

Signeren en notariseren op macOS gebruikt de repo-secrets `CSC_LINK` (base64 van `Certificaten.p12`, Developer ID
Application: Sven Dijk, team VAM683M962), `CSC_KEY_PASSWORD`, `APPLE_API_KEY_P8`, `APPLE_API_KEY_ID` en
`APPLE_API_ISSUER`. Ontbreekt er één, dan faalt de macOS-build en blijft de release een draft (een ongesigneerde
Mac-app kan zichzelf niet bijwerken). Zet de secrets en start **Desktop** opnieuw via *Run workflow*.

De Windows-installer is niet gesigneerd: Windows SmartScreen toont bij de eerste installatie *Meer info → Toch
uitvoeren*. Updates daarna gaan vanzelf.
