import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, spaceMembers, users } from "@/db/schema";
import { emailAliassen, getSpaceAccess, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createTeamSpace } from "@/lib/admin";
import { DesktopLoginError, issueDesktopCode, redeemDesktopCode } from "@/lib/desktop-login";
import { isOudeRoute, oudeLoginActief, oudeLoginDatum, oudeLoginTot, oudeRouteOpen, OUDE_LOGIN_STANDAARD, sessieTelt } from "@/lib/oude-login";
import { createTestUser, listTestUsers, startViewAs, stopViewAs, TEST_EMAIL_DOMAIN, viewTarget } from "@/lib/test-users";

const stamp = Date.now();
const asCurrent = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({
  id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email,
});
const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

afterEach(() => vi.unstubAllEnvs());

describe("koppelen bij inloggen met Microsoft (regel 4)", () => {
  it("koppelt aan het bestaande account van de oude route op e-mail, zonder hoofdlettergevoel, en slaat het entra_oid op", async () => {
    const oud = await upsertUserFromLogin({ entraOid: null, marketingId: `m-${stamp}`, email: `Sanne-${stamp}@Test.local`, name: "Sanne" });
    const nieuw = await upsertUserFromLogin({ entraOid: `oid-sanne-${stamp}`, email: `sanne-${stamp}@test.local`, name: "Sanne de Vries" });
    expect(nieuw.id).toBe(oud.id);
    expect(nieuw.entraOid).toBe(`oid-sanne-${stamp}`);
    expect(nieuw.marketingId).toBe(`m-${stamp}`); // de oude route blijft werken tot 17-12
    // De volgende keer op het entra_oid, ook als het adres intussen anders is.
    const weer = await upsertUserFromLogin({ entraOid: `oid-sanne-${stamp}`, email: `s.devries-${stamp}@test.local`, name: "Sanne" });
    expect(weer.id).toBe(oud.id);
  });

  it("behandelt twee adressen uit EMAIL_ALIASSEN als dezelfde persoon", async () => {
    expect(emailAliassen("casper@bureau.example")).toEqual(["casper@bureau.example"]); // zonder instelling geen aliassen
    vi.stubEnv("EMAIL_ALIASSEN", "casper@bedrijf.example = casper@bureau.example, los@bedrijf.example");
    expect(emailAliassen("Casper@Bureau.example")).toEqual(["casper@bureau.example", "casper@bedrijf.example"]);
    expect(emailAliassen("iemand@bedrijf.example")).toEqual(["iemand@bedrijf.example"]);
    expect(emailAliassen("los@bedrijf.example")).toEqual(["los@bedrijf.example"]);
    const oud = await upsertUserFromLogin({ entraOid: null, marketingId: `casper-${stamp}`, email: "casper@bureau.example", name: "Casper" });
    const viaEntra = await upsertUserFromLogin({ entraOid: `oid-casper-${stamp}`, email: "Casper@Bedrijf.example", name: "Casper" });
    expect(viaEntra.id).toBe(oud.id);
    expect(viaEntra.email).toBe("casper@bureau.example"); // het adres van het account blijft staan
    const rows = await db.select({ id: users.id }).from(users).where(eq(users.email, "casper@bedrijf.example"));
    expect(rows).toHaveLength(0);
  });

  it("maakt van een nieuwe Entra-gebruiker een gewone gebruiker, geen beheerder", async () => {
    const u = await upsertUserFromLogin({ entraOid: `oid-nieuw-${stamp}`, email: `nieuw-${stamp}@test.local`, name: "Nieuw" });
    expect(u.isAdmin).toBe(false);
    expect(u.isTest).toBe(false);
  });
});

describe("melding over de oude inlogroute (regel 6)", () => {
  it("leest OUDE_LOGIN_TOT, met 17-12-2026 als standaard", () => {
    expect(oudeLoginTot(undefined)).toBe(OUDE_LOGIN_STANDAARD);
    expect(oudeLoginTot("")).toBe("2026-12-17");
    expect(oudeLoginTot("morgen")).toBe("2026-12-17");
    expect(oudeLoginTot("2027-01-05")).toBe("2027-01-05");
  });

  it("staat aan tot en met de einddatum, in Nederlandse tijd", () => {
    expect(oudeLoginActief(new Date("2026-12-09T10:00:00Z"), "2026-12-17")).toBe(true);
    expect(oudeLoginActief(new Date("2026-12-16T22:30:00Z"), "2026-12-17")).toBe(true); // 23.30 in Nederland
    const na = new Date("2026-12-16T23:30:00Z"); // 00.30 op de 17e
    expect(oudeLoginActief(na, "2026-12-17")).toBe(false);
    // Vanaf dat moment is de oude route dicht, ook voor lopende sessies; zonder Microsoft-login (lokaal) niet.
    expect(oudeRouteOpen(true, na, "2026-12-17")).toBe(false);
    expect(oudeRouteOpen(false, na, "2026-12-17")).toBe(true);
    for (const via of ["sso", null]) expect(sessieTelt(via, true, na, "2026-12-17")).toBe(false);
    for (const via of ["microsoft-entra-id", "dev"]) expect(sessieTelt(via, true, na, "2026-12-17")).toBe(true);
    expect(sessieTelt("sso", true, new Date("2026-12-16T22:30:00Z"), "2026-12-17")).toBe(true);
  });

  it("is alleen voor de oude route, niet voor wie met Microsoft is ingelogd", () => {
    expect(isOudeRoute("sso")).toBe(true);
    expect(isOudeRoute(undefined)).toBe(true); // sessie van vóór 1.49.0
    expect(isOudeRoute("microsoft-entra-id")).toBe(false);
  });

  it("noemt de dag in de tekst", () => {
    expect(oudeLoginDatum("2026-12-17")).toEqual({ dag: "donderdag", datum: "17-12" });
  });
});

