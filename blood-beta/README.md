# Homebase Blood voor Windows en web

De bèta gebruikt de bestaande online werkplek. Wie een bord of notitie bewerkt, ziet de
wijziging ook in de gewone Homebase. De [Mac-versie](../desktop-blood/) blijft apart beschikbaar.

## Windows x64

De handmatige workflow **Homebase Blood Windows** maakt een installatiebestand voor de
huidige gebruiker en een draagbare zip. Pak de zip helemaal uit voor het starten.
Windows 10 (1809 of hoger) of Windows 11 met
[Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)
is nodig. Het eigen profiel staat in `%LOCALAPPDATA%\Homebase Blood\WebView2`. Log in binnen het venster.

Blood bouwt het uitvoerbare bestand, kiest de routes en berekent de zoom. De Win32-koppeling in
`windows/host.cpp` maakt het venster en de menu’s. De WebView2-loader zit in de app.
Ctrl+1 tot en met Ctrl+6 openen de zes vaste onderdelen. Bij minimaliseren vraagt de app
Edge om het geheugenverbruik te verlagen. De gewone desktopmeldingen, globale sneltoets,
menubalktimer en automatische Electron-updates zitten niet in deze bèta.

De CI ondertekent het programma, de installatie en de deïnstallatie met Authenticode en
een tijdstempel. Het eigen bètacertificaat heeft geen publiek vertrouwde uitgever.
Windows kan daarom een waarschuwing tonen. Controleer het bestand onafhankelijk met
`gh attestation verify <bestand> --repo Dutchtoysgroup/homebase`.
De privésleutel blijft in de GitHub-omgeving `blood-windows-signing` voor `main`.
De build installeert geen vertrouwde certificaten.

Voor lokaal bouwen zijn Node 22, PowerShell 7, de Windows SDK, Visual Studio C++ Build Tools
en LLVM nodig. Voer vanuit de hoofdmap `npm ci` uit en daarna
`./blood-beta/windows/build.ps1` en `./blood-beta/windows/package.ps1`.
De lokale build zonder GitHub-sleutel is ongetekend. De CI test installatie, starten,
zoom, minimaliseren, herstellen en verwijderen op een Windows-runner.

## Web

[Open de bèta](https://homebase.dashboard-exit.com/blood) in een browser. Het adres
`/blood` heeft een eigen rood icoon en manifest en deelt de browsersessie met Homebase.
Aanmelden gebeurt in het hoofdvenster. Daarna opent de werkplek binnen dezelfde herkomst,
met een aparte balk voor navigatie en zoom. De pijl rechtsboven opent de huidige pagina
in de gewone web-app. Bij herladen van het hele tabblad begin je weer in Mijn werk.

De aanmeldpagina gebruikt geen JavaScript-framework. De werkplek start direct in het
eigen venster en opent menuopties via de bestaande router. De Blood-module voor
WebAssembly levert de zes menupaden en de zoomstappen. Zonder de module blijft de
werkplek bereikbaar. De gewone Microsoft-aanmelding gebruikt Auth.js en de bestaande
sessie. Gebruikersgegevens worden niet in de vaste sjablonen bewaard.

### Bouwen en controleren

De broncode in `pages.blood` en `../desktop-blood/zoom.blood` is gedeeld met Windows.
De geoptimaliseerde module en pictogrammen staan in `public/blood/`. Voor de gewone
webrelease volstaat `npm ci` en `npm run build`. Het script `scripts/build-blood.tsx`
maakt de vaste aanmeldpagina’s en werkbalk, berekent de hashes voor het inhoudsbeleid
(CSP) en neemt de integriteitscontrole van WebAssembly op. Bij lokaal doorwerken
aan deze sjablonen of teksten ververst `npm run blood:ui` de uitvoer.

Bouw de module opnieuw na wijzigingen aan Blood-code of pictogrammen. Gebruik
[Blood 0.0.30](https://github.com/anomalyco/blood/releases/tag/v0.0.30), Node 22 en
`wasm-ld` (Zig 0.15.2) op het zoekpad. Binaryen is alleen nodig voor deze stap.

```sh
npm ci
npm ci --prefix blood-beta/web --ignore-scripts
node --import tsx blood-beta/prepare.mjs
npm run blood:ui
bash blood-beta/web/package.sh
```

Neem de wijzigingen in `public/blood/` mee in de commit. De handmatige workflow
**Homebase Blood Web** bouwt de bestanden op `main` opnieuw met gecontroleerde
compilers, vergelijkt ze met de repository en ondertekent de herkomst van de module,
de sjablonen en het verificatiearchief. [Controleer de herkomst](web/VERIFICATIE.md).

### Prestaties

`npm run test:snelheid` controleert de uitgepakte bestanden, grote borden en notities.
De test voor Blood meet daarnaast drie keer de eerste weergave, het netwerkverkeer
en de JavaScript-heap na garbage collection, met en zonder sessie. De menutest
controleert dat de werkplek open blijft. De uitkomst staat in `blood.json` naast
`meting.json`. Gebruik hiervoor alleen een aparte lokale testdatabase. Het
[testscript](../scripts/snelheid/run.sh) vult die database opnieuw.

In de productiebuild maakt Next vooraf Brotli-kopieën van statische scripts en CSS.
Browsers zonder Brotli behouden de bestaande levering. De controle in
`scripts/check-package.sh` start het Azure-pakket op een tijdelijke lokale poort en
vergelijkt elke gedecodeerde bundel met het origineel.
