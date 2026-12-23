// M3: hoe snel en hoe hoog staat er op Mijn werk wat vandaag moet? Meet de eerste regel van de Dagstart-kaart, of van
// Vandaag/Te laat, tegen de tijd sinds het openen en de onderkant van het scherm. Tweede bezoek, dus zonder compileren.
// Gebruik: node scripts/ux-meting/m3-vandaag.cjs
const { venster, naar, meet, MATEN } = require("./hulp.cjs");
const EERSTE = ".mw-start-list > li, .mw-today .mw-row, .mw-overdue .mw-row, .mw-plan .mw-row";

meet("M3 binnen 10 s zien wat vandaag moet", async (browser, regel) => {
  // Na elkaar, want tegelijk meten maakt elkaar trager.
  for (const [wie, hoe] of [["sanne", "met Dagstart"], ["lotte", "zonder Labs"]]) for (const maat of ["desktop", "telefoon"]) {
    const p = await venster(browser, `${wie}@exittoys.test`, maat);
    await naar(p, "/mijn-werk", EERSTE);
    await p.addInitScript((sel) => {
      const kijk = () => { const y = [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).filter((r) => r.height).map((r) => r.bottom); if (y.length) window.__eerste = { ms: Math.round(performance.now()), y: Math.round(Math.min(...y)) }; else requestAnimationFrame(kijk); };
      requestAnimationFrame(kijk);
    }, EERSTE);
    const tijden = [];
    for (let i = 0; i < 3; i++) { await naar(p, "/mijn-werk", EERSTE); await p.waitForFunction(() => window.__eerste); tijden.push(await p.evaluate(() => window.__eerste)); }
    const mid = tijden.sort((a, b) => a.ms - b.ms)[1], h = MATEN[maat].viewport.height;
    regel(mid.ms < 1000 && mid.y < h, `${maat}, ${hoe}`, `eerste regel na ${mid.ms} ms, onderkant op ${mid.y} van ${h} px`);
    await p.context().close();
  }
});
