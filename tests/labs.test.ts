import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, auditLog } from "@/db/schema";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { alsBestaandAccount } from "./bestaand-account";
import { LAB_FLAGS, isLabTester, labAan, labsAan, labVoorJou, leesLabsGezien, mijnLabs, pasLabAan, schrijfLabsGezien } from "@/lib/labs-model";
import { parseLabs } from "@/lib/labs-validatie";
import { labsOverzicht, labsTestVoor, labsVoor, labVoor, vereisLab, zelfUitzetten, zetLab } from "@/lib/labs";
import { runTool, toolsFor } from "@/lib/api/tools";
import { issueBody } from "@/lib/feedback-format";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

describe("labAan en parseLabs (puur)", () => {
  it("volgt de fase: uit, testers, iedereen", () => {
    expect(labAan("inbox-naar-nul", A, parseLabs({ "inbox-naar-nul": { fase: "uit", testers: [A], uit: [] } }))).toBe(false);
    const testers = parseLabs({ "inbox-naar-nul": { fase: "testers", testers: [A], uit: [] } });
    expect(labAan("inbox-naar-nul", A, testers)).toBe(true);
    expect(labAan("inbox-naar-nul", B, testers)).toBe(false);
    const iedereen = parseLabs({ "inbox-naar-nul": { fase: "iedereen", testers: [], uit: [B] } });
    expect(labAan("inbox-naar-nul", A, iedereen)).toBe(true);
    expect(labAan("inbox-naar-nul", B, iedereen)).toBe(false);
  });

  it("zelf uitgezet wint, ook van tester zijn", () => {
    const s = parseLabs({ "inbox-naar-nul": { fase: "testers", testers: [A, B], uit: [B] } });
    expect(labsAan(A, s)).toEqual(["inbox-naar-nul"]);
    expect(labsAan(B, s)).toEqual([]);
    expect(labVoorJou("inbox-naar-nul", B, s)).toBe(true);
    expect(mijnLabs(B, s)).toEqual([expect.objectContaining({ flag: "inbox-naar-nul", aan: false, zelfUitgezet: true })]);
    expect(mijnLabs(C, s)).toEqual([]);
  });

  it("onbekende sleutels tellen niet; een bekende flag zonder instelling staat uit", () => {
    const s = parseLabs({ "bestaat-niet": { fase: "iedereen", testers: [], uit: [] } });
    expect(s).toEqual({});
    expect(labAan("bestaat-niet", A, s)).toBe(false);
    expect(labAan("inbox-naar-nul", A, s)).toBe(false);
    expect(labAan("toString", A, s)).toBe(false);
    expect(labAan("__proto__", A, s)).toBe(false);
  });

  it("ongeldige jsonb: alles uit", () => {
    for (const raw of [null, undefined, "iedereen", 42, [], { "inbox-naar-nul": { fase: "altijd", testers: [], uit: [] } }, { "inbox-naar-nul": { fase: "iedereen", testers: ["geen-id"], uit: [] } }, { "inbox-naar-nul": true }]) {
      expect(parseLabs(raw)).toEqual({});
      expect(labsAan(A, parseLabs(raw))).toEqual([]);
    }
  });

  it("vult ontbrekende lijsten aan en haalt dubbelen weg", () => {
    expect(parseLabs({ "inbox-naar-nul": { fase: "testers", testers: [A, A] } })).toEqual({ "inbox-naar-nul": { fase: "testers", testers: [A], uit: [] } });
  });

  it("een wijziging van een beheerder laat staan wat niet genoemd is", () => {
    expect(pasLabAan(undefined, { fase: "testers" })).toEqual({ fase: "testers", testers: [], uit: [] });
    expect(pasLabAan({ fase: "testers", testers: [A], uit: [B] }, { fase: "iedereen" })).toEqual({ fase: "iedereen", testers: [A], uit: [B] });
    expect(pasLabAan({ fase: "testers", testers: [A], uit: [B] }, { testers: [C, C], uit: [] })).toEqual({ fase: "testers", testers: [C], uit: [] });
  });

  it("een nieuw account krijgt de zijbalk per team meteen; iedereen anders niet", () => {
    expect(labsAan(A, {}, true)).toEqual(["zijbalk-per-team"]);
    expect(labsAan(A, {}, false)).toEqual([]);
    expect(mijnLabs(A, {}, true)).toEqual([expect.objectContaining({ flag: "zijbalk-per-team", aan: true })]);
    const zelfUit = parseLabs({ "zijbalk-per-team": { fase: "uit", testers: [], uit: [A] } });
    expect(labsAan(A, zelfUit, true)).toEqual([]);
    expect(labVoorJou("zijbalk-per-team", A, zelfUit, true)).toBe(true);
    // Een beheerder zet het voor nieuwe accounts uit; testers houden hem.
    const beheerUit = parseLabs({ "zijbalk-per-team": { fase: "testers", testers: [B], uit: [], nieuw: false } });
    expect(labsAan(A, beheerUit, true)).toEqual([]);
    expect(labsAan(B, beheerUit, true)).toEqual(["zijbalk-per-team"]);
  });

  it("het label Labs is er alleen voor testers, niet als iedereen hem heeft", () => {
    expect(isLabTester("dagstart", A, parseLabs({ dagstart: { fase: "testers", testers: [A], uit: [] } }))).toBe(true);
    expect(isLabTester("dagstart", A, parseLabs({ dagstart: { fase: "iedereen", testers: [A], uit: [] } }))).toBe(false);
    expect(isLabTester("zijbalk-per-team", A, {})).toBe(false);
  });

  it("onthoudt per functie dat je de regel zag, ook van de oude Inbox-cookie", () => {
    expect(leesLabsGezien(schrijfLabsGezien(["dagstart", "een-regel", "dagstart"]))).toEqual(["dagstart", "een-regel"]);
    expect(leesLabsGezien("dagstart.bestaat-niet")).toEqual(["dagstart"]);
    expect(leesLabsGezien(undefined, true)).toEqual(["inbox-naar-nul"]);
    expect(leesLabsGezien(undefined)).toEqual([]);
  });

  it("kent deze functies, in deze volgorde", () => {
    expect(LAB_FLAGS).toEqual(["inbox-naar-nul", "alleen-notities", "zijbalk-per-team", "dagstart", "een-regel", "mobiel-duim", "slim-verwijzen", "bord-venster", "lijsten-delen", "sjablonen"]);
  });

  it("zet aan-staande flags in de feedback, en niets als er geen zijn", () => {
    const ctx = { kind: "bug" as const, reporter: "Fay", reference: "hb-1", route: null, serverVersion: "1.0.0", via: "web" as const };
    expect(issueBody("x", { ...ctx, labs: ["inbox-naar-nul"] })).toContain("- Homebase Labs: `inbox-naar-nul`");
    expect(issueBody("x", ctx)).not.toContain("Homebase Labs");
  });
});

