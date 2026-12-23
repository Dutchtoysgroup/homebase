// M6: een nieuwe collega doet binnen een minuut iets nuttigs. Maakt per team een verse gebruiker (via de API, zoals een
// eerste login), logt in als die persoon en meet tot de eerste to-do zichtbaar staat. Kijkt ook of Notities alleen het
// basispakket en het teampakket toont, of het team in de zijbalk staat, en wat iemand zonder team ziet.
// Gebruik: HOMEBASE_TOKEN=<API-sleutel van een lokale beheerder> node scripts/ux-meting/m6-nieuwe-collega.cjs
const { BASE, sql, venster, meet } = require("./hulp.cjs");
const TOKEN = process.env.HOMEBASE_TOKEN;
if (!TOKEN) throw new Error("Zet HOMEBASE_TOKEN op een API-sleutel van een lokale beheerder");
const api = async (tool, body) => { const r = await fetch(`${BASE}/api/v1/${tool}`, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(`${tool}: ${JSON.stringify(j).slice(0, 200)}`); return j.result ?? j; };
// De vaste lijsten, en het basispakket (To-do en Algemeen).
const VAST = ["Alles", "Alle notities", "Vandaag", "Volgende 7 dagen", "Postvak In", "Vastgezet", "Zonder lijst", "Voltooid", "Gedeeld met mij", "To-do", "Algemeen"];
const teams = sql("select id, name from spaces where kind='team' and deleted_at is null order by name");

meet("M6 nieuwe collega", async (browser, regel) => {
  const stempel = Date.now().toString(36);
  for (const team of process.env.ALLEEN === "zonder" ? [null] : [...teams, null]) {
    const naam = `Proef ${team ? team[1] : "zonder team"} ${stempel}`;
    await api("admin_create_test_user", { name: naam, teams: team ? [{ spaceId: team[0], level: "edit" }] : [] });
    const mail = `m6-${stempel}-${team ? teams.indexOf(team) : "x"}@exittoys.test`;
    // De testlogin laat testgebruikers van Bekijk als niet toe; hier is het een gewoon nieuw account, met privacymelding.
    sql("update users set is_test=false, privacy_accepted_at=null, email=:'mail' where name=:'naam'", { mail, naam });
    const t0 = Date.now();
    const p = await venster(browser, mail);
    let klikken = 0;
    const weg = async (tekst) => { const k = p.getByRole("button", { name: tekst }).first(); if (await k.isVisible().catch(() => false)) { await k.click(); klikken++; await p.waitForTimeout(300); } };
    const begrepen = p.getByRole("button", { name: /begrepen/i });
    await begrepen.waitFor();
    await p.waitForTimeout(500);
    await begrepen.click(); klikken++;
    await p.waitForSelector(".sidebar");
    await p.waitForTimeout(1200);
    if (process.env.BEELD) await p.screenshot({ path: `${process.env.BEELD}/m6-${team ? teams.indexOf(team) : "x"}.png` });
    const vraag = await p.getByText("Bij welk team hoor je?").first().isVisible().catch(() => false);
    await weg(/overslaan|later|sluiten/i);
    if (process.env.BEELD) await p.screenshot({ path: `${process.env.BEELD}/m6-${team ? teams.indexOf(team) : "x"}-na.png` });
    const zijbalk = await p.locator(".sidebar").innerText();
    const veld = p.locator(".mw-add input").first();
    await veld.click(); klikken++;
    await p.keyboard.type("Laptop ophalen morgen", { delay: 30 });
    await p.keyboard.press("Enter");
    await p.locator("[data-row]", { hasText: "Laptop ophalen" }).first().waitFor();
    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    const fout = [team ? !zijbalk.includes(team[1]) && "team niet in de zijbalk" : !vraag && "geen teamvraag", team && /team maken/i.test(zijbalk) && "advies Team maken", sec > 60 && "te traag"].filter(Boolean);
    await p.goto(`${BASE}/notities`); await p.waitForTimeout(2000);
    const lijsten = await p.locator(".tt-side .tt-list-name, .nt-side .tt-list-name").allInnerTexts();
    const pakket = team ? JSON.stringify(await api("get_starter_pack", { team: team[0] })) : "";
    const vreemd = lijsten.filter((l) => !VAST.includes(l) && !pakket.includes(`"${l}"`));
    regel(!fout.length && !vreemd.length, team ? team[1] : "Zonder team", [...fout, vreemd.length && `lijsten buiten het pakket: ${vreemd}`, `eerste to-do na ${sec} s en ${klikken} klikken`, `lijsten: ${lijsten.join(", ")}`].filter(Boolean).join("; "));
    await p.context().close();
  }
  sql(`update users set active=false, email='weg-'||email where email like 'm6-%'`);
});
