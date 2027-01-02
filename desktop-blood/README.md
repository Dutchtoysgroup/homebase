# Homebase Blood voor macOS

De Mac-app van Homebase, voor Apple Silicon vanaf macOS 15. De opvolger van de Electron-app in `desktop/`, met een
rood icoon en een eigen bundle-ID. De app opent dezelfde online werkplek.

Blood beheert het venster, de menu’s, navigatieregels en zoom. De Objective-C-koppeling doet de rest:

- `bridge.m`: het venster, WebKit, meldingen, het menubalk-icoon met de focus-timer, de globale sneltoets en extra vensters;
- `login.m`: inloggen via de gewone browser (`src/lib/desktop-login.ts`);
- `update.m`: automatische updates uit `Homebase-Blood.json` in de nieuwste release. Alleen een nieuwere versie met het
  juiste controlegetal en onze handtekening wordt geïnstalleerd;
- `bridge.ts`: geeft de pagina `window.homebaseDesktop`, met dezelfde functies als de Electron-app. Windows gebruikt hem ook.

## Bouwen

Gebruik [Blood 0.0.30](https://github.com/anomalyco/blood/releases/tag/v0.0.30) voor macOS arm64
op het zoekpad, de Xcode Command Line Tools en Node 22. Voer vanuit de hoofdmap eenmaal
`npm ci` uit voor de vertalingen en de omzetting van het bestaande SVG-icoon.

```sh
cd desktop-blood
./build.sh
HOMEBASE_SMOKE=1 'out/Homebase Blood.app/Contents/MacOS/HomebaseBlood'
```

De build controleert de Blood-code en maakt een lokaal ondertekende app, zip en DMG in
`out/`. De rooktest opent de live site zonder in te loggen, controleert het venster en de
zoomacties en sluit de app. De lokale testbuild heeft een ad-hoc-handtekening.

De workflow **Desktop** roept bij elke nieuwe versie **Homebase Blood macOS** aan. Die gebruikt op `main` het Developer ID
in de bestaande GitHub-secrets. Hij ondertekent en notariseert de app en de schijfkopie,
hecht beide tickets aan en controleert ze met Gatekeeper. De zip bevat dezelfde app.
De workflow attesteert de herkomst van de twee pakketten. Controleer een download met
`gh attestation verify <bestand> --repo Dutchtoysgroup/homebase`.

Het bijwerken lokaal testen kan met `HOMEBASE_UPDATE_BASE=http://localhost:<poort>`: een map met
`latest/download/Homebase-Blood.json` en `download/v<versie>/Homebase-Blood-macOS-arm64.zip`.
