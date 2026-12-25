// M2: vijf stromen zonder muis. Na het inloggen gebruikt het script alleen het toetsenbord; window.__muis moet 0 blijven.
//   1 dag plannen   2 Inbox (de volledige telling staat in inbox.sh)   3 bordcel: status, datum en persoon
//   4 pagina maken met een link   5 een notitie delen
// Gebruik: node scripts/ux-meting/m2-zonder-muis.cjs
const { sql, venster, naar, totInDb, meet } = require("./hulp.cjs");
const BORD = sql("select id from pages where title='Campagneplanning' and kind='database' limit 1")[0][0];

meet("M2 zonder muis", async (browser, regel) => {
  const stempel = Date.now().toString(36);
  const stroom = async (naam, mail, doe) => {
    const p = await venster(browser, mail);
    let n = 0, tabs = 0;
    const druk = async (...ks) => { for (const k of ks) { await p.keyboard.press(k); n++; if (k === "Tab") tabs++; await p.waitForTimeout(120); } };
    const typ = async (s) => { await p.keyboard.type(s, { delay: 8 }); await p.waitForTimeout(350); };
    const palet = async (zoek, wacht = 500) => { await druk("Control+k"); await p.waitForSelector(".palette input"); await p.keyboard.type(zoek, { delay: 8 }); await p.waitForTimeout(wacht); };
    try {
      const fout = await doe({ p, druk, typ, palet });
      const muis = await p.evaluate(() => window.__muis);
      regel(!fout && muis === 0 && tabs <= 2, naam, [fout, `${n} toetsen buiten de tekst`, `${tabs} keer Tab`, muis && `${muis} muisklikken`].filter(Boolean).join(", "));
    } catch (e) {
      if (process.env.BEELD) await p.screenshot({ path: `${process.env.BEELD}/m2-${naam.slice(0, 5)}.png` });
      regel(false, naam, e.message.split("\n")[0].slice(0, 160));
    }
    await p.context().close();
  };
  const sanne = "sanne@exittoys.test";
  await Promise.all([
    stroom("dag plannen: j, m", sanne, async ({ p, druk }) => {
      await naar(p, "/mijn-werk", ".mw-row"); await p.waitForTimeout(1500);
      const voor = await p.locator(".mw-plan .mw-row").count();
      await druk("j");
      for (let i = 0; i < 12 && await p.evaluate(() => Boolean(document.activeElement?.closest(".mw-plan"))); i++) await druk("j");
      await druk("m");
      await p.waitForFunction((n) => document.querySelectorAll(".mw-plan .mw-row").length === n, voor + 1, { timeout: 5000 }).catch(() => {});
      const na = await p.locator(".mw-plan .mw-row").count();
      await druk("Control+z"); await p.waitForTimeout(900);
      return na === voor + 1 ? "" : `Mijn dag had ${voor}, nu ${na}`;
    }),
    stroom("bordcel: status, datum en persoon", sanne, async ({ p, druk, palet }) => {
      await naar(p, `/p/${BORD}`, "tr[data-item]"); await p.waitForTimeout(1500);
      await druk("j");
      await p.waitForFunction(() => document.activeElement?.closest("tr[data-item]"), null, { timeout: 3000 }).catch(() => {});
      const id = await p.evaluate(() => document.activeElement?.closest("tr[data-item]")?.getAttribute("data-item"));
      if (!id) return "J brengt je niet in het bord";
      const props = () => sql("select props::text from pages where id=:'id'", { id })[0][0];
      const voor = props();
      for (const z of ["status herz", "deadline 14 januari", "toewijzen nik"]) { await palet(z, 900); await druk("Enter"); await p.waitForTimeout(700); }
      const na = props();
      for (let i = 0; i < 3; i++) { await druk("Control+z"); await p.waitForTimeout(700); }
      return !na.includes("-01-14") ? "datum niet gezet" : na === voor ? "niets gewijzigd" : props() === voor ? "" : "Ctrl+Z zette niet alles terug";
    }),
    stroom("pagina maken met een link", sanne, async ({ p, druk, typ, palet }) => {
      await naar(p, "/mijn-werk", ".mw-row"); await p.waitForTimeout(1200);
      await palet("nieuwe priv"); await druk("Enter");
      await p.waitForURL(/\/p\//); await p.waitForTimeout(1500);
      await typ(`m2 pagina ${stempel}`); await druk("Enter"); await p.waitForTimeout(1200);
      await typ("Zie [[Campagnepl"); await p.waitForTimeout(1200); await druk("Enter"); await p.waitForTimeout(3500);
      const ok = await totInDb("select 1 from page_links l join pages p on p.id=l.source_id where p.title=:'t' limit 1", { t: `m2 pagina ${stempel}` }).catch(() => []);
      return ok.length || await p.locator(".ProseMirror a, .ProseMirror [data-page-id], .ProseMirror .page-mention").count() ? "" : "geen link in de pagina";
    }),
    stroom("notitie delen", "nikita@exittoys.test", async ({ p, druk, typ, palet }) => {
      await naar(p, "/notities", ".nt-side"); await p.waitForTimeout(1500);
      
      // In Notities zonder taken (Labs) staat de cursor al klaar.
      if (!await p.evaluate(() => document.activeElement?.tagName === "INPUT")) await druk("t");
      await typ(`m2 notitie ${stempel}`); await druk("Enter"); await p.waitForSelector(".tt-detail"); await p.waitForTimeout(1500);
      await palet("delen met"); await druk("Enter"); await p.waitForSelector(".mb-share-pick"); await p.waitForTimeout(500);
      if (!await p.evaluate(() => document.activeElement?.classList.contains("mb-share-pick"))) return `focus staat op ${await p.evaluate(() => document.activeElement?.className)}`;
      await typ("Sanne"); await druk("Enter");
      const ok = await totInDb("select 1 from page_grants g join pages p on p.id=g.page_id where p.title=:'t' limit 1", { t: `m2 notitie ${stempel}` });
      return ok.length ? "" : "niet gedeeld";
    }),
  ]);
  sql("update pages set deleted_at=now() where title like 'm2 %' and deleted_at is null");
});