const stamp = Date.now();
const asCurrent = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({
  id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email,
});
let beheerder: CurrentUser, tester: CurrentUser, collega: CurrentUser;

const opgeslagen = async () => (await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "labs")))[0]?.value as Record<string, { fase: string; testers: string[]; uit: string[] }> | undefined;

beforeAll(async () => {
  beheerder = asCurrent(await upsertUserFromLogin({ entraOid: null, email: `labs-admin-${stamp}@test.local`, name: "Labs Beheerder", isAdmin: true }));
  tester = asCurrent(await upsertUserFromLogin({ entraOid: null, email: `labs-tester-${stamp}@test.local`, name: "Labs Tester" }));
  collega = asCurrent(await upsertUserFromLogin({ entraOid: null, email: `labs-collega-${stamp}@test.local`, name: "Labs Collega" }));
  // Wie er al was: zonder de functies die alleen een nieuw account meteen krijgt.
  for (const u of [beheerder, tester, collega]) await alsBestaandAccount(u.id);
});

beforeEach(async () => {
  await db.delete(appSettings).where(eq(appSettings.key, "labs"));
});

describe("zetLab (beheer)", () => {
  it("alleen beheerders, en elke wijziging in het beheerlog", async () => {
    await expect(zetLab(tester, "inbox-naar-nul", { fase: "iedereen" })).rejects.toThrow(/beheerders/);
    expect(await opgeslagen()).toBeUndefined();

    await zetLab(beheerder, "inbox-naar-nul", { fase: "testers", testers: [tester.id] });
    expect((await opgeslagen())?.["inbox-naar-nul"]).toEqual({ fase: "testers", testers: [tester.id], uit: [] });
    expect([...(await labsVoor(tester))]).toEqual(["inbox-naar-nul"]);
    expect([...(await labsVoor(collega))]).toEqual([]);
    await expect(vereisLab(collega, "inbox-naar-nul")).rejects.toThrow("Dit zit nog in Homebase Labs");
    await expect(vereisLab(tester, "inbox-naar-nul")).resolves.toBeUndefined();

    const [log] = await db.select().from(auditLog).where(and(eq(auditLog.actorId, beheerder.id), eq(auditLog.action, "labs.aangepast"))).orderBy(desc(auditLog.at)).limit(1);
    expect(log.details).toEqual({ flag: "inbox-naar-nul", voor: null, na: { fase: "testers", testers: [tester.id], uit: [] } });
    // Nog een keer hetzelfde opslaan: geen nieuwe regel.
    const tel = async () => (await db.select().from(auditLog).where(and(eq(auditLog.actorId, beheerder.id), eq(auditLog.action, "labs.aangepast")))).length;
    const voor = await tel();
    await zetLab(beheerder, "inbox-naar-nul", { fase: "testers", testers: [tester.id] });
    expect(await tel()).toBe(voor);
  });

  it("weigert onbekende flags en onbekende gebruikers, en bewaart sleutels die de code niet kent", async () => {
    await expect(zetLab(beheerder, "bestaat-niet", { fase: "iedereen" })).rejects.toThrow(/geen functie/);
    await expect(zetLab(beheerder, "inbox-naar-nul", { testers: ["44444444-4444-4444-8444-444444444444"] })).rejects.toThrow(/bestaan niet/);
    await db.insert(appSettings).values({ key: "labs", value: { "van-later": { fase: "iedereen", testers: [], uit: [] } } });
    await zetLab(beheerder, "inbox-naar-nul", { fase: "iedereen" });
    expect(Object.keys((await opgeslagen()) ?? {}).sort()).toEqual(["inbox-naar-nul", "van-later"]);
  });

  it("telt bij hoeveel mensen hij aan staat", async () => {
    await zetLab(beheerder, "inbox-naar-nul", { fase: "testers", testers: [tester.id, collega.id], uit: [collega.id] });
    const lab = (await labsOverzicht(beheerder)).find((l) => l.flag === "inbox-naar-nul")!;
    expect(lab.aantalAan).toBe(1);
    expect(lab.testers.map((x) => x.id).sort()).toEqual([tester.id, collega.id].sort());
    expect(lab.zelfUitgezet.map((x) => x.id)).toEqual([collega.id]);
    await expect(labsOverzicht(tester)).rejects.toThrow();
  });
});