describe("desktop-app neemt de inlogroute van de browser over", () => {
  it("geeft de route mee met de code", async () => {
    const u = await upsertUserFromLogin({ entraOid: `oid-desk-${stamp}`, email: `desk-${stamp}@test.local`, name: "Desk" });
    const { verifier, challenge } = pkce();
    const code = await issueDesktopCode(u.id, challenge, "microsoft-entra-id");
    expect((await redeemDesktopCode(code, verifier)).loginVia).toBe("microsoft-entra-id");
    const p2 = pkce();
    expect((await redeemDesktopCode(await issueDesktopCode(u.id, p2.challenge), p2.verifier)).loginVia).toBeNull();
  });
});

describe("Bekijk als testgebruiker (regel 8)", () => {
  let beheerder: CurrentUser, collega: CurrentUser;
  beforeAll(async () => {
    beheerder = asCurrent(await upsertUserFromLogin({ entraOid: `oid-beh-${stamp}`, email: `beh-${stamp}@test.local`, name: "Beheerder", isAdmin: true }));
    collega = asCurrent(await upsertUserFromLogin({ entraOid: `oid-col-${stamp}`, email: `col-${stamp}@test.local`, name: "Collega" }));
  });

  it("alleen beheerders maken testgebruikers", async () => {
    await expect(createTestUser(collega, { name: "Mag niet" })).rejects.toThrow("beheerders");
    await expect(listTestUsers(collega)).rejects.toThrow("beheerders");
  });

  it("maakt een testgebruiker zonder login, met rechten in een teamruimte, en logt dat", async () => {
    const team = await createTeamSpace(beheerder, `Testteam ${stamp}`);
    const tu = await createTestUser(beheerder, { name: "Test stagiair", teams: [{ spaceId: team.id, level: "comment" }] });
    expect(tu.email.endsWith(`@${TEST_EMAIL_DOMAIN}`)).toBe(true);
    const row = await db.query.users.findFirst({ where: eq(users.id, tu.id) });
    expect(row).toMatchObject({ isTest: true, isAdmin: false, entraOid: null, marketingId: null });
    const [lid] = await db.select().from(spaceMembers).where(and(eq(spaceMembers.spaceId, team.id), eq(spaceMembers.userId, tu.id)));
    expect(lid.level).toBe("comment");
    expect((await getSpaceAccess(asCurrent(row!), team.id)).level).toBe("comment");
    expect((await listTestUsers(beheerder)).map((u) => u.id)).toContain(tu.id);
    const log = await db.select().from(auditLog).where(and(eq(auditLog.subjectUserId, tu.id), eq(auditLog.action, "testgebruiker.gemaakt")));
    expect(log[0]?.actorId).toBe(beheerder.id);

    // Een testgebruiker kan niet in de desktop-app (en niet via een login: geen oid, geen echt adres).
    const { verifier, challenge } = pkce();
    await expect(redeemDesktopCode(await issueDesktopCode(tu.id, challenge), verifier)).rejects.toBeInstanceOf(DesktopLoginError);
    // Inloggen met hetzelfde adres koppelt nooit aan de testgebruiker.
    await expect(upsertUserFromLogin({ entraOid: `oid-tu-${stamp}`, email: tu.email, name: "Iemand" })).rejects.toThrow("niet inloggen");
  });

  it("wisselt naar Bekijk als en terug, en logt elke wissel", async () => {
    const tu = await createTestUser(beheerder, { name: "Kijkje" });
    await expect(startViewAs(collega, tu.id)).rejects.toThrow("beheerders");
    await expect(startViewAs(beheerder, collega.id)).rejects.toThrow("testgebruiker");

    await startViewAs(beheerder, tu.id);
    const real = await db.query.users.findFirst({ where: eq(users.id, beheerder.id) });
    expect(real?.viewingAsId).toBe(tu.id);
    const target = await db.query.users.findFirst({ where: eq(users.id, tu.id) });
    expect(viewTarget(real!, target)?.id).toBe(tu.id);
    // Geen beheerder meer, of de testgebruiker staat uit: dan kijk je weer als jezelf.
    expect(viewTarget({ ...real!, isAdmin: false }, target)).toBeNull();
    expect(viewTarget(real!, { ...target!, active: false })).toBeNull();
    expect(viewTarget(real!, { ...target!, isTest: false })).toBeNull();

    await stopViewAs(beheerder);
    expect((await db.query.users.findFirst({ where: eq(users.id, beheerder.id) }))?.viewingAsId).toBeNull();
    const acties = (await db.select().from(auditLog).where(and(eq(auditLog.actorId, beheerder.id), eq(auditLog.subjectUserId, tu.id)))).map((l) => l.action);
    expect(acties).toEqual(expect.arrayContaining(["bekijkals.gestart", "bekijkals.gestopt"]));
  });
});
