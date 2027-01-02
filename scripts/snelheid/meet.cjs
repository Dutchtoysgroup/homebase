// Meet het grote bord in een echte browser (Playwright). Gebruik: node meet.cjs [cpu-vertraging, bv. 4]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const UIT = process.env.SNELHEID_DIR || path.join(os.tmpdir(), 'homebase-snelheid');
const { board, teams, dashboard, noteList } = require(path.join(UIT, 'groot-bord.json'));
const throttle = Number(process.argv[2] || 1);
const url = `http://localhost:${Number(process.env.SNELHEID_PORT || 3100)}/p/${board}?weergave=table`;

const notesUrl = new URL(`/notities?lijst=list:${noteList}`, url).href;

// Op een trage eerste verbinding kan de gebruiker al typen voordat de eventhandlers bestaan.
// Blokkeer de scripts tijdelijk. Dit draait pas ná de meting omdat routing de browsercache uitschakelt.
async function checkEarlyInput(p) {
  for (const [page, field, value] of [
    [url, '.mb-search', 'Campagne 777'],
    [new URL('/mijn-werk', url).href, '.mw-add', 'Later afmaken'],
    [notesUrl, '.tt-add', 'Mijn concept'],
    [notesUrl, '.tt-search', 'Notitie 163'],
    [new URL('/borden', url).href, '.boards-search', 'Groot bord'],
  ]) {
    let resume;
    const wait = new Promise(resolve => { resume = resolve; });
    const hold = async route => {
      if (route.request().resourceType() === 'script') await wait;
      await route.continue();
    };
    await p.route('**/*', hold);
    const input = p.locator(field + ' input').first();
    try {
      await p.goto(page, { waitUntil: 'commit' });
      if (page === url) await p.locator(field + ' label').click();
      else await input.click();
      await p.keyboard.type(value);
      assert.equal(await input.inputValue(), value);
    } finally {
      resume();
    }
    await p.waitForLoadState('load');
    await p.unroute('**/*', hold);
    if (page === url) {
      await p.waitForFunction(() => document.querySelectorAll('.mb-group .row-link').length === 1);
      assert.equal(await p.locator('.mb-group .row-link').innerText(), value);
    }
    if (field === '.mw-add') await p.locator('.mw-add button[type="submit"]:enabled').waitFor();
    if (field === '.tt-search') {
      await p.waitForFunction(() => document.querySelectorAll('.tt-note').length === 1);
      assert.equal(await p.locator('.tt-note .tt-note-title').innerText(), value);
    }
    assert.equal(await input.inputValue(), value);
  }
}

// Door de lijst bladeren mag geen oude editor openen. De selectie, de URL en het bewerkbare
// document moeten ook na meerdere snelle toetsaanslagen en herladen bij hetzelfde item horen.
async function checkNotes(p) {
  await p.goto(notesUrl);
  const rows = p.locator('.tt-notes .tt-note');
  const target = rows.nth(10);
  await target.waitFor();
  const id = await target.getAttribute('data-note');
  const title = await target.locator('.tt-note-title').innerText();
  assert.ok(id);
  await rows.first().click();
  await p.locator('.tt-detail .bn-editor').waitFor();
  await rows.first().focus();
  for (let i = 0; i < 10; i++) await p.keyboard.press('ArrowDown');
  await p.waitForURL(u => u.searchParams.get('notitie') === id);
  const checkSelected = async () => {
    await p.locator('.tt-detail .bn-editor[contenteditable="true"]').waitFor();
    await p.locator('.tt-detail-extras button', { hasText: 'Koppelen' }).first().waitFor();
    assert.equal(await p.locator('.tt-note.active').getAttribute('data-note'), id);
    assert.equal(await p.locator('.tt-detail input.tt-title').inputValue(), title);
  };
  await checkSelected();
  await p.reload();
  await checkSelected();
}

