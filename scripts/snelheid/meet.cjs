// Meet het grote bord in een echte browser (Playwright). Gebruik: node meet.cjs [cpu-vertraging, bv. 4]
const { chromium } = require('playwright');
const os = require('node:os');
const path = require('node:path');
const UIT = process.env.SNELHEID_DIR || path.join(os.tmpdir(), 'homebase-snelheid');
const board = require(path.join(UIT, 'groot-bord.json')).board;
const throttle = Number(process.argv[2] || 1);
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', e => console.error('PAGEERROR', e.message));
  await ctx.addCookies(require(path.join(UIT, 'cookies.json')));
  await p.addInitScript(() => {
    sessionStorage.setItem('homebase:oude-login-weg', '1');
    window.__lt = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__lt.push(e.duration);
    }).observe({ type: 'longtask', buffered: true });
  });
  // opwarmen (caches van de server, JS in de browsercache)
  await p.goto(`http://localhost:3100/p/${board}`); await p.waitForSelector('.mb-cell', { timeout: 60000 }); await p.waitForTimeout(1500);
  const cdp = await ctx.newCDPSession(p);
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  const runs = [];
  for (let k = 0; k < 3; k++) {
    const t0 = Date.now();
    await p.goto(`http://localhost:3100/p/${board}`, { waitUntil: 'commit' });
    await p.waitForSelector('.mb-cell', { timeout: 60000 });
    const firstRows = Date.now() - t0;
    // interactief: de knop Zoeken reageert (React is aan)
    await p.click('.mb-werkbalk button:has-text("Zoeken")');
    await p.waitForSelector('.mb-search input', { timeout: 60000 });
    const interactive = Date.now() - t0;
    const nav = await p.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; return { ttfb: Math.round(n.responseStart), dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), htmlKB: Math.round(n.encodedBodySize / 1024), htmlRawKB: Math.round(n.decodedBodySize / 1024) }; });
    const lt = await p.evaluate(() => ({ n: window.__lt.length, total: Math.round(window.__lt.reduce((a, b) => a + b, 0)), max: Math.round(Math.max(0, ...window.__lt)) }));
    const dom = await p.evaluate(() => ({ rows: document.querySelectorAll('tr').length, nodes: document.getElementsByTagName('*').length }));
    // zoeken: tijd van typen tot gefilterd
    const s0 = Date.now();
    await p.fill('.mb-search input', 'Campagne 777');
    await p.waitForFunction(() => {
      const links = document.querySelectorAll('.mb-group .row-link');
      return links.length === 1 && links[0].textContent.includes('Campagne 777');
    });
    const search = Date.now() - s0;
    const c0 = Date.now();
    await p.fill('.mb-search input', '');
    // Alleen de zichtbare rijen hoeven in de DOM te staan.
    await p.locator('.mb-group .row-link').nth(17).waitFor();
    const clear = Date.now() - c0;
    // tabblad wisselen naar Kanban en terug
    const kanbanTab = p.locator('.mb-tab-btn', { hasText: 'Kanban' });
    let kanban = null;
    if (await kanbanTab.count()) {
      const k0 = Date.now();
      await kanbanTab.click();
      await p.waitForSelector('.board-col, .kanban, [class*="kanban"]');
      kanban = Date.now() - k0;
      await p.locator('.mb-tab-btn', { hasText: 'Hoofdtabel' }).click();
      await p.waitForSelector('.mb-cell');
    }
    // een groep inklappen
    const g0 = Date.now();
    await p.locator('.mb-group-head button').first().click();
    await p.locator('.mb-group').first().locator('.mb-table').waitFor({ state: 'detached' });
    const before = await p.evaluate(() => document.querySelectorAll('tr').length);
    const collapse = Date.now() - g0;
    await p.locator('.mb-group-head button').first().click();
    await p.locator('.mb-group').first().locator('.mb-table').waitFor();
    // een item aanvinken
    const v0 = Date.now();
    await p.locator('tr .mb-select').nth(3).check();
    await p.waitForSelector('tr.is-selected', { timeout: 30000 });
    const select = Date.now() - v0;
    await p.locator('tr .mb-select').nth(3).uncheck();
    await p.waitForFunction(() => !document.querySelector('tr.is-selected'));
    const p0 = Date.now();
    await p.locator('.mb-group .row-link').first().click();
    await p.waitForSelector('.item-panel-title');
    const panel = Date.now() - p0;
    await p.getByLabel('Paneel sluiten').click();
    await p.locator('.item-panel').waitFor({ state: 'detached' });
    runs.push({ select, panel, firstRows, interactive, ...nav, longtasks: lt, ...dom, search, clear, kanban, collapse, rowsAfterCollapse: before });
  }
  console.log(JSON.stringify({ throttle, runs }, null, 1));
  await b.close();
})();
