# Homebase Blood voor macOS

Experimentele Mac-app voor Apple Silicon vanaf macOS 15. Het rode icoon en de eigen
bundle-ID houden de app en de inlogsessie gescheiden van de gewone Homebase-app.
De app opent dezelfde online werkplek. Wijzigingen daarin zijn dus ook zichtbaar in de andere apps.

Blood beheert het venster, de menu’s, navigatieregels en zoom. De Objective-C-koppeling in
`bridge.m` verwerkt callbacks van AppKit en WebKit, waaronder het kiezen van bestanden en downloads.
De werkplek loopt door achter de standaard vensterknoppen. Sleep naast die knoppen om het
venster te verplaatsen. WebKit geeft zijn eigen productnaam en versie door aan Homebase,
zodat de app de downloadlink weglaat zonder de Electron-updater of browserlogin te activeren.
Inloggen gaat in het venster. Deze versie gebruikt geen Electron en heeft geen automatische
desktopupdates, globale sneltoets, menubalktimer of native meldingen.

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

De handmatige workflow **Homebase Blood macOS** gebruikt op `main` het Developer ID
in de bestaande GitHub-secrets. Hij ondertekent en notariseert de app en de schijfkopie,
hecht beide tickets aan en controleert ze met Gatekeeper. De zip bevat dezelfde app.
De workflow attesteert de herkomst van de twee pakketten. Controleer een download met
`gh attestation verify <bestand> --repo Dutchtoysgroup/homebase`.
Deze bèta staat los van de gewone web- en desktopreleases.
