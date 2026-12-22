import { beforeAll, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { alsBestaandAccount } from "./bestaand-account";
import { createSharedSpace } from "./team-maken";
import { db } from "@/db";
import { appSettings, pages, users } from "@/db/schema";
import { AccessError, ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { runTool } from "@/lib/api/tools";
import { localParts } from "@/lib/automation-model";
import { getDatabase, myTasks } from "@/lib/databases";
import { nieuwAccount, NIEUW_DAGEN, rondleidingStap, rondleidingVoor, rondleidingWeg } from "@/lib/nieuw-account";
import { notesDatabaseFor } from "@/lib/notes";
import { setSharedSpaceMember, setTeamLead } from "@/lib/spaces";
import { pasStartpakketToe, startpakketVan, zetStartpakket } from "@/lib/startpakket";
import { datumVan, leesRegel, pakketUitTekst, standaardPakket, tekstVanPakket, verdeelStappen } from "@/lib/startpakket-model";
import { createTestUser } from "@/lib/test-users";

const stamp = Date.now();
let n = 0;
const nieuw = async (naam: string, extra: { isAdmin?: boolean } = {}): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `sp-${++n}-${stamp}@test.local`, name: naam, ...extra });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
const lijsten = async (u: CurrentUser) => {
  const d = await getDatabase(u, await notesDatabaseFor(u));
  return d.schema.properties.find((p) => p.name === "Categorie")!.options!.map((o) => o.name);
};
const todos = async (u: CurrentUser) => (await myTasks(u)).filter((x) => x.kind === "todo").map((x) => ({ titel: x.title, dag: x.day }));
const privePaginas = async (u: CurrentUser) =>
  (await db.select({ title: pages.title }).from(pages).where(and(eq(pages.spaceId, (await ensurePrivateSpace(u)).id), eq(pages.kind, "page"), isNull(pages.deletedAt)))).map((p) => p.title);

let admin: CurrentUser, lead: CurrentUser;
beforeAll(async () => {
  admin = await nieuw("Beheer", { isAdmin: true });
  lead = await nieuw("Lead");
  await alsBestaandAccount(lead.id);
});

const team = async (naam: string) => {
  const s = await createSharedSpace(admin, `${naam} ${stamp}-${++n}`);
  await setSharedSpaceMember(admin, s.id, lead.id, "full");
  await setTeamLead(admin, s.id, lead.id, true);
  return s.id;
};

describe("startpakket: het pure deel", () => {
  it("leidt een voorstel af van de naam, en laat andere teams leeg", () => {
    expect(standaardPakket("Marketing").lijsten.map((l) => l.naam)).toEqual(["Instagram", "TikTok", "Fotoshoots"]);
    const stage = standaardPakket("Stagiairs 2027");
    expect(stage.lijsten.map((l) => l.naam)).toEqual(["School", "Stagedoelen"]);
    expect(stage.stappen).toHaveLength(1);
    expect(standaardPakket("Klantenservice")).toEqual({ aan: true, lijsten: [], welkom: null, stappen: [] });
  });

  it("leest de dag voor een regel, en verdeelt regels zonder dag over de eerste werkweek", () => {
    expect(leesRegel("Dag 3: Kennismaken")).toEqual({ dag: 3, tekst: "Kennismaken" });
    expect(leesRegel("dag 12 - Terugblik")).toEqual({ dag: 12, tekst: "Terugblik" });
    expect(leesRegel("Dagelijks plannen")).toEqual({ dag: null, tekst: "Dagelijks plannen" });
    expect(leesRegel("Dag 99: Te ver")).toEqual({ dag: null, tekst: "Dag 99: Te ver" });
    expect(verdeelStappen(["a", "b", "", "c", "d", "e"]).map((s) => s.dag)).toEqual([1, 2, 3, 4, 5]);
    expect(verdeelStappen(["a", "Dag 5: b"])).toEqual([{ tekst: "a", dag: 1 }, { tekst: "b", dag: 5 }]);
  });

  it("telt werkdagen: in het weekend beginnen is maandag, en een sluitingsdag telt niet mee", () => {
    const cal = { workdays: true, closures: new Set(["2026-12-25"]) };
    expect(datumVan("2026-12-23", 1, cal)).toBe("2026-12-23");
    expect(datumVan("2026-12-23", 3, cal)).toBe("2026-12-28");
    expect(datumVan("2026-12-19", 1, cal)).toBe("2026-12-21");
    expect(datumVan("2026-12-19", 2, cal)).toBe("2026-12-22");
  });

  it("de velden op het scherm geven hetzelfde pakket terug", () => {
    const p = pakketUitTekst({ aan: true, lijsten: "Reels\n Acties (to-do)\nreels\n", stappen: "Dag 2: Studio\nMail lezen", welkomTitel: "", welkomTekst: "Hoi" });
    expect(p).toEqual({ aan: true, lijsten: [{ naam: "Reels", soort: "notities" }, { naam: "Acties", soort: "todo" }], stappen: [{ tekst: "Studio", dag: 2 }, { tekst: "Mail lezen", dag: 3 }], welkom: { titel: "Welkom", tekst: "Hoi" } });
    expect(pakketUitTekst(tekstVanPakket(p))).toEqual(p);
  });
});

