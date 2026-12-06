// Meet het grote bord in een echte browser (Playwright). Gebruik: node meet.cjs [cpu-vertraging, bv. 4]
const { chromium } = require('playwright');
const os = require('node:os');
const path = require('node:path');
const UIT = process.env.SNELHEID_DIR || path.join(os.tmpdir(), 'homebase-snelheid');
const board = require(path.join(UIT, 'groot-bord.json')).board;
const throttle = Number(process.argv[2] || 1);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('PAGEERROR', e.message));
  await ctx.addCookies(require(path.join(UIT, 'cookies.json')));
  // opwarmen (caches van de server, JS in de browsercache)
  await p.goto(`http://localhost:3100/p/${board}`); await p.waitForSelector('.mb-cell', { timeout: 60000 }); await p.waitForTimeout(1500);
  const cdp = await ctx.newCDPSession(p);
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  const runs = [];
  for (let k = 0; k < 3; k++) {
    await p.addInitScript(() => { window.__lt = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(e.duration); }).observe({ type: 'longtask', buffered: true }); } catch {} });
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
    await p.waitForFunction(() => document.querySelectorAll('.mb-cell').length < 60, null, { timeout: 30000 });
    const search = Date.now() - s0;
    await p.fill('.mb-search input', '');
    const c0 = Date.now();
    await p.waitForFunction(() => document.querySelectorAll('tr').length > 100, null, { timeout: 30000 });
    const clear = Date.now() - c0;
    // tabblad wisselen naar Kanban en terug
    const k0 = Date.now();
    await p.locator('.mb-tab-btn', { hasText: 'Kanban' }).click().catch(() => {});
    await p.waitForTimeout(50);
    const hasKanban = await p.locator('.mb-tab-btn', { hasText: 'Kanban' }).count();
    let kanban = null;
    if (hasKanban) { await p.waitForSelector('.board-col, .kanban, [class*="kanban"]', { timeout: 30000 }).catch(() => {}); kanban = Date.now() - k0; await p.locator('.mb-tab-btn', { hasText: 'Hoofdtabel' }).click(); await p.waitForSelector('.mb-cell'); }
    // een groep inklappen
    const g0 = Date.now();
    await p.locator('.mb-group-head button').first().click();
    await p.waitForTimeout(0);
    const before = await p.evaluate(() => document.querySelectorAll('tr').length);
    const collapse = Date.now() - g0;
    await p.locator('.mb-group-head button').first().click();
    // een item aanvinken (selectie: het hele bord tekent opnieuw)
    const v0 = Date.now();
    await p.locator('tr .mb-select').nth(3).check();
    await p.waitForSelector('tr.is-selected', { timeout: 30000 });
    const select = Date.now() - v0;
    await p.locator('tr .mb-select').nth(3).uncheck();
    await p.waitForFunction(() => !document.querySelector('tr.is-selected'));
    runs.push({ select, firstRows, interactive, ...nav, longtasks: lt, ...dom, search, clear, kanban, collapse, rowsAfterCollapse: before });
  }
  console.log(JSON.stringify({ throttle, runs }, null, 1));
  await b.close();
})();