describe("zelfUitzetten (tester)", () => {
  it("raakt alleen het eigen id en kan weer aan", async () => {
    await zetLab(beheerder, "inbox-naar-nul", { fase: "testers", testers: [tester.id, collega.id] });
    expect(await zelfUitzetten(tester, "inbox-naar-nul")).toEqual({ aan: false });
    expect(await opgeslagen()).toEqual({ "inbox-naar-nul": { fase: "testers", testers: [tester.id, collega.id], uit: [tester.id] } });
    // Twee keer uitzetten zet je id er niet twee keer in.
    await zelfUitzetten(tester, "inbox-naar-nul");
    expect((await opgeslagen())?.["inbox-naar-nul"].uit).toEqual([tester.id]);
    expect([...(await labsVoor(collega))]).toEqual(["inbox-naar-nul"]);

    expect(await zelfUitzetten(tester, "inbox-naar-nul", { weerAan: true })).toEqual({ aan: true });
    expect((await opgeslagen())?.["inbox-naar-nul"]).toEqual({ fase: "testers", testers: [tester.id, collega.id], uit: [] });
  });

  it("staat in het beheerlog, één regel per echte wijziging", async () => {
    await zetLab(beheerder, "dagstart", { fase: "testers", testers: [tester.id] });
    await zelfUitzetten(tester, "dagstart");
    await zelfUitzetten(tester, "dagstart");
    await zelfUitzetten(tester, "dagstart", { weerAan: true });
    const log = await db.select({ details: auditLog.details }).from(auditLog).where(and(eq(auditLog.actorId, tester.id), eq(auditLog.action, "labs.zelf"), sql`${auditLog.details}->>'flag' = 'dagstart'`)).orderBy(auditLog.at);
    expect(log.map((l) => l.details)).toEqual([{ flag: "dagstart", aan: false }, { flag: "dagstart", aan: true }]);
    expect(await labsTestVoor(tester)).toEqual(["dagstart"]);
  });

  it("een nieuw account heeft de zijbalk per team, en kan hem uit- en weer aanzetten", async () => {
    const nieuw = asCurrent(await upsertUserFromLogin({ entraOid: null, email: `labs-nieuw-${stamp}@test.local`, name: "Labs Nieuw" }));
    expect([...(await labsVoor(nieuw))]).toEqual(["zijbalk-per-team"]);
    expect(await labVoor(collega, "zijbalk-per-team")).toBe(false);
    expect(await zelfUitzetten(nieuw, "zijbalk-per-team")).toEqual({ aan: false });
    expect(await labVoor(nieuw, "zijbalk-per-team")).toBe(false);
    expect(await zelfUitzetten(nieuw, "zijbalk-per-team", { weerAan: true })).toEqual({ aan: true });
    const lab = async () => (await labsOverzicht(beheerder)).find((l) => l.flag === "zijbalk-per-team")!;
    expect((await lab()).nieuw).toBe(true);
    expect((await lab()).aantalAan).toBeGreaterThan(0);
    await zetLab(beheerder, "zijbalk-per-team", { nieuw: false });
    expect(await labVoor(nieuw, "zijbalk-per-team")).toBe(false);
    expect(await lab()).toMatchObject({ nieuw: false, aantalAan: 0, fase: "uit" });
    await expect(zelfUitzetten(nieuw, "zijbalk-per-team", { weerAan: true })).rejects.toThrow(/Zelf aanzetten kan niet/);
  });

  it("kan zichzelf niet aanzetten", async () => {
    await zetLab(beheerder, "inbox-naar-nul", { fase: "testers", testers: [tester.id] });
    await expect(zelfUitzetten(collega, "inbox-naar-nul", { weerAan: true })).rejects.toThrow(/Zelf aanzetten kan niet/);
    // Ook niet via een omweg: eerst "uit" en dan "weer aan".
    await zelfUitzetten(collega, "inbox-naar-nul");
    await expect(zelfUitzetten(collega, "inbox-naar-nul", { weerAan: true })).rejects.toThrow(/Zelf aanzetten kan niet/);
    expect([...(await labsVoor(collega))]).toEqual([]);
    expect((await opgeslagen())?.["inbox-naar-nul"].testers).toEqual([tester.id]);
    // Fase uit: ook een oud-tester zet hem niet aan.
    await zetLab(beheerder, "inbox-naar-nul", { fase: "uit" });
    await zelfUitzetten(tester, "inbox-naar-nul");
    await expect(zelfUitzetten(tester, "inbox-naar-nul", { weerAan: true })).rejects.toThrow(/Zelf aanzetten kan niet/);
    // Zonder instelling verandert er niets.
    await db.delete(appSettings).where(eq(appSettings.key, "labs"));
    expect(await zelfUitzetten(tester, "inbox-naar-nul")).toEqual({ aan: false });
    expect(await opgeslagen()).toBeUndefined();
    await expect(zelfUitzetten(tester, "bestaat-niet")).rejects.toThrow(/geen functie/);
  });

  it("bij fase iedereen mag iedereen hem uit- en weer aanzetten", async () => {
    await zetLab(beheerder, "inbox-naar-nul", { fase: "iedereen" });
    await zelfUitzetten(collega, "inbox-naar-nul");
    expect([...(await labsVoor(collega))]).toEqual([]);
    expect(await zelfUitzetten(collega, "inbox-naar-nul", { weerAan: true })).toEqual({ aan: true });
  });

  it("is atomair: tegelijk klikken en tegelijk beheren verliest niets", async () => {
    const mensen = await Promise.all(
      Array.from({ length: 8 }, (_, i) => upsertUserFromLogin({ entraOid: null, email: `labs-veel-${i}-${stamp}@test.local`, name: `Labs ${i}` })),
    );
    await zetLab(beheerder, "inbox-naar-nul", { fase: "iedereen" });
    await Promise.all([
      ...mensen.map((m) => zelfUitzetten(asCurrent(m), "inbox-naar-nul")),
      zetLab(beheerder, "inbox-naar-nul", { testers: [tester.id] }),
    ]);
    const s = (await opgeslagen())?.["inbox-naar-nul"];
    expect(s?.uit.sort()).toEqual(mensen.map((m) => m.id).sort());
    expect(s?.testers).toEqual([tester.id]);
  });
});