describe("startpakket: wie mag wat (besluit 23)", () => {
  it("eerst een beheerder, daarna ook de teamlead van dit team; verder niemand", async () => {
    const id = await team("Marketing");
    const lid = await nieuw("Lid");
    await setSharedSpaceMember(admin, id, lid.id, "full");
    const pakket = { aan: true, lijsten: [{ naam: "Reels", soort: "notities" as const }], welkom: null, stappen: [] };

    expect(await startpakketVan(lead, id)).toMatchObject({ eigen: false, magAanpassen: false });
    await expect(zetStartpakket(lead, id, pakket)).rejects.toThrow(/Een beheerder slaat/);
    await expect(startpakketVan(lid, id)).rejects.toBeInstanceOf(AccessError);
    await expect(zetStartpakket(lid, id, pakket)).rejects.toBeInstanceOf(AccessError);

    await zetStartpakket(admin, id, pakket);
    expect(await startpakketVan(lead, id)).toMatchObject({ eigen: true, magAanpassen: true, pakket });
    await zetStartpakket(lead, id, { ...pakket, lijsten: [] });
    await expect(zetStartpakket(lid, id, pakket)).rejects.toBeInstanceOf(AccessError);
    // Teamlead van dit team is geen teamlead van een ander.
    const ander = await createSharedSpace(admin, `Ander ${stamp}`);
    await zetStartpakket(admin, ander.id, pakket);
    await expect(startpakketVan(lead, ander.id)).rejects.toBeInstanceOf(AccessError);
  });

  it("kan ook via de API, met dezelfde rechten", async () => {
    const id = await team("Marketing");
    expect(await runTool(admin, "get_starter_pack", { team: id })).toMatchObject({ saved: false, canEdit: true, lists: [{ name: "Instagram", type: "note" }, { name: "TikTok" }, { name: "Fotoshoots" }] });
    await expect(runTool(lead, "set_starter_pack", { team: id, lists: [], todos: [] })).rejects.toThrow(/Een beheerder slaat/);
    await runTool(admin, "set_starter_pack", { team: id, lists: [{ name: "Acties", type: "task" }], todos: [{ title: "Studio bekijken", day: 2 }] });
    expect(await runTool(lead, "get_starter_pack", { team: id })).toMatchObject({ saved: true, canEdit: true, enabled: true, lists: [{ name: "Acties", type: "task" }], welcomePage: null, todos: [{ title: "Studio bekijken", day: 2 }] });
    await expect(runTool(await nieuw("Buiten"), "get_starter_pack", { team: id })).rejects.toThrow();
  });
});

