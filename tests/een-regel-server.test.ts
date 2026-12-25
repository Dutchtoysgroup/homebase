import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { notifications, pages } from "@/db/schema";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { runTool } from "@/lib/api/tools";
import { localParts } from "@/lib/automation-model";
import { setBoardRule } from "@/lib/boards";
import { createDatabase, getDatabase } from "@/lib/databases";
import { addDays, type Props } from "@/lib/db-model";
import { bordenMet, maakRegelItem, regelBron } from "@/lib/een-regel";

const stamp = Date.now();
let ann: CurrentUser, nikita: CurrentUser, bob: CurrentUser;
let bord: string, prive: string;
let kolom: { groep: string; persoon: string; dag: string };
let groepen: { id: string; name: string }[];

const gebruiker = async (naam: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `regel-${naam.toLowerCase()}-${stamp}@test.local`, name: `${naam} Regel` });
  const user = { id: u.id, isAdmin: false, active: u.active, name: u.name, email: u.email };
  await ensurePrivateSpace(user);
  return user;
};
const rij = async (id: string) => (await db.select().from(pages).where(eq(pages.id, id)))[0]!;
const aantal = async () => (await db.select({ id: pages.id }).from(pages).where(and(eq(pages.parentId, bord), eq(pages.kind, "row")))).length;

beforeAll(async () => {
  [ann, nikita, bob] = [await gebruiker("Ann"), await gebruiker("Nikita"), await gebruiker("Bob")];
  const { id: spaceId } = await ensurePrivateSpace(ann);
  bord = (await createDatabase(ann, { spaceId }, { title: `Campagnes ${stamp}`, template: "bord" })).id;
  prive = (await createDatabase(ann, { spaceId }, { title: `Alleen Ann ${stamp}`, template: "bord" })).id;
  await sharePage(ann, bord, nikita.id, "edit");
  await sharePage(ann, bord, bob.id, "read");
  const { schema } = await getDatabase(ann, bord);
  const p = (type: string) => schema.properties.find((x) => x.type === type)!.id;
  kolom = { groep: schema.board!.groupProperty, persoon: p("person"), dag: p("date") };
  groepen = schema.properties.find((x) => x.id === kolom.groep)!.options!;
});

describe("welke borden en collega's je kunt noemen", () => {
  it("alleen borden waar je items op mag zetten, met de groep en de kolommen", async () => {
    const van = async (u: CurrentUser) => (await regelBron(u)).borden.filter((b) => [bord, prive].includes(b.id)).map((b) => b.id).sort();
    expect(await van(ann)).toEqual([bord, prive].sort());
    expect(await van(nikita)).toEqual([bord]);
    expect(await van(bob)).toEqual([]);
    expect((await regelBron(ann)).borden.find((b) => b.id === bord)?.groepen?.map((g) => g.id)).toEqual(groepen.map((g) => g.id));
    expect((await regelBron(ann)).borden.find((b) => b.id === bord)).toMatchObject({ groep: groepen[0]!.name, dag: true, persoon: true });
  });

  it("een groep of kolom die voor jou op slot is, telt niet mee", async () => {
    await setBoardRule(ann, bord, { targetType: "group", targetId: groepen[0]!.id, viewers: null, editors: [ann.id] });
    await setBoardRule(ann, bord, { targetType: "column", targetId: kolom.dag, viewers: null, editors: [ann.id] });
    const b = (await regelBron(nikita)).borden.find((x) => x.id === bord)!;
    expect(b).toMatchObject({ groep: groepen[1]!.name, dag: false });
    await expect(maakRegelItem(nikita, { boardId: bord, title: "Met datum", deadline: "2026-12-25" })).rejects.toThrow("datum");
    const r = await maakRegelItem(nikita, { boardId: bord, title: "Zonder datum" });
    expect(((await rij(r.id)).props as Props)[kolom.groep]).toBe(groepen[1]!.id);
    for (const [targetType, targetId] of [["group", groepen[0]!.id], ["column", kolom.dag]]) await setBoardRule(ann, bord, { targetType, targetId, viewers: null, editors: null });
  });

  it("bij welke borden een collega kan, en alleen over borden die jij zelf ziet", async () => {
    expect(await bordenMet(ann, nikita.id, [bord, prive])).toEqual([bord]);
    expect(await bordenMet(nikita, ann.id, [bord, prive])).toEqual([bord]);
  });
});

describe("het item maken", () => {
  it("met datum en collega, die een melding krijgt", async () => {
    const r = await maakRegelItem(ann, { boardId: bord, title: "Banner checken", deadline: "2026-12-25T14:00", people: [nikita.id] });
    const row = await rij(r.id);
    expect(row.title).toBe("Banner checken");
    expect(row.props as Props).toMatchObject({ [kolom.groep]: groepen[0]!.id, [kolom.persoon]: [nikita.id], [kolom.dag]: { start: "2026-12-25T14:00" } });
    const meldingen = await db.select().from(notifications).where(and(eq(notifications.userId, nikita.id), eq(notifications.pageId, r.id)));
    expect(meldingen.map((m) => m.kind)).toEqual(["assigned"]);
  });

  it("wie er niet bij kan: er komt niets, en er wordt niets gedeeld", async () => {
    const voor = await aantal();
    await expect(maakRegelItem(ann, { boardId: prive, title: "Stiekem", people: [nikita.id] })).rejects.toThrow("toegang");
    await expect(maakRegelItem(bob, { boardId: bord, title: "Mag niet" })).rejects.toThrow("geen items");
    await expect(maakRegelItem(nikita, { boardId: prive, title: "Mag niet" })).rejects.toThrow();
    expect(await aantal()).toBe(voor);
    expect(await bordenMet(ann, nikita.id, [prive])).toEqual([]);
  });
});

describe("Snel vastleggen en de API", () => {
  it("quick_capture met boardId maakt een item; de rest van de tekst komt in het item", async () => {
    const r = (await runTool(ann, "quick_capture", { target: "note", text: "Banner nakijken morgen !hoog\nLet op de prijs", boardId: bord, assignees: [nikita.id] })) as { id: string; kind: string; recognized: unknown };
    const morgen = addDays(localParts(new Date()).day, 1);
    expect(r).toMatchObject({ kind: "item", recognized: { day: morgen, priority: null } });
    const row = await rij(r.id);
    expect(row.title).toBe("Banner nakijken !hoog");
    expect(JSON.stringify(await runTool(ann, "get_page", { pageId: r.id }))).toContain("Let op de prijs");
    expect((row.props as Props)[kolom.persoon]).toEqual([nikita.id]);
  });

  it("literal en parse: false laten de tekst staan; collega's zonder bord geven een fout", async () => {
    const lit = (await runTool(ann, "quick_capture", { target: "todo", text: "Nummer Morgen", boardId: bord, literal: ["Morgen"] })) as { id: string };
    expect((await rij(lit.id)).title).toBe("Nummer Morgen");
    const kaal = (await runTool(ann, "quick_capture", { target: "todo", text: "Bellen vrijdag", boardId: bord, parse: false })) as { id: string };
    expect((await rij(kaal.id)).title).toBe("Bellen vrijdag");
    await expect(runTool(ann, "quick_capture", { target: "todo", text: "Bellen", assignees: [nikita.id] })).rejects.toThrow("bord");
  });
});
