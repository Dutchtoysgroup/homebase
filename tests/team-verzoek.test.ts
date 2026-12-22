import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createSharedSpace } from "./team-maken";
import { db } from "@/db";
import { appSettings, notifications, spaceMembers } from "@/db/schema";
import { AccessError, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { runTool } from "@/lib/api/tools";
import { listNotifications } from "@/lib/notifications";
import { createSharedSpace as maakTeam, setSharedSpaceMember, setTeamLead } from "@/lib/spaces";
import { behandelVerzoek, openVerzoeken, teamKeuze, trekVerzoekIn, vraagTeam } from "@/lib/team-verzoek";

const stamp = Date.now();
let n = 0;
const mk = async (naam: string, isAdmin = false): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `tv-${++n}-${stamp}@test.local`, name: naam, isAdmin });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
const lidVan = async (u: CurrentUser, teamId: string) => (await db.select().from(spaceMembers).where(and(eq(spaceMembers.spaceId, teamId), eq(spaceMembers.userId, u.id))))[0] ?? null;
const verzoekMeldingen = async (u: CurrentUser) => (await listNotifications(u)).filter((m) => m.kind === "teamRequest");

let admin: CurrentUser, lead: CurrentUser, lid: CurrentUser, andereLead: CurrentUser;
let marketing: string, inkoop: string;

beforeAll(async () => {
  [admin, lead, lid, andereLead] = [await mk("Beheer", true), await mk("Lead"), await mk("Lid"), await mk("Andere lead")];
  marketing = (await createSharedSpace(admin, `Marketing ${stamp}`)).id;
  inkoop = (await createSharedSpace(admin, `Inkoop ${stamp}`)).id;
  await setSharedSpaceMember(admin, marketing, lead.id, "full");
  await setTeamLead(admin, marketing, lead.id, true);
  await setSharedSpaceMember(admin, marketing, lid.id, "full");
  await setSharedSpaceMember(admin, inkoop, andereLead.id, "full");
  await setTeamLead(admin, inkoop, andereLead.id, true);
});

describe("team maken is voor beheerders (besluit 21)", () => {
  it("in de functie, en dus ook in de app en de API", async () => {
    await expect(maakTeam(lead, "Stiekem")).rejects.toThrow(/Alleen een beheerder/);
    await expect(runTool(lead, "create_shared_space", { name: "Stiekem" })).rejects.toThrow(/Alleen een beheerder/);
    expect((await maakTeam(admin, `Nieuw ${stamp}`)).id).toBeTruthy();
  });
});

