# Homebase in Rust (Tauri), testversie

Een tweede desktop-app naast de Electron-app in `desktop/`, gebouwd met [Tauri 2](https://tauri.app) in Rust. Hij
laadt net als die app de live web-app (https://homebase.dashboard-exit.com) in een eigen venster, maar gebruikt de
webview van het systeem (WebKit op macOS, WebView2 op Windows) in plaats van een meegeleverde Chromium. Daardoor is
de DMG ongeveer 6 MB in plaats van ruim 100 MB, en gebruikt hij minder geheugen.

**Status: om te testen.** Deze app gaat niet mee met elke versie (geen workflow, geen release). De Electron-app in
`desktop/` blijft de echte app; de afspraken in `AGENTS.md` gelden alleen daarvoor.

## Wat werkt

| Onderdeel | Bestand |
|---|---|
| Venster, menu, links naar buiten, downloads, commando's | `src-tauri/src/lib.rs` |
| `window.homebaseDesktop` en venster slepen op macOS | `src-tauri/src/bridge.js` |
| Inloggen via de gewone browser (PKCE, poort op 127.0.0.1) | `src-tauri/src/login.rs` |
| Systeemmeldingen, teller op het Dock / de taakbalk | `src-tauri/src/meldingen.rs` |
| Menubalk- en systeemvak-icoon | `src-tauri/src/tray.rs` |
| Scherm zonder verbinding | `web/index.html` |
| Welke pagina's de commando's mogen gebruiken | `src-tauri/capabilities/` |

- De web-app herkent de app aan dezelfde user-agent (`HomebaseDesktop/<versie> (darwin|win32)`, met `HomebaseRust`
  ervoor). De versie komt uit `desktop/package.json`, dus hij loopt vanzelf gelijk.
- Eigen app-id (`com.dutchtoysgroup.homebase.rust`) en naam (*Homebase Rust*): hij draait naast de gewone app, met
  een eigen cookie-opslag. Je logt er dus apart in.
- Sluiten verbergt het venster (meldingen blijven komen); stoppen via het menu of het icoon.

## Wat (nog) niet meedoet

- **Automatische updates.** De web-app kan een balk "oude versie" tonen; *Bijwerken* doet hier niets. Nieuwe
  versie: opnieuw bouwen.
- **`homebase://`** wordt bewust niet geregistreerd, anders pakt deze app hem af van de gewone app. Na inloggen in
  de browser kom je dus niet met één klik terug; de app komt zelf naar voren.
- **Op een systeemmelding klikken** haalt Homebase naar voren maar opent de pagina niet (de meldingen staan wel in
  het menubalk-icoon).
- **Signeren.** De build is niet gesigneerd: macOS vraagt de eerste keer om toestemming (rechtsklik → *Open*).
- Inloggen *in het venster* via Microsoft kan zich anders gedragen dan in Electron; inloggen via de browser is de
  bedoelde route.

## Bouwen en testen

Eenmalig Rust installeren (https://rustup.rs) en `npm install` in deze map.

```bash
npm start                    # debug-build tegen productie
npm run dev                  # tegen http://localhost:3100
npm run build:mac            # src-tauri/target/universal-apple-darwin/release/bundle/dmg/
npm run build:win            # op Windows: NSIS-installer
HOMEBASE_SMOKE=1 src-tauri/target/debug/homebase-rust   # rooktest: laadt, controleert brug en user-agent, sluit af
```
