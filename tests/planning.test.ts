import { beforeAll, describe, expect, it } from "vitest";
import { AccessError, ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, saveSchema } from "@/lib/databases";
import { newId, type DbSchema } from "@/lib/db-model";
import { boardSchedule, clearBaseline, closureDays, getBaseline, rescheduleItem, saveBaseline, setClosureDays } from "@/lib/schedule";

/** Fase 2b op de server: sluitingsdagen, basislijn, rooster met kritiek pad, en verzetten met wat erop wacht. */

const stamp = Date.now();
let admin: CurrentUser, ann: CurrentUser, bob: CurrentUser;
let board: string;
const ids: Record<string, string> = {};
let dateId: string;

beforeAll(async () => {
  const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }, isAdmin = false) => ({ id: u.id, isAdmin, active: u.active, name: u.name, email: u.email });
  admin = cu(await upsertUserFromLogin({ entraOid: null, email: `pl-admin-${stamp}@test.local`, name: "Beheer" }), true);
  ann = cu(await upsertUserFromLogin({ entraOid: null, email: `pl-ann-${stamp}@test.local`, name: "Ann" }));
  bob = cu(await upsertUserFromLogin({ entraOid: null, email: `pl-bob-${stamp}@test.local`, name: "Bob" }));
  const space = (await ensurePrivateSpace(ann)).id;
  board = (await createDatabase(ann, { spaceId: space }, { title: "Project", template: "bord" })).id;
  const s0 = (await getDatabase(ann, board)).schema;
  dateId = s0.properties.find((p) => p.type === "date")!.id;
  const dep = { id: newId("p"), name: "Wacht op", type: "relation", relation: { databaseId: board }, dependsOn: true };
  const lag = { id: newId("p"), name: "Wachttijd", type: "number" };
  const ms = { id: newId("p"), name: "Mijlpaal", type: "checkbox" };
  await saveSchema(ann, board, { ...s0, properties: [...s0.properties.map((p) => (p.id === dateId ? { ...p, name: "Periode" } : p)), dep, lag, ms], schedule: { workdays: true, lagProperty: lag.id, milestoneProperty: ms.id } } as DbSchema);
  const mk = async (title: string, start: string, end: string, deps: string[] = [], l = 0, m = false) =>
    (ids[title] = (await createRow(ann, board, { title, props: { [dateId]: { start, end }, [dep.id]: deps, [lag.id]: l, [ms.id]: m } })).id);
  await mk("Ontwerp", "2027-01-04", "2027-01-06");
  await mk("Prototype", "2027-01-07", "2027-01-13", [ids.Ontwerp]);
  await mk("Handleiding", "2027-01-08", "2027-01-11", [ids.Ontwerp], 1);
  await mk("Lancering", "2027-01-14", "2027-01-14", [ids.Prototype, ids.Handleiding], 0, true);
  await sharePage(ann, board, bob.id, "read");
});

describe("sluitingsdagen", () => {
  it("alleen beheerders; gesorteerd en zonder dubbele", async () => {
    await expect(setClosureDays(ann, [{ date: "2027-01-12", name: "x" }])).rejects.toBeInstanceOf(AccessError);
    const days = await setClosureDays(admin, [{ date: "2027-01-12", name: "Studiedag" }, { date: "2027-01-01", name: "Nieuwjaar" }, { date: "2027-01-12", name: "Studiedag" }]);
    expect(days.map((d) => d.date)).toEqual(["2027-01-01", "2027-01-12"]);
    expect(await closureDays()).toEqual(days);
    await expect(setClosureDays(admin, [{ date: "12-01-2027", name: "" }])).rejects.toBeInstanceOf(AccessError);
  });
});

describe("rooster en verzetten", () => {
  it("geeft per item duur, speling, kritiek en mijlpaal; sluitingsdag telt niet", async () => {
    const s = await boardSchedule(ann, board);
    const by = Object.fromEntries(s.items.map((i) => [i.title, i]));
    expect(s.workdays).toBe(true);
    // 7 t/m 13 januari: do, vr, ma, (di 12 gesloten), wo = 4 werkdagen.
    expect(by.Prototype).toMatchObject({ duration: 4, critical: true, slack: 0 });
    expect(by.Handleiding).toMatchObject({ critical: false, lag: 1 });
    // Ontwerp eindigt wo 6; met 1 werkdag wachten mag Handleiding vr 8 beginnen: precies op tijd.
    expect(by.Handleiding.startsTooEarly).toBe(false);
    expect(by.Lancering.milestone).toBe(true);
    expect(s.end).toBe("2027-01-14");
  });

  it("verzetten schuift wat erop wacht mee, of niet", async () => {
    const r = await rescheduleItem(ann, ids.Ontwerp, { end: "2027-01-08" });
    expect(r.item).toEqual({ id: ids.Ontwerp, start: "2027-01-04", end: "2027-01-08" });
    const moved = Object.fromEntries(r.moved.map((m) => [m.title, m]));
    // Prototype (4 werkdagen) begint ma 11 en eindigt vr 15: di 12 is dicht.
    expect(moved.Prototype).toMatchObject({ start: "2027-01-11", end: "2027-01-15" });
    expect(Object.keys(moved).sort()).toEqual(["Handleiding", "Lancering", "Prototype"]);
    const alone = await rescheduleItem(ann, ids.Ontwerp, { end: "2027-01-11", moveDependents: false });
    expect(alone.moved).toEqual([]);
    await expect(rescheduleItem(bob, ids.Ontwerp, { end: "2027-01-12" })).rejects.toBeInstanceOf(AccessError);
  });
});

describe("basislijn", () => {
  it("vastleggen, afwijking zien en weghalen", async () => {
    await expect(saveBaseline(bob, board)).rejects.toBeInstanceOf(AccessError);
    expect((await saveBaseline(ann, board)).items).toBe(4);
    const base = await getBaseline(bob, board);
    expect(base?.takenBy).toBe("Ann");
    expect(base?.rows[ids.Lancering]).toBeTruthy();
    await rescheduleItem(ann, ids.Lancering, { start: "2027-01-25" });
    const lan = (await boardSchedule(ann, board)).items.find((i) => i.title === "Lancering")!;
    expect(lan.lateVsBaseline).toBeGreaterThan(0);
    await expect(clearBaseline(bob, board)).rejects.toBeInstanceOf(AccessError);
    await clearBaseline(ann, board);
    expect(await getBaseline(ann, board)).toBeNull();
  });
});
