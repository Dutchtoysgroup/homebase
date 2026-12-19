// M4-meting: de Inbox van Sanne (demodata) naar nul, met alleen toetsenbord of alleen muis.
// Gebruik: bash scripts/ux-meting/inbox.sh <oud|toetsen|muis> [breedte] [hoogte]
// Het script verwacht een draaiende app op HOMEBASE_URL (standaard http://localhost:3000) met AUTH_DEV_LOGIN=true en
// net ververste demodata (inbox.sh doet dat). Het telt toetsaanslagen, klikken, tijd, hoe vaak de focus op <body>
// valt en de verschuiving van de layout (CLS), en maakt een screenshot van de eindstand naast dit bestand in uit/.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = process.env.HOMEBASE_URL || "http://localhost:3000";
const [modus = "toetsen", w = "1440", h = "900"] = process.argv.slice(2);
const ANTWOORD = "Staat morgen klaar";

(async () => {
  const browser = await chromium.launch();
  const mobiel = +w < 640;
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, hasTouch: mobiel, isMobile: mobiel });
  const page = await ctx.newPage();
  const fouten = [];
  page.on("pageerror", (e) => fouten.push(e.message));
  await page.goto(`${BASE}/login`);
  await page.selectOption("#dev-email", "sanne@exittoys.test");
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 90000 }), page.click("text=Testlogin")]);
  await page.goto(`${BASE}/inbox`, { waitUntil: "networkidle", timeout: 120000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    window.__cls = { alles: 0, zonderInvoer: 0, bronnen: [] };
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        window.__cls.alles += e.value;
        // Met UX_METING_BRONNEN=1: welke elementen verschoven (klasse, van y naar y).
        for (const b of e.sources || []) window.__cls.bronnen.push(`${+e.value.toFixed(3)} ${b.node?.className || b.node?.nodeName || "?"} ${Math.round(b.previousRect.y)}→${Math.round(b.currentRect.y)} h${Math.round(b.previousRect.height)}→${Math.round(b.currentRect.height)}`);
        if (!e.hadRecentInput) window.__cls.zonderInvoer += e.value;
      }
    }).observe({ type: "layout-shift", buffered: false });
  });

  let toetsen = 0, getypt = 0, klikken = 0, focusOpBody = 0;
  const opBody = () => page.evaluate(() => document.activeElement === document.body);
  const druk = async (k) => { await page.keyboard.press(k); toetsen++; await page.waitForTimeout(60); };
  const klik = async (loc) => { await loc.click(); klikken++; await page.waitForTimeout(60); };
  const na = async () => { await page.waitForTimeout(250); if (await opBody()) focusOpBody++; };
  const t0 = Date.now();
  let start;

  if (modus === "oud") {
    // De huidige Inbox: met Tab naar de knop, Enter. Eén antwoord, de rest "Markeer als gelezen".
    start = await page.locator(".inbox-item.unread").count();
    const tabTot = async (label) => {
      for (let i = 0; i < 400; i++) {
        await druk("Tab");
        const l = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
        const rij = await page.evaluate(() => !!document.activeElement?.closest(".inbox-item.unread"));
        if (l === label && rij) return true;
      }
      return false;
    };
    if (await tabTot("Antwoorden")) {
      await druk("Enter");
      await page.keyboard.type(ANTWOORD); getypt += ANTWOORD.length;
      await druk("Control+Enter"); await na();
    }
    for (let veilig = 60; (await page.locator(".inbox-item.unread").count()) > 0 && veilig > 0; veilig--) {
      if (!(await tabTot("Markeer als gelezen"))) break;
      await druk("Enter"); await na();
    }
  } else {
    start = await page.locator(".inul-rij[role=row]").count();
    const rest = () => page.locator(".inul-rij-wrap:not(.weg) .inul-rij[role=row]").count();
    if (modus === "toetsen") {
      // Scenario uit docs/ux-visie.md 4.1: E, R + antwoord + Ctrl+Enter, L + maandag, Enter (zijpaneel) + Esc + E, dan E tot nul.
      await druk("e"); await na();
      await druk("r"); await page.keyboard.type(ANTWOORD); getypt += ANTWOORD.length; await druk("Control+Enter"); await na();
      await druk("l"); await page.waitForTimeout(150); await druk("2"); await na();
      await druk("Enter"); await page.waitForSelector(".item-panel", { timeout: 30000 }); await page.waitForTimeout(1200);
      await druk("Escape"); await page.waitForTimeout(400); await druk("e"); await na();
      for (let veilig = 60; (await rest()) > 0 && veilig > 0; veilig--) { await druk("e"); await na(); }
    } else {
      // Alleen de muis (of aantikken op mobiel): dezelfde handelingen via de knoppen en het menu ⋯.
      const eerste = () => page.locator(".inul-rij-wrap:not(.weg) .inul-rij[role=row]").first();
      if (mobiel) { await klik(eerste().locator(".inul-meer")); await klik(page.getByRole("menuitem", { name: "Antwoorden" })); }
      else { await eerste().hover(); await klik(eerste().getByRole("button", { name: "Antwoorden" })); }
      await page.locator(".inul-antwoord textarea").fill(ANTWOORD); getypt += ANTWOORD.length;
      await klik(page.getByRole("button", { name: /Versturen en afhandelen/ })); await page.waitForTimeout(300);
      if (mobiel) { await klik(eerste().locator(".inul-meer")); await klik(page.getByRole("menuitem", { name: "Later…" })); }
      else { await eerste().hover(); await klik(eerste().getByRole("button", { name: "Later", exact: true })); }
      await klik(page.locator(".inul-later-keuze").nth(1));
      for (let veilig = 60; (await rest()) > 0 && veilig > 0; veilig--) {
        const r = eerste();
        if (!mobiel) await r.hover();
        await klik(r.locator(".inul-knop-af"));
      }
    }
  }

  await page.waitForTimeout(700);
  const uit = path.join(__dirname, "uit");
  fs.mkdirSync(uit, { recursive: true });
  await page.screenshot({ path: path.join(uit, `inbox-${modus}-${w}.png`) });
  const resultaat = {
    modus, viewport: `${w}x${h}`, startRegels: start, toetsen, getypt, klikken,
    tijdSec: +((Date.now() - t0) / 1000).toFixed(1), focusOpBody,
    cls: await page.evaluate((bronnen) => ({ alles: +window.__cls.alles.toFixed(3), zonderInvoer: +window.__cls.zonderInvoer.toFixed(3), ...(bronnen ? { bronnen: window.__cls.bronnen } : {}) }), Boolean(process.env.UX_METING_BRONNEN)),
    focusNaAfloop: await page.evaluate(() => `${document.activeElement?.tagName} ${(document.activeElement?.textContent || "").trim().slice(0, 40)}`),
    fouten,
  };
  console.log(JSON.stringify(resultaat));
  await browser.close();
})();