describe("Bij welk team hoor je? (besluit 22)", () => {
  it("vragen, melding bij teamlead en beheerder, goedkeuren maakt lid", async () => {
    const u = await mk("Nieuw");
    expect((await teamKeuze(u)).teams.map((s) => s.id)).toEqual(expect.arrayContaining([marketing, inkoop]));
    const v = await vraagTeam(u, marketing);
    // Nog een keer klikken: hetzelfde verzoek, geen tweede melding.
    expect((await vraagTeam(u, marketing)).id).toBe(v.id);
    for (const wie of [lead, admin]) {
      const m = (await verzoekMeldingen(wie)).filter((x) => x.details?.verzoek === v.id);
      expect(m).toHaveLength(1);
      expect(m[0]).toMatchObject({ read: false, actorName: "Nieuw", spaceName: `Marketing ${stamp}` });
    }
    expect((await verzoekMeldingen(lid)).length + (await verzoekMeldingen(andereLead)).length).toBe(0);
    expect((await openVerzoeken(lead)).map((x) => x.id)).toContain(v.id);
    expect((await openVerzoeken(andereLead)).map((x) => x.id)).not.toContain(v.id);

    const uit = await Promise.all([behandelVerzoek(lead, v.id, true), behandelVerzoek(lead, v.id, true), behandelVerzoek(admin, v.id, false)]);
    expect(uit.filter((x) => !x.al)).toHaveLength(1);
    expect(new Set(uit.map((x) => x.status)).size).toBe(1);
    // Wie het eerst klikte, telt; daarna ligt het vast (of kan het met "Toch goedkeuren").
    if (uit[0].status === "afgewezen") await behandelVerzoek(lead, v.id, true, { toch: true });
    expect(await lidVan(u, marketing)).toMatchObject({ level: "edit", role: "member" });
    expect((await teamKeuze(u)).zonderTeam).toBe(false);
    expect((await listNotifications(u)).some((m) => m.kind === "space")).toBe(true);
    expect((await verzoekMeldingen(admin)).find((x) => x.details?.verzoek === v.id)).toMatchObject({ read: true });
    await expect(vraagTeam(u, inkoop)).rejects.toThrow(/al in een team/);
  });

  it("alleen de teamlead van dat team of een beheerder beslist, en nooit over een eigen verzoek", async () => {
    const u = await mk("Streng");
    const v = await vraagTeam(u, marketing);
    for (const wie of [u, lid, andereLead]) await expect(behandelVerzoek(wie, v.id, true)).rejects.toBeInstanceOf(AccessError);
    expect(await lidVan(u, marketing)).toBeNull();

    // Een beheerder zonder team vraagt het net zo goed aan een ander (geen achterdeur naar een team, regel 5).
    const baas = await mk("Baas", true);
    const eigen = await vraagTeam(baas, marketing);
    await expect(behandelVerzoek(baas, eigen.id, true)).rejects.toThrow(/iemand anders/);
    expect((await openVerzoeken(baas)).map((x) => x.id)).not.toContain(eigen.id);
    expect(await lidVan(baas, marketing)).toBeNull();
  });

  it("intrekken en van team wisselen: de teamlead ziet dat er niets meer te doen is", async () => {
    const u = await mk("Twijfel");
    const v = await vraagTeam(u, marketing);
    expect(await trekVerzoekIn(u)).toEqual({ status: "ingetrokken" });
    expect(await trekVerzoekIn(u)).toEqual({ status: "ingetrokken" });
    const r = await behandelVerzoek(lead, v.id, true);
    expect(r).toMatchObject({ al: true, status: "ingetrokken" });
    expect(r.tekst).toMatch(/Twijfel heeft het verzoek/);
    expect(await lidVan(u, marketing)).toBeNull();

    const w = await vraagTeam(u, marketing);
    // De melding van het ingetrokken verzoek maakt plaats voor de nieuwe.
    expect((await verzoekMeldingen(lead)).filter((m) => m.actorName === "Twijfel").map((m) => m.details?.verzoek)).toEqual([w.id]);
    const x = await vraagTeam(u, inkoop);
    await expect(behandelVerzoek(lead, w.id, true)).rejects.toThrow(/niet meer/);
    expect((await behandelVerzoek(andereLead, x.id, true)).status).toBe("goedgekeurd");
    expect(await lidVan(u, marketing)).toBeNull();
    expect(await lidVan(u, inkoop)).toBeTruthy();
  });

  it("afwijzen meldt het netjes, en kan terug met Toch goedkeuren", async () => {
    const u = await mk("Nee");
    const v = await vraagTeam(u, marketing);
    expect(await behandelVerzoek(lead, v.id, false)).toMatchObject({ al: false, status: "afgewezen" });
    expect((await verzoekMeldingen(u))[0]).toMatchObject({ details: { antwoord: true, status: "afgewezen" } });
    expect((await teamKeuze(u)).verzoek).toMatchObject({ status: "afgewezen" });
    expect(await behandelVerzoek(lead, v.id, true)).toMatchObject({ al: true, status: "afgewezen" });
    expect(await behandelVerzoek(lead, v.id, true, { toch: true })).toMatchObject({ al: false, status: "goedgekeurd" });
    expect(await lidVan(u, marketing)).toBeTruthy();
  });

  it("intussen gewoon toegevoegd: het verzoek is klaar en de rechten blijven", async () => {
    const u = await mk("Toegevoegd");
    const v = await vraagTeam(u, marketing);
    await setSharedSpaceMember(lead, marketing, u.id, "read");
    expect(await behandelVerzoek(admin, v.id, true)).toMatchObject({ al: true, status: "goedgekeurd" });
    expect(await lidVan(u, marketing)).toMatchObject({ level: "read" });
  });

  it("kan ook via de API", async () => {
    const u = await mk("Via API");
    const eigen = (await runTool(u, "get_team_requests", {})) as { own: { withoutTeam: boolean; teams: { name: string }[] }; toAnswer: unknown[] };
    expect(eigen.own.withoutTeam).toBe(true);
    expect(eigen.toAnswer).toEqual([]);
    const v = (await runTool(u, "request_team", { team: `marketing ${stamp}` })) as { id: string; status: string };
    expect(v.status).toBe("open");
    await expect(runTool(u, "answer_team_request", { requestId: v.id, approve: true })).rejects.toThrow(/teamlead/);
    expect(((await runTool(lead, "get_team_requests", {})) as { toAnswer: { requestId: string }[] }).toAnswer.map((x) => x.requestId)).toContain(v.id);
    expect(await runTool(u, "cancel_team_request", {})).toEqual({ status: "ingetrokken" });
    expect(await runTool(lead, "answer_team_request", { requestId: v.id, approve: true })).toMatchObject({ already: true, status: "ingetrokken" });
    // Wie al een team heeft, krijgt geen lijst met teams.
    expect(((await runTool(lid, "get_team_requests", {})) as typeof eigen).own).toMatchObject({ withoutTeam: false, teams: [] });
  });

  it("schrijft alleen in bestaande tabellen: één regel per persoon", async () => {
    const u = await mk("Opslag");
    await vraagTeam(u, marketing);
    await vraagTeam(u, inkoop);
    expect(await db.select().from(appSettings).where(eq(appSettings.key, `teamverzoek:${u.id}`))).toHaveLength(1);
    expect((await db.select({ k: notifications.kind }).from(notifications).where(eq(notifications.actorId, u.id))).every((x) => x.k === "teamRequest")).toBe(true);
  });
});
