# Homebase Blood voor Windows

De Windows-app van Homebase, de opvolger van de Electron-app in `desktop/`. De app opent dezelfde online werkplek.
De [Mac-versie](../desktop-blood/) heeft dezelfde functies en deelt `bridge.ts`, de teksten en de zoomstappen.

De workflow **Desktop** roept bij elke nieuwe versie **Homebase Blood Windows** aan. Die maakt een installatiebestand voor de
huidige gebruiker en een draagbare zip. Pak de zip helemaal uit voor het starten.
Windows 10 (1809 of hoger) of Windows 11 met
[Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)
is nodig. Het eigen profiel staat in `%LOCALAPPDATA%\Homebase Blood\WebView2`.

Blood bouwt het uitvoerbare bestand, kiest de routes en berekent de zoom. De Win32-koppeling in
`windows/host.cpp` maakt het venster en de menu’s. De WebView2-loader zit in de app.
Ctrl+1 tot en met Ctrl+6 openen de zes vaste onderdelen. Bij minimaliseren vraagt de app
Edge om het geheugenverbruik te verlagen. `host.cpp` doet ook de meldingen, het icoon in het systeemvak
met de focus-timer en de globale sneltoets, `login.cpp` het inloggen via de browser en `update.cpp` de
automatische updates (controlegetal uit `Homebase-Blood.json` en ons eigen certificaat).

De CI ondertekent het programma, de installatie en de deïnstallatie met Authenticode en
een tijdstempel. Het eigen certificaat heeft geen publiek vertrouwde uitgever.
Windows kan daarom een waarschuwing tonen. Controleer het bestand onafhankelijk met
`gh attestation verify <bestand> --repo Dutchtoysgroup/homebase`.
De privésleutel blijft in de GitHub-omgeving `blood-windows-signing` voor `main`.
De build installeert geen vertrouwde certificaten.

Voor lokaal bouwen zijn Node 22, PowerShell 7, de Windows SDK, Visual Studio C++ Build Tools
en LLVM nodig. Voer vanuit de hoofdmap `npm ci` uit en daarna
`./blood-beta/windows/build.ps1` en `./blood-beta/windows/package.ps1`.
De lokale build zonder GitHub-sleutel is ongetekend. De CI test installatie, starten,
zoom, minimaliseren, herstellen en verwijderen op een Windows-runner.