describe("API en MCP", () => {
  it("admin_set_lab alleen voor beheerders, met namen of e-mailadressen", async () => {
    expect(toolsFor(tester).some((t) => t.name === "admin_set_lab")).toBe(false);
    await expect(runTool(tester, "admin_set_lab", { flag: "inbox-naar-nul", fase: "iedereen" })).rejects.toMatchObject({ status: 404 });
    await expect(runTool(beheerder, "admin_set_lab", { flag: "bestaat-niet", fase: "iedereen" })).rejects.toMatchObject({ status: 400 });

    const r = (await runTool(beheerder, "admin_set_lab", { flag: "inbox-naar-nul", fase: "testers", testers: [tester.email, "Labs Collega"] })) as { fase: string; testers: { id: string }[]; aantalAan: number };
    expect(r.fase).toBe("testers");
    expect(r.testers.map((x) => x.id).sort()).toEqual([tester.id, collega.id].sort());
    expect(r.aantalAan).toBe(2);
    const overzicht = (await runTool(beheerder, "admin_overview", {})) as { labs: { flag: string }[] };
    expect(overzicht.labs.map((l) => l.flag)).toEqual([...LAB_FLAGS]);
  });

  it("get_settings toont wat je uitprobeert; update_settings zet het alleen voor jezelf uit", async () => {
    expect(((await runTool(collega, "get_settings", {})) as { labs: unknown[] }).labs).toEqual([]);
    await zetLab(beheerder, "inbox-naar-nul", { fase: "testers", testers: [tester.id] });
    expect(((await runTool(tester, "get_settings", {})) as { labs: unknown[] }).labs).toEqual([
      { flag: "inbox-naar-nul", name: "Inbox naar nul", description: expect.any(String), on: true, turnedOffByMe: false },
    ]);
    const r = (await runTool(tester, "update_settings", { labs: { "inbox-naar-nul": false } })) as { labs: { on: boolean; turnedOffByMe: boolean }[] };
    expect(r.labs).toEqual([expect.objectContaining({ on: false, turnedOffByMe: true })]);
    await expect(runTool(collega, "update_settings", { labs: { "inbox-naar-nul": true } })).rejects.toMatchObject({ status: 403 });
    expect([...(await labsVoor(collega))]).toEqual([]);
  });
});
