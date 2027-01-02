@AGENTS.md

## Kort voor Claude

- **De Windows- en macOS-app gaan altijd mee met de web-versie.** Elke gebruikersgerichte wijziging: eerst
  `npm run release -- patch` (of `minor`), dan committen en pushen. Raakt de wijziging de app-schil (inlogdomeinen,
  downloads, `window.homebaseDesktop`, sneltoetsen, rechten), pas dan ook `desktop-blood/`, `blood-beta/windows/`
  en `desktop/src` aan. Details in AGENTS.md.
- Na de push: kijk of de workflows **Uitrollen** en **Desktop** groen zijn en of release `vX.Y.Z` deze bestanden
  heeft (`Homebase-macOS.dmg`, `Homebase-macOS.zip`, `latest-mac.yml`, `Homebase-Windows-Setup.exe`, `latest.yml`,
  `Homebase-Blood-macOS-arm64.dmg`, `Homebase-Blood-macOS-arm64.zip`, `Homebase-Blood-Windows-x64-Setup.exe`,
  `Homebase-Blood.json`).
