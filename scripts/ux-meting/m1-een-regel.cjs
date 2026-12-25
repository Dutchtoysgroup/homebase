// M1: één regel + Enter, in elke ingang. Typt "Offerte Box … bellen vrijdag 14:00" en controleert titel, dag en tijd in
// de database, en dat de rij te zien is. Met Labs-functie Eén regel ook "#Campagneplanning @Nikita".
// Gebruik: node scripts/ux-meting/m1-een-regel.cjs (draaiende app met AUTH_DEV_LOGIN=true en demodata)
const { sql, venster, naar, totInDb, meet } = require("./hulp.cjs");

const vrijdag = (() => { const d = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Amsterdam" })); d.setDate(d.getDate() + (((5 - d.getDay() + 7) % 7) || 7)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T14:00`; })();
const ZOEK = "select id, title, props::text, parent_id from pages where title like '%' || :'stempel' || '%' and deleted_at is null";
const bord = sql("select id from pages where title='Campagneplanning' and kind='database' limit 1")[0][0];
const nikita = sql("select id from users where email='nikita@exittoys.test'")[0][0];

meet("M1 één regel + Enter", async (browser, regel) => {
  const [sanne, lotte, tel] = await Promise.all([venster(browser, "sanne@exittoys.test"), venster(browser, "lotte@exittoys.test"), venster(browser, "sanne@exittoys.test", "telefoon")]);
  let n = 0;
  const typ = async (p, extra = "") => {
    const stempel = `m1x${Date.now().toString(36)}${n++}`;
    const zin = `Offerte Box ${stempel} bellen vrijdag 14:00${extra}`;
    await p.keyboard.type(zin, { delay: 5 });
    await p.waitForTimeout(400);
    return { stempel, titel: `Offerte Box ${stempel} bellen` };
  };
  const ingang = async (wat, p, open, { extra = "", enter = "Enter", zie = true } = {}) => {
    try {
      await open(p);
      const { stempel, titel } = await typ(p, extra);
      await p.keyboard.press(enter);
      const rij = (await totInDb(ZOEK, { stempel }))[0];
      const props = rij?.[2] ?? "";
      const fout = [!rij && "niets gemaakt", rij && rij[1] !== titel && `titel "${rij[1]}"`, rij && !props.includes(vrijdag) && "geen vrijdag 14:00",
        rij && extra.includes("@") && !props.includes(nikita) && "niet voor Nikita", rij && extra.includes("#") && rij[3] !== bord && "niet op het bord"].filter(Boolean);
      // Hoort hij niet op dit scherm (een ander bord, een andere dag), dan moet een melding zeggen waar hij staat.
      const zichtbaar = zie && rij ? await p.waitForFunction((s) => [...document.querySelectorAll("body *")].some((e) => !e.children.length && (e.textContent || "").includes(s) || (e.value || "").includes?.(s)) || Boolean(document.querySelector('.toast')), stempel, { timeout: 5000 }).then(() => true, () => false) : true;
      if (rij && !zichtbaar) fout.push("niet te zien na Enter");
      regel(!fout.length, wat, fout.join(", ") || "goed");
    } catch (e) { regel(false, wat, e.message.split("\n")[0].slice(0, 120)); }
  };
  const palet = async (p) => { await p.keyboard.press("Control+k"); await p.waitForSelector(".palette input"); };
  const kies = async (p, zoek, tekst) => { await palet(p); await p.keyboard.type(zoek); await p.locator(".palette-item", { hasText: tekst }).first().click(); await p.waitForSelector(".palette-mode"); };

  await Promise.all([
    (async () => {
      await ingang("Mijn werk, T en typen (zonder Labs)", lotte, async (p) => { await naar(p, "/mijn-werk", ".mw-add input"); await p.waitForTimeout(800); await p.keyboard.press("t"); });
      await ingang("Notities & taken, invoerregel (zonder Labs)", lotte, async (p) => { await naar(p, "/notities?lijst=today", ".tt-list"); await p.waitForTimeout(1200); await p.keyboard.press("t"); });
      await ingang("Snel vastleggen, To-do (zonder Labs)", lotte, async (p) => { await naar(p, "/vastleggen", ".hb-capture textarea"); await p.waitForTimeout(500); await p.click(".hb-capture-line button:has-text('To-do')"); await p.focus("textarea"); }, { zie: false });
      await ingang("Ctrl+K, Nieuwe to-do (zonder Labs)", lotte, async (p) => { await naar(p, "/borden", ".sidebar"); await p.waitForTimeout(800); await kies(p, "nieuwe to-do", "Nieuwe to-do"); }, { zie: false });
    })(),
    (async () => {
      await ingang("Mijn werk, met bord en persoon", sanne, async (p) => { await naar(p, "/mijn-werk", ".mw-add input"); await p.waitForTimeout(800); await p.keyboard.press("t"); }, { extra: " #Campagneplanning @Nikita " });
      await ingang("Bord, + Item toevoegen", sanne, async (p) => { await naar(p, `/p/${bord}`, ".mb-table"); await p.waitForTimeout(1200); await p.locator(".mb-add-row input, .mb-add input, input[placeholder*='Item toevoegen']").first().click(); }, { extra: " @Nikita " });
      await ingang("Bord, N", sanne, async (p) => { await naar(p, `/p/${bord}`, ".mb-table"); await p.waitForTimeout(1200); await p.keyboard.press("n"); await p.waitForTimeout(200); }, { extra: " @Nikita " });
      await ingang("Snel vastleggen vanaf het bord", sanne, async (p) => { await naar(p, `/vastleggen?bord=${bord}`, ".hb-capture textarea"); await p.waitForTimeout(800); await p.focus("textarea"); }, { extra: " @Nikita ", zie: false });
      await ingang("Ctrl+K, Nieuw item op dit bord", sanne, async (p) => { await naar(p, `/p/${bord}`, ".mb-table"); await p.waitForTimeout(1200); await kies(p, "nieuw item", "Nieuw item op"); }, { extra: " @Nikita " });
    })(),
    (async () => {
      await ingang("Telefoon, Mijn werk", tel, async (p) => { await naar(p, "/mijn-werk", ".onderbalk"); await p.waitForTimeout(1500); const veld = p.locator(".mw-add input").first(); if (await veld.isVisible()) await veld.tap(); else await p.tap(".onderbalk-plus"); await p.waitForTimeout(500); });
      await ingang("Telefoon, + in de onderbalk", tel, async (p) => { await naar(p, "/inbox", ".onderbalk"); await p.waitForTimeout(1200); await p.tap(".onderbalk-plus"); await p.waitForTimeout(600); await p.locator("input:focus, textarea:focus").first().waitFor({ timeout: 4000 }); }, { zie: false });
    })(),
  ]);
  sql("update pages set deleted_at=now() where title like 'Offerte Box m1x%' and deleted_at is null");
});
