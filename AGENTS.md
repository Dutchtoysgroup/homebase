# Homebase: werkafspraken voor wie (of wat) hier code schrijft

Homebase is de werkplek van EXIT Toys voor plannen, notuleren en ideeën uitwerken. Er zijn vier vormen, en ze horen
altijd bij elkaar:

| Vorm | Waar | Bijgewerkt door |
|---|---|---|
| Web-app (Next.js) | `src/`, live op https://homebase.dashboard-exit.com | workflow **Uitrollen** bij elke push naar `main` |
| Homebase Blood voor macOS | `desktop-blood/` | workflow **Desktop** bij elke nieuwe versie, daarna automatische update |
| Homebase Blood voor Windows | `blood-beta/windows/` | idem |
| Electron-app (oud, macOS en Windows) | `desktop/` | idem, tot iedereen over is op Blood |

Lees ook `README.md` (lokaal starten, opbouw) en `docs/azure-setup.md` (Azure, inloggen, API en MCP).

## Harde regel: de desktop-apps gaan altijd mee met de web-versie

Een wijziging aan de web-versie is pas af als de desktop-apps dezelfde versie krijgen. Concreet:

1. **Elke gebruikersgerichte wijziging aan de web-app verhoogt de versie**, met `npm run release -- patch` (bugfix
   of kleine verbetering, de standaard) of `npm run release -- minor` (nieuwe functie). `major` alleen op verzoek.
   Dat script zet `package.json`, `desktop/package.json` (plus beide lockfiles) en de Blood-apps op dezelfde versie. Pas de versie
   nooit in één van de twee met de hand aan: de Controle-workflow faalt als ze verschillen.
2. Commit en push naar `main`. Dan gebeurt de rest vanzelf:
   - **Uitrollen** zet de web-app op Azure;
   - **Desktop** bouwt Homebase Blood en de Electron-apps, en zet ze in GitHub Release `vX.Y.Z`. Blood leest
     `Homebase-Blood.json` uit de nieuwste release; de Electron-apps lezen `latest*.yml`;
   - geïnstalleerde apps vinden die release binnen vier uur (of direct via *Controleren op updates…*), downloaden hem
     op de achtergrond en installeren hem bij herstarten;
   - wie een oudere app heeft, ziet in de web-app een melding met *Bijwerken* of *Nu herstarten*
     (`src/components/DesktopUpdate.tsx`).
3. **Raakt een web-wijziging de schil van de app, pas dan ook `desktop-blood/` en
   `blood-beta/windows/` aan (en `desktop/src` zolang de Electron-app meegaat).** Denk aan:
   - een nieuw domein waar je naartoe moet om in te loggen (lijst `IN_APP_HOSTS` in `desktop/src/main.ts`; andere
     adressen gaan naar de gewone browser);
   - nieuwe sneltoetsen of menu-items die de app hoort te tonen;
   - iets wat de web-app van de app nodig heeft (uitbreiden van `window.homebaseDesktop` in `desktop-blood/bridge.ts`
     en het type in `src/lib/desktop-client.ts`, en oude apps zonder die functie netjes laten terugvallen);
   - rechten zoals meldingen, klembord of camera (`setPermissionRequestHandler` in `main.ts`);
   - de downloadpagina `src/app/(werkplek)/download/` en de bestandsnamen in `src/lib/desktop.ts` (die moeten gelijk
     blijven aan de namen in `desktop.yml`).
4. Niet-gebruikersgerichte wijzigingen (alleen docs, tests, interne config) hoeven geen nieuwe versie.

De app laadt de live web-app; de meeste wijzigingen zijn dus meteen in de app te zien, ook zonder nieuwe build. De
versieverhoging zorgt dat de schil, het versienummer en de updatemelding in de pas blijven.

## Werken aan de desktop-app

```bash
cd desktop
npm install
npm run dev        # laadt http://localhost:3100 (start eerst de web-app op die poort)
npm start          # laadt productie
HOMEBASE_SMOKE=1 npx electron .   # rooktest: laadt de pagina, logt titel en brug, en sluit af
npm run dist:mac   # lokale build in desktop/release/ (ongesigneerd tenzij CSC_* en APPLE_API_* gezet zijn)
```

Meer uitleg: `desktop/README.md`. Homebase Blood bouwen en testen: `desktop-blood/README.md` en `blood-beta/README.md`.

## Controleren vóór oplevering

```bash
npm run typecheck
npm test
npm run build
npm run desktop:typecheck
```

## Overige afspraken

- Teksten in de app zijn Nederlands, in gewone taal. Nieuwe teksten gaan via `src/lib/teksten.ts` (`t("sleutel")`),
  zodat er later een Engelse versie bij kan; bestaande teksten verhuizen mee als je ze toch aanraakt. Gebruik de
  woorden uit de woordenlijst daar (notitie, to-do, item, subitem, update; "taak" alleen als verzamelwoord).
- Geen geheimen in de repository (de repo is openbaar). Sleutels staan in de GitHub-omgeving `productie`, in Azure en
  voor het signeren in de repo-secrets `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_API_KEY_P8`, `APPLE_API_KEY_ID` en
  `APPLE_API_ISSUER`.
- Alles wat een gebruiker kan, kan ook via de API en de MCP (`src/lib/api/tools.ts`). Een nieuwe functie krijgt daar
  ook een tool, met dezelfde rechtencontrole.
- Databasewijzigingen: schema in `src/db/schema.ts`, migratie met `npm run db:generate`; migraties draaien bij het
  starten van de app.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
