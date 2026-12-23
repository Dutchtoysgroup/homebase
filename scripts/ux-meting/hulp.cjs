// Gedeelde hulp voor de meetscripts M1 tot en met M7 (docs/ux-visie.md hoofdstuk 7). Alleen lokaal: demodata en testlogin.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const BASE = process.env.HOMEBASE_URL || "http://localhost:3000";
const DB = process.env.DEMO_DATABASE_URL || "postgres://homebase:homebase@localhost:5432/homebase";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(DB) || !/^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE)) throw new Error("Alleen lokaal meten");

/** Eén query op de demodatabase, als rijen van kolommen. Parameters gaan als psql-variabelen mee (:'naam'). */
function sql(query, vars = {}) {
  const args = [DB, "-qAt", "-F", "\t", "-v", "ON_ERROR_STOP=1", ...Object.entries(vars).flatMap(([k, v]) => ["-v", `${k}=${v}`]), "-f", "-"];
  const uit = execFileSync("psql", args, { input: `set search_path=app_homebase;\n${query}`, encoding: "utf8" });
  return uit.trim() ? uit.trim().split("\n").map((r) => r.split("\t")) : [];
}

const MATEN = { desktop: { viewport: { width: 1440, height: 900 } }, telefoon: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } };

/** Een ingelogd venster. `muis` telt echte muisklikken, `cls` de verschuiving, zie `cls()`. */
async function venster(browser, mail, maat = "desktop") {
  const ctx = await browser.newContext(MATEN[maat]);
  await ctx.addInitScript(() => {
    window.__cls = { totaal: 0, bronnen: [] };
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) {
          if (e.hadRecentInput) continue;
          window.__cls.totaal += e.value;
          for (const b of e.sources || []) window.__cls.bronnen.push(`${b.node?.className || b.node?.nodeName || "?"} ${Math.round(b.previousRect.y)}→${Math.round(b.currentRect.y)}`);
        }
      }).observe({ type: "layout-shift", buffered: true });
    } catch { /* oude browser */ }
    window.__muis = 0;
    for (const soort of ["mousedown", "touchstart"]) window.addEventListener(soort, () => window.__muis++, true);
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(20000);
  p.fouten = [];
  p.on("pageerror", (e) => p.fouten.push(e.message.slice(0, 200)));
  await p.goto(`${BASE}/login`);
  await p.selectOption("#dev-email", mail);
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 }), p.click("text=Testlogin")]);
  return p;
}
const cls = (p) => p.evaluate(() => ({ totaal: +window.__cls.totaal.toFixed(4), bronnen: window.__cls.bronnen.slice(0, 6) }));
const naar = async (p, pad, wacht) => { await p.goto(BASE + pad); if (wacht) await p.waitForSelector(wacht); };
/** Wacht tot een query iets geeft (opslaan loopt op de achtergrond). */
async function totInDb(query, vars, ms = 8000) {
  for (const eind = Date.now() + ms; Date.now() < eind; ) {
    const r = sql(query, vars);
    if (r.length) return r;
    await new Promise((x) => setTimeout(x, 250));
  }
  return [];
}
/** Draai de metingen, druk het resultaat af als regels en eindig met een foutcode als er iets niet gehaald is. */
async function meet(naam, fn) {
  const browser = await chromium.launch();
  const uit = [];
  const regel = (goed, wat, waarde = "") => { uit.push(goed); console.log(`${goed ? "✓" : "✗"} ${wat}${waarde !== "" ? `: ${waarde}` : ""}`); };
  console.log(`== ${naam}`);
  try { await fn(browser, regel); } catch (e) { regel(false, "script gestopt", e.message.split("\n")[0]); }
  await browser.close();
  console.log(`${uit.filter(Boolean).length} van ${uit.length} gehaald`);
  process.exitCode = uit.every(Boolean) ? 0 : 1;
}
module.exports = { BASE, MATEN, sql, venster, cls, naar, totInDb, meet };
