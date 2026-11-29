@AGENTS.md

## Kort voor Claude

- **De Windows- en macOS-app gaan altijd mee met de web-versie.** Elke gebruikersgerichte wijziging: eerst
  `npm run release -- patch` (of `minor`), dan committen en pushen. Raakt de wijziging de app-schil (inlogdomeinen,
  downloads, `window.homebaseDesktop`, sneltoetsen, rechten), pas dan ook `desktop/src` aan. Details in AGENTS.md.
- Na de push: kijk of de workflows **Uitrollen** en **Desktop** groen zijn en of release `vX.Y.Z` de vijf bestanden
  heeft (`Homebase-macOS.dmg`, `Homebase-macOS.zip`, `latest-mac.yml`, `Homebase-Windows-Setup.exe`, `latest.yml`).
