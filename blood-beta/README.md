# Homebase Blood voor Windows en web

De bèta gebruikt de bestaande online werkplek. Wie een bord of notitie bewerkt, ziet de
wijziging ook in de gewone Homebase. De [Mac-versie](../desktop-blood/) blijft apart beschikbaar.

## Windows x64

De handmatige workflow **Homebase Blood Windows** maakt een installatiebestand voor de
huidige gebruiker en een draagbare zip. Pak de zip helemaal uit voor het starten.
Windows 10 (1809 of hoger) of Windows 11 met .NET Framework 4.8 en
[Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)
is nodig. De app is niet ondertekend en is geen onderdeel van de automatische Electron-updates.
Het eigen profiel staat in `%LOCALAPPDATA%\Homebase Blood\WebView2`. Log in binnen het venster.

De beheerde Windows-koppeling in `windows/Homebase.cs` maakt het venster en de menu’s.
De native Blood-bibliotheek kiest routes, bepaalt welke adressen in het venster mogen
openen en berekent de zoom. Ctrl+1 tot en met Ctrl+6 openen de zes vaste onderdelen.
De gewone desktopmeldingen, globale sneltoets en menubalktimer zitten niet in deze bèta.

Voor lokaal bouwen zijn Node 22, PowerShell 7, de Windows SDK, Visual Studio C++ Build Tools,
Clang, LLD en Inno Setup 6 nodig. Voer in de hoofdmap `npm ci` uit en daarna
`./blood-beta/windows/build.ps1`. Dit script controleert de downloads van Blood en
WebView2 en bouwt beide bestanden in `blood-beta/out/`. De CI installeert de app en
test de koppeling, de zoom en het laden van de live site zonder in te loggen.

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