// Houd het opslaan tegen tot de tweede titel al in het veld staat. De eerste notitie
// mag dan de focus niet meer pakken, ook niet als de editor pas later klaar is.
async function checkQuickNotes(p) {
  const input = p.locator('.tt-add input');
  const previous = await p.locator('.tt-note.active').getAttribute('data-note');
  const stamp = Date.now();
  const first = `Proefnotitie A ${stamp}`;
  const second = `Proefnotitie B ${stamp}`;
  const title = text => p.locator('.tt-notes .tt-note').filter({ hasText: text });
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const hold = async route => {
    if (route.request().method() === 'POST') await wait;
    await route.continue();
  };
  await p.route('**/notities*', hold);
  try {
    await input.fill(first);
    await p.keyboard.press('Enter');
    await p.keyboard.type(second);
  } finally {
    release();
  }
  await title(first).waitFor();
  await p.unroute('**/notities*', hold);
  assert.equal(await input.inputValue(), second);
  assert.equal(await p.locator('.tt-note.active').getAttribute('data-note'), previous);
  assert.ok(await input.evaluate(el => document.activeElement === el));
  await p.keyboard.press('Enter');
  await title(second).waitFor();
  await p.locator('.tt-detail .bn-editor:focus').waitFor();
  assert.equal(await p.locator('.tt-detail input.tt-title').inputValue(), second);
  await p.reload();
  await title(first).waitFor();
  await title(second).waitFor();
  await p.waitForFunction(() => {
    const list = document.querySelector('.tt-notes')?.getBoundingClientRect();
    const row = document.querySelector('.tt-note.active')?.getBoundingClientRect();
    return list && row && row.top >= list.top - 1 && row.bottom <= list.bottom + 1;
  });
  assert.equal(await p.locator('.tt-note.active .tt-note-title').innerText(), second);
}

// Na ver doorscrollen moet ook de laatste rij bereikbaar zijn. Er mag geen groep van honderden
// volledige rijen in de DOM blijven en een concept in een subitem mag niet verdwijnen.
async function measureScroll(p) {
  const group = p.locator('.mb-group').first();
  const scroll = group.locator('.mb-scroll');
  const first = group.locator('tr[data-row="0"]');
  const last = group.locator('tr[data-row="199"]');
  const t0 = Date.now();
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await last.waitFor();
  const end = Date.now() - t0;
  assert.equal(await last.locator('.row-link').innerText(), 'Campagne 996');
  const rendered = await group.locator('tr[data-row]').count();
  assert.ok(rendered < 60, `Na scrollen staan er nog ${rendered} rijen in de groep`);
  const add = group.locator('.mb-add-input').last();
  await add.focus();
  const start = Date.now();
  await add.pressSequentially('Briefing maken');
  const typing = Date.now() - start;
  assert.equal(await add.inputValue(), 'Briefing maken');
  await add.press('Escape');
  await scroll.evaluate(el => { el.scrollTop = 0; });
  await first.waitFor();
  await first.locator('.mb-sub-toggle').click();
  const draft = group.locator('.mb-subtable .mb-add-input');
  await draft.fill('Concept');
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await last.waitFor();
  assert.equal(await draft.inputValue(), 'Concept');
  await draft.press('Escape');
  await scroll.evaluate(el => { el.scrollTop = 0; });
  await first.locator('.mb-sub-toggle').click();
  await group.locator('.mb-subtable').waitFor({ state: 'detached' });
  return { end, rendered, typing };
}

async function measureTimeline(p) {
  const start = Date.now();
  await p.locator('.mb-tab-btn', { hasText: 'Tijdlijn' }).click();
  await p.waitForSelector('.tl-row');
  const timeline = Date.now() - start;
  const frame = p.locator('.tl-frame');
  const rows = await frame.locator('.tl-row').count();
  assert.ok(rows < 100, `Tijdlijn tekent ${rows} rijen tegelijk`);
  await frame.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await frame.locator('.tl-row [aria-label^="Campagne 1000,"]').waitFor({ state: 'attached' });
  await p.locator('.mb-tab-btn', { hasText: 'Hoofdtabel' }).click();
  await p.waitForSelector('.mb-cell');
  return { timeline, timelineRows: rows };
}

