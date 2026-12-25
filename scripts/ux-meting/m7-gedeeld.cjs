// M7: een gedeelde notitie in hooguit twee klikken, vanaf Mijn werk, een bord en Notities, zonder zoeken. Nikita deelt een
// notitie met Sanne (via de API-laag van de demo: een rij in page_shares), daarna telt het script de klikken.
// Gebruik: node scripts/ux-meting/m7-gedeeld.cjs
const { sql, venster, naar, meet } = require("./hulp.cjs");
const bord = sql("select id from pages where title='Campagneplanning' and kind='database' limit 1")[0][0];

meet("M7 gedeelde notitie in hooguit twee klikken", async (browser, regel) => {
  const nikita = await venster(browser, "nikita@exittoys.test");
  const naam = `Gedeeld door Nikita ${Date.now().toString(36)}`;
  await naar(nikita, "/notities", ".nt-invoer input, .tt-quick input");
  await nikita.waitForTimeout(1000);
  await nikita.locator(".nt-invoer input, .tt-quick input").first().fill(naam);
  await nikita.keyboard.press("Enter");
  await nikita.waitForSelector(".tt-detail");
  await nikita.waitForTimeout(1500);
  await nikita.locator(".tt-detail button[aria-label^='Delen']").first().click();
  await nikita.locator(".mb-share-pick").waitFor();
  await nikita.selectOption(".mb-share-pick", { label: "Sanne de Vries" }).catch(async () => { const l = await nikita.locator(".mb-share-pick option").allTextContents(); await nikita.selectOption(".mb-share-pick", { label: l.find((x) => x.startsWith("Sanne")) }); });
  await nikita.waitForSelector(".mb-share-row");
  await nikita.waitForTimeout(800);
  await Promise.all([["Mijn werk", "/mijn-werk"], ["Bord", `/p/${bord}`], ["Notities", "/notities"], ["Inbox", "/inbox"]].map(async ([waar, pad]) => {
    const p = await venster(browser, "sanne@exittoys.test");
    await naar(p, pad, ".sidebar");
    await p.waitForTimeout(1500);
    let klikken = 0;
    const doel = () => p.locator("a:visible, button:visible, [role=button]:visible, [role=option]:visible, li:visible").filter({ hasText: naam });
    const inBeeld = async () => { for (const l of await doel().all()) { const b = await l.boundingBox(); if (b && b.y >= 0 && b.y + b.height <= 900) return l; } return null; };
    if (!(await inBeeld())) { await p.locator(".sidebar a").filter({ hasText: "Gedeeld met mij" }).first().click(); klikken++; for (let i = 0; i < 20 && !(await inBeeld()); i++) await p.waitForTimeout(250); }
    const l = await inBeeld();
    if (l) { await l.click(); klikken++; await p.waitForTimeout(1500); }
    const open = await p.evaluate((n) => [...document.querySelectorAll(".tt-detail, .page, .er-detail, main")].some((e) => (e.textContent || "").includes(n) || [...e.querySelectorAll("input,textarea")].some((i) => i.value.includes(n))), naam);
    regel(Boolean(l) && open && klikken <= 2, `vanaf ${waar}`, `${klikken} klikken${l ? "" : ", niet gevonden zonder zoeken"}`);
  }));
  const p = await venster(browser, "sanne@exittoys.test");
  await naar(p, "/mijn-werk", ".sidebar"); await p.waitForTimeout(1000);
  await p.keyboard.press("Control+k"); await p.keyboard.type(naam.slice(0, 22)); await p.waitForTimeout(1500);
  const rij = await p.locator(".palette-item", { hasText: naam }).first().innerText().catch(() => "");
  regel(/van Nikita/i.test(rij), "Ctrl+K zegt van wie hij is", rij.replace(/\s+/g, " "));
  sql("update pages set deleted_at=now() where title like 'Gedeeld door Nikita %' and deleted_at is null");
});