describe("startpakket toepassen", () => {
  it("een nieuwe collega krijgt het precies één keer, ook bij twee keer tegelijk en na weg en weer terug", async () => {
    const id = await team("Marketing");
    await zetStartpakket(admin, id, { aan: true, lijsten: [{ naam: "Reels", soort: "notities" }, { naam: "Algemeen", soort: "notities" }], welkom: { titel: "Welkom bij het team", tekst: "Fijn dat je er bent." }, stappen: [{ tekst: "Studio bekijken", dag: 1 }] });
    const u = await nieuw("Nieuw");
    expect(await privePaginas(u)).toEqual([]);
    await setSharedSpaceMember(admin, id, u.id, "edit");
    expect(await lijsten(u)).toEqual(["To-do", "Algemeen", "Reels"]);
    expect(await privePaginas(u)).toEqual(["Welkom bij het team"]);
    expect((await todos(u)).map((x) => x.titel)).toEqual(["Studio bekijken"]);

    expect(await Promise.all([pasStartpakketToe(u.id, id), pasStartpakketToe(u.id, id)])).toEqual([false, false]);
    await setSharedSpaceMember(admin, id, u.id, null);
    await setSharedSpaceMember(admin, id, u.id, "edit");
    expect(await lijsten(u)).toHaveLength(3);
    expect(await privePaginas(u)).toHaveLength(1);
    expect(await todos(u)).toHaveLength(1);

    const v = await nieuw("Tegelijk");
    expect((await Promise.all([pasStartpakketToe(v.id, id), pasStartpakketToe(v.id, id)])).filter(Boolean)).toHaveLength(1);
    expect(await todos(v)).toHaveLength(1);
  });

  it("een bestaande collega merkt niets", async () => {
    const id = await team("Marketing");
    const oud = await nieuw("Al lang hier");
    await alsBestaandAccount(oud.id);
    const voor = [await lijsten(oud), await privePaginas(oud), await todos(oud), await nieuwAccount(oud.id)];
    await setSharedSpaceMember(admin, id, oud.id, "edit");
    // Ook opnieuw inloggen verandert niets.
    await upsertUserFromLogin({ entraOid: null, email: oud.email, name: oud.name });
    expect([await lijsten(oud), await privePaginas(oud), await todos(oud), await nieuwAccount(oud.id)]).toEqual(voor);
    expect(await rondleidingVoor(oud)).toBeNull();
    const [rij] = await db.select({ a: users.showAssigned, t: users.tourDoneAt }).from(users).where(eq(users.id, oud.id));
    expect(rij).toEqual({ a: true, t: null });
  });

  it("uit, of te lang na de start: niets", async () => {
    const id = await team("Marketing");
    await zetStartpakket(admin, id, { ...standaardPakket("Marketing"), aan: false });
    const u = await nieuw("Uit");
    await setSharedSpaceMember(admin, id, u.id, "edit");
    expect(await lijsten(u)).toEqual(["To-do", "Algemeen"]);

    const laat = await nieuw("Laat");
    const nu = (await nieuwAccount(laat.id))!;
    await db.update(appSettings).set({ value: { ...nu, sinds: new Date(Date.now() - (NIEUW_DAGEN + 1) * 86_400_000).toISOString() } }).where(eq(appSettings.key, `nieuw:${laat.id}`));
    await setSharedSpaceMember(admin, await team("Marketing"), laat.id, "edit");
    expect(await lijsten(laat)).toEqual(["To-do", "Algemeen"]);
    expect(await rondleidingVoor(laat)).toBeNull();
  });

  it("een testgebruiker met een team ziet hetzelfde als een echte nieuwe collega", async () => {
    const id = await team("Stagiairs");
    const { id: uid } = await createTestUser(admin, { name: `Test ${stamp}`, teams: [{ spaceId: id, level: "edit" }] } as never);
    const u = (await db.query.users.findFirst({ where: eq(users.id, uid) }))! as CurrentUser;
    expect(await lijsten(u)).toEqual(["To-do", "Algemeen", "School", "Stagedoelen"]);
    expect((await todos(u)).some((x) => /stagedoelen/i.test(x.titel) && x.dag! >= localParts(new Date()).day)).toBe(true);
  });
});

describe("rondleiding op Mijn werk", () => {
  it("wijst naar een bord van je team, onthoudt wat klaar is en stopt als alles klaar of weggeklikt is", async () => {
    const u = await nieuw("Rond");
    expect(await rondleidingVoor(u)).toMatchObject({ klaar: [], team: null });
    const id = await team("Marketing");
    await setSharedSpaceMember(admin, id, u.id, "edit");
    expect((await rondleidingVoor(u))!.team!.href).toBe(`/ruimte/${id}`);
    const { createDatabase } = await import("@/lib/databases");
    const bord = await createDatabase(admin, { spaceId: id }, { title: "Campagnes", template: "bord" });
    expect((await rondleidingVoor(u))!.team!.href).toBe(`/p/${bord.id}`);

    await rondleidingStap(u, "todo");
    await rondleidingStap(u, "todo");
    expect((await rondleidingVoor(u))!.klaar).toEqual(["todo"]);
    await rondleidingWeg(u, true);
    expect(await rondleidingVoor(u)).toBeNull();
    await rondleidingWeg(u, false);
    await rondleidingStap(u, "bord");
    await rondleidingStap(u, "telefoon");
    expect(await rondleidingVoor(u)).toBeNull();
  });
});