// Twintig items per groep. Ook een groep ver buiten beeld moet via het
// toetsenbord te bereiken zijn en zoeken moet het hele bord meenemen.
async function measureTeams(p) {
  const t0 = Date.now();
  const live = p.waitForRequest(r => r.url().includes('/api/live?db='));
  await p.goto(new URL(`/p/${teams}?weergave=table`, url).href, { waitUntil: 'commit' });
  await p.waitForSelector('.mb-cell');
  const firstRows = Date.now() - t0;
  await live;
  const groups = p.locator('.mb-group');
  const rows = groups.locator('.row-link');
  assert.equal(await groups.count(), 50);
  const rendered = await rows.count();
  assert.ok(rendered >= 20 && rendered < 100, `${rendered} rijen meteen getekend`);
  const last = groups.last();
  await last.locator('.mb-group-head button').first().evaluate(el => el.focus({ preventScroll: true }));
  await last.locator('.mb-table').waitFor({ state: 'attached' });
  assert.equal(await last.locator('.row-link').last().innerText(), 'Teamwerk 1000');

  const tab = label => p.locator('.mb-tab-btn', { hasText: label }).click();
  const k0 = Date.now();
  await tab('Kanban');
  const cards = p.locator('.board-col .card');
  await cards.first().waitFor();
  const kanban = Date.now() - k0;
  assert.equal(await cards.count(), 1000);
  const detailed = await cards.locator('.card-prop').count();
  assert.ok(detailed < 1000, `${detailed} kaartvelden meteen getekend`);
  await cards.last().locator('.card-title').evaluate(el => el.focus({ preventScroll: true }));
  await cards.last().locator('.card-prop').first().waitFor({ state: 'attached' });
  const c0 = Date.now();
  await tab('Kalender');
  await p.locator('.cal-item').first().waitFor();
  const calendar = Date.now() - c0;
  await tab('Hoofdtabel');
  await p.waitForSelector('.mb-cell');
  const s0 = Date.now();
  await p.locator('.mb-search label').click();
  await p.fill('.mb-search input', 'Teamwerk 999');
  await p.waitForFunction(() => document.querySelectorAll('.mb-group .row-link').length === 1);
  assert.equal(await rows.innerText(), 'Teamwerk 999');
  return { firstRows, rendered, kanban, detailed, calendar, search: Date.now() - s0 };
}

async function measureDashboard(p) {
  const target = new URL(`/p/${dashboard}`, url);
  let posts = 0;
  const count = request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === target.pathname) posts++;
  };
  p.on('request', count);
  const t0 = Date.now();
  try {
    await p.goto(target.href, { waitUntil: 'commit' });
    await p.waitForFunction(() => {
      const blocks = [...document.querySelectorAll('.chart-block')];
      return blocks.length === 5 && blocks.every((b, i) => b.innerText.includes(i === 0 ? 'Project 4' : '6 borden'));
    });
    // Ook ruimte voor de gebruikelijke aanvragen van de editor en de werkplek.
    assert.ok(posts <= 5, `${posts} aanvragen bij het openen van het dashboard`);
    return { ready: Date.now() - t0, posts };
  } finally {
    p.off('request', count);
  }
}

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await ctx.addCookies(require(path.join(UIT, 'cookies.json')));
  await p.addInitScript(() => {
    sessionStorage.setItem('homebase:oude-login-weg', '1');
    window.__lt = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__lt.push(e.duration);
    }).observe({ type: 'longtask', buffered: true });
  });
  // opwarmen (caches van de server, JS in de browsercache)
  await p.goto(url); await p.waitForSelector('.mb-cell', { timeout: 60000 }); await p.waitForTimeout(1500);
  const cdp = await ctx.newCDPSession(p);
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  const runs = [];
  for (let k = 0; k < 3; k++) {
    const t0 = Date.now();
    await p.goto(url, { waitUntil: 'commit' });
    await p.waitForSelector('.mb-cell', { timeout: 60000 });
    const firstRows = Date.now() - t0;
    // Vanaf het begin van de navigatie tot het zoekveld invoer accepteert.
    await p.click('.mb-werkbalk .mb-search label');
    await p.waitForSelector('.mb-search input:focus', { timeout: 60000 });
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
    await p.waitForSelector('.item-panel .row-prop');
    await p.waitForSelector('.item-panel .comment-composer textarea');
    const panelReady = Date.now() - p0;
    await p.getByLabel('Paneel sluiten').click();
    await p.locator('.item-panel').waitFor({ state: 'detached' });
    const scroll = await measureScroll(p);
    const timeline = await measureTimeline(p);
    runs.push({ select, panel, panelReady, scroll, ...timeline, firstRows, interactive, ...nav, longtasks: lt, ...dom, search, clear, kanban, collapse, rowsAfterCollapse: before });
  }
  const groupRuns = [];
  const dashboardRuns = [];
  for (let k = 0; k < 3; k++) {
    groupRuns.push(await measureTeams(p));
    dashboardRuns.push(await measureDashboard(p));
  }
  await checkNotes(p);
  await checkQuickNotes(p);
  await checkEarlyInput(p);
  await b.close();
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ throttle, runs, groupRuns, dashboardRuns }, null, 1));
})().catch(error => {
  console.error(error);
  process.exit(1);
});
