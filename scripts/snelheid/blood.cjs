// Aanvulling op run.sh. Meet de web-bèta in schone browserprofielen op de lokale testdatabase.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { chromium } = require("playwright");

const dir = process.env.SNELHEID_DIR || path.join(os.tmpdir(), "homebase-snelheid");
const port = Number(process.env.SNELHEID_PORT || 3100);
const url = "http://localhost:" + port + "/blood";
const throttle = Number(process.argv[2] || 1);
const measurements = [];
const errors = [];

async function run(browser, login) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, reducedMotion: "reduce" });
  try {
    if (login) await context.addCookies(JSON.parse(fs.readFileSync(path.join(dir, "cookies.json"), "utf8")));
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", e => errors.push(e.message));
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
    let bytes = 0, requests = 0, wasm = 0;
    cdp.on("Network.loadingFinished", e => { bytes += e.encodedDataLength; });
    page.on("request", r => {
      requests++;
      if (new URL(r.url()).pathname === "/blood/homebase.wasm") wasm++;
    });
    const res = await page.goto(url, { waitUntil: "commit" });
    assert(res.ok());
    assert.match(res.headers()["cache-control"], /no-store/);
    const ready = await page.waitForFunction(login => {
      const root = login ? document.querySelector("iframe")?.contentDocument : document;
      const field = root?.querySelector(login ? ".mw-add input" : "main h1");
      return field?.offsetWidth && field.offsetHeight ? performance.now() : 0;
    }, login);
    const shownMS = Math.round(await ready.jsonValue());
    await ready.dispose();
    await page.waitForLoadState("load");
    if (login) await page.waitForSelector("select:enabled");
    else assert.equal(await page.locator("iframe, script[src]").count(), 0);
    await page.waitForTimeout(1000);
    assert.equal(wasm, login ? 1 : 0);
    await cdp.send("HeapProfiler.collectGarbage");
    const { usedSize } = await cdp.send("Runtime.getHeapUsage");
    const row = { login, shownMS, bytes, requests, jsHeap: usedSize };
    if (login) {
      const start = () => page.evaluate(() => document.querySelector("iframe").contentWindow.performance.timeOrigin);
      const time = await start();
      await page.locator("#in").click();
      assert.equal(await page.locator("#reset").textContent(), "110%");
      await page.locator("#reset").click();
      for (const [value, field] of [["2", ".boards-search input"], ["3", ".tt-add input"], ["0", ".mw-add input"]]) {
        await page.locator("select").selectOption(value);
        await page.frameLocator("iframe").locator(field).first().waitFor();
        assert.equal(await start(), time, "Het bestaande document moet open blijven");
      }
      row.menuBytes = bytes - row.bytes;
    }
    measurements.push(row);
  } finally { await context.close(); }
}

// De eerste weergave reserveert meteen ruimte voor de vensterknoppen, ook
// bij een lange zijbalk. De gewone browser houdt de downloadlink.
async function checkMacWindow(browser, native) {
  const ctx = await browser.newContext({
    viewport: { width: 1100, height: 480 },
    ...(native && { userAgent: "Mozilla/5.0 AppleWebKit/605.1.15 HomebaseBlood/0.2.1 (darwin)" }),
  });
  try {
    await ctx.addCookies(JSON.parse(fs.readFileSync(path.join(dir, "cookies.json"), "utf8")));
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(new URL("/mijn-werk", url).href);
    const sidebar = page.locator(".sidebar");
    await sidebar.waitFor();
    assert.equal(await page.locator("html[data-desktop=darwin][data-blood-mac]").count(), Number(native));
    assert.equal(await sidebar.locator('a[href="/download"]').isVisible(), !native);
    if (!native) return;
    assert.ok(await page.locator(".skip-link").evaluate(el => el.getBoundingClientRect().bottom <= 0));
    await sidebar.evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.ok(await page.evaluate(() => document.elementFromPoint(90, 14)?.matches(".sidebar")));
    await page.setViewportSize({ width: 720, height: 480 });
    const brand = await page.locator(".mobile-bar .brand").boundingBox();
    assert.ok(brand && brand.x >= 150);
    await page.locator(".menu-btn").click();
    await sidebar.waitFor();
    assert.equal(await sidebar.locator('a[href="/download"]').isVisible(), false);
  } finally { await ctx.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (let i = 0; i < 3; i++) {
      await run(browser, false);
      await run(browser, true);
    }
    await checkMacWindow(browser, true);
    await checkMacWindow(browser, false);
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(dir, "blood.json"), JSON.stringify({ throttle, measurements }, null, 2));
    console.table(measurements);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
