# Homebase Blood voor het web

Open [de webversie](https://homebase.dashboard-exit.com/blood) om de bèta te gebruiken.
Dit archief is bedoeld om de geleverde bestanden te controleren. Het bevat de
WebAssembly-module, de browserpictogrammen, het lettertype, de licenties, het
manifest en de HTML-sjablonen zonder gebruikersgegevens. De werkplek en de
Microsoft-aanmelding vereisen de Homebase-server op hetzelfde domein.

Controleer de ondertekende herkomst met de GitHub CLI.

```sh
gh attestation verify Homebase-Blood-Web.zip --repo Dutchtoysgroup/homebase --signer-workflow Dutchtoysgroup/homebase/.github/workflows/blood-web.yml
gh attestation verify blood/homebase.wasm --repo Dutchtoysgroup/homebase --signer-workflow Dutchtoysgroup/homebase/.github/workflows/blood-web.yml
gh attestation verify ui.generated.json --repo Dutchtoysgroup/homebase --signer-workflow Dutchtoysgroup/homebase/.github/workflows/blood-web.yml
```

Vergelijk de module met de versie die de website op dit moment uitlevert.

```sh
curl -fsS https://homebase.dashboard-exit.com/blood/homebase.wasm -o live.wasm
cmp live.wasm blood/homebase.wasm
```

Na een latere update kunnen de bestanden verschillen. Controleer dan de herkomst van
de nieuwe module. Het sjabloon bevat de volledige SHA-256-controlewaarde voor de
module. De browser controleert deze vóór het starten.
