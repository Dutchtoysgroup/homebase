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

`prepare.mjs` combineert de Blood-code voor het menu met de navigatiecode van de Mac-app
en bouwt die voor Windows of WebAssembly. De webbuild staat in `public/blood/`, zodat
de normale webrelease geen extra compiler hoeft te installeren. Na wijzigingen aan de
Blood-code of het icoon bouw je de bestanden opnieuw vanuit de hoofdmap met
[Blood 0.0.30](https://github.com/anomalyco/blood/releases/tag/v0.0.30) en `wasm-ld` op het zoekpad.

```sh
npm ci
node --import tsx blood-beta/prepare.mjs
```

Neem de gegenereerde bestanden mee in de commit. De Homebase-tests laden de geleverde
WebAssembly-module en controleren de routes en het zoombereik.
