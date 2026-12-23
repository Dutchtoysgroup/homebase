// M5: nul verschuiving en nul spinners. Opent elk hoofdscherm koud en daarna warm (via de zijbalk of terug), scrolt naar
// het eind en terug, en telt de verschuiving (CLS, zonder die vlak na invoer). Daarna drie gewone acties: een to-do
// maken, iets afvinken en een status zetten; er mag niets langer dan 100 ms draaien, op slot staan of bezig heten.
// Gebruik: node scripts/ux-meting/m5-rust.cjs
const { sql, venster, naar, cls, meet } = require("./hulp.cjs");
const id = (titel, soort) => sql("select id from pages where title=:'titel' and kind=:'soort' and deleted_at is null limit 1", { titel, soort })[0]?.[0];
const paginas = sql("select p.id from pages p join spaces s on s.id=p.space_id where p.kind='page' and p.deleted_at is null and s.name='Marketing' order by p.updated_at desc limit 2").map((r) => r[0]);
const SCHERMEN = [["Mijn werk", "/mijn-werk"], ["Inbox", "/inbox"], ["Notities", "/notities"], ["Borden", "/borden"], ["Bord", `/p/${id("Campagneplanning", "database")}`],
  ...paginas.map((p, i) => [`Pagina ${i + 1}`, `/p/${p}`]), ["Focus", "/focus"], ["Archief", "/archief"], ["Instellingen", "/instellingen"]];

meet("M5 geen verspringing, geen spinner", async (browser, regel) => {
  await Promise.all([["sanne", "desktop"], ["sanne", "telefoon"], ["lotte", "desktop"]].map(async ([wie, maat]) => {
    const p = await venster(browser, `${wie}@exittoys.test`, maat);
    for (const [naam, pad] of SCHERMEN) {
      await naar(p, pad);
      await p.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
      await p.waitForTimeout(500);
      const koud = await cls(p);
      await naar(p, pad);
      await p.keyboard.press("End"); await p.waitForTimeout(150); await p.keyboard.press("Home"); await p.waitForTimeout(150);
      const warm = await cls(p);
      const fout = [koud.totaal >= 0.001 && `koud ${koud.totaal} (${koud.bronnen.slice(0, 3).join("; ")})`, warm.totaal >= 0.001 && `warm ${warm.totaal} (${warm.bronnen.slice(0, 3).join("; ")})`, p.fouten.length && p.fouten[0]].filter(Boolean);
      p.fouten.length = 0;
      regel(!fout.length, `${wie} ${maat}, ${naam}`, fout.join(", ") || "0");
    }
  }));

  // Gewone acties: elke 25 ms kijken of er iets draait, uitgeschakeld is of bezig heet dat dat ervoor niet was.
  const p = await venster(browser, "sanne@exittoys.test");
  const TEL = () => [...document.querySelectorAll("[aria-busy=true], fieldset:disabled, input:read-only:not([type]), .spin, [class*=spinner]")].filter((e) => e.getBoundingClientRect().height > 0).length;
  const actie = async (naam, doe) => {
    const voor = await p.evaluate(TEL);
    await p.evaluate((f) => { const tel = new Function(`return (${f})()`); const t0 = performance.now(); let laatst = 0; const kijk = () => { window.__bezig = { voor: 0, ms: laatst }; if (tel() > window.__voor) { laatst += 25; } if (performance.now() - t0 < 2000) setTimeout(kijk, 25); }; window.__kijk = kijk; }, TEL.toString());
    await p.evaluate((v) => { window.__voor = v; window.__kijk(); }, voor);
    await doe();
    await p.waitForTimeout(2100);
    const ms = await p.evaluate(() => window.__bezig.ms);
    regel(ms <= 100, `actie: ${naam}`, `${ms} ms bezig`);
  };
  await naar(p, "/mijn-werk", ".mw-row");
  await p.waitForTimeout(1500);
  await p.keyboard.press("t");
  await actie("to-do maken", async () => { await p.keyboard.type("m5 meting vandaag"); await p.keyboard.press("Enter"); });
  await actie("afvinken", async () => { await p.locator("li[data-row]", { hasText: "m5 meting" }).locator("button, input").first().click(); });
  await naar(p, SCHERMEN[4][1], "tr[data-item]");
  await p.waitForTimeout(1500);
  await actie("status zetten op een bord", async () => { await p.locator("tr[data-item] .mb-label").first().click(); await p.locator(".mb-label-pick > button, [role=option]").nth(1).click(); });
  await p.keyboard.press("Control+z");
  await p.waitForTimeout(800);
  sql("update pages set deleted_at=now() where title like 'm5 meting%' and deleted_at is null");
});
