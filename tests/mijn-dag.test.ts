import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { myTasks, quickAddTodo, type Task } from "@/lib/databases";
import { myWorkSections, postponeChoices } from "@/lib/my-work-model";
import { carryOver, nudgeInPlan, parseDayPlan, placeInPlan, planIdsFor, prunePlan, removeFromPlan } from "@/lib/day-plan-model";
import { getDayPlan, setDayPlan } from "@/lib/day-plan";
import { localParts } from "@/lib/automation-model";
import { runTool } from "@/lib/api/tools";

/** 1.60: Mijn dag, je eigen lijst voor vandaag in Mijn werk, zonder dat deadlines veranderen. */

const TODAY = "2026-12-03";
const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, title: id, databaseId: "db", databaseTitle: "Bord", day: null, time: null, statusName: null, statusColor: null, listName: null, listColor: null,
  own: false, source: "assigned", canEdit: true, kind: "item", statusGroup: null, groupName: null, parentId: null, parentTitle: null, forItemId: null, forItemTitle: null,
  ...over,
});

describe("Mijn dag (puur)", () => {
  it("plaatsen, verplaatsen, weghalen en een plek op of neer", () => {
    expect(placeInPlan([], "a")).toEqual(["a"]);
    expect(placeInPlan(["a", "b"], "c", "b")).toEqual(["a", "c", "b"]);
    expect(placeInPlan(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
    expect(placeInPlan(["a", "b"], "a")).toEqual(["b", "a"]);
    expect(removeFromPlan(["a", "b"], "a")).toEqual(["b"]);
    expect(nudgeInPlan(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(nudgeInPlan(["a", "b"], "a", -1)).toEqual(["a", "b"]);
    expect(prunePlan(["a", "x", "b"], new Set(["a", "b"]))).toEqual(["a", "b"]);
  });

  it("geldt alleen voor de dag zelf; van eerder kun je wat nog open is overnemen", () => {
    const plan = { day: "2026-12-02", ids: ["a", "b", "c"] };
    expect(planIdsFor(plan, TODAY)).toEqual([]);
    expect(planIdsFor({ ...plan, day: TODAY }, TODAY)).toEqual(["a", "b", "c"]);
    expect(carryOver(plan, TODAY, new Set(["a", "c"]))).toEqual(["a", "c"]);
    expect(carryOver({ ...plan, day: TODAY }, TODAY, new Set(["a"]))).toEqual([]);
    expect(parseDayPlan({ day: "kapot", ids: [] })).toBeNull();
    expect(parseDayPlan({ day: TODAY, ids: ["a", "a", 3] })).toEqual({ day: TODAY, ids: ["a"] });
  });

  it("geplande taken staan bovenaan in jouw volgorde en niet ook bij hun datum; de deadline blijft", () => {
    const late = task("late", { day: "2026-11-30" });
    const next = task("next", { day: "2026-12-10" });
    const free = task("free");
    const s = myWorkSections([late, next, free], TODAY, ["next", "late"]);
    expect(s[0]!.key).toBe("plan");
    expect(s[0]!.items.map((t) => t.id)).toEqual(["next", "late"]);
    expect(s[0]!.items[1]!.day).toBe("2026-11-30");
    expect(s.find((x) => x.key === "overdue")).toBeUndefined();
    expect(s.find((x) => x.key === "none")!.items.map((t) => t.id)).toEqual(["free"]);
  });

  it("een lege Mijn dag staat er als je hem vraagt (om naartoe te slepen), anders niet", () => {
    expect(myWorkSections([task("a")], TODAY, [])[0]).toMatchObject({ key: "plan", count: 0 });
    expect(myWorkSections([task("a")], TODAY).some((s) => s.key === "plan")).toBe(false);
    expect(myWorkSections([], TODAY, [])).toEqual([]);
  });

  it("een to-do bij een item die je plant, is op Mijn dag een eigen regel", () => {
    const item = task("item");
    const todo = task("todo", { kind: "todo", forItemId: "item", forItemTitle: "item", source: "notes" });
    const s = myWorkSections([item, todo], TODAY, ["todo"]);
    expect(s[0]!.items.map((t) => t.id)).toEqual(["todo"]);
    expect(s.find((x) => x.key === "none")!.under).toEqual({});
  });

  it("snel verzetten: vandaag, morgen en maandag volgende week", () => {
    expect(postponeChoices("2026-12-03").map((c) => c.day)).toEqual(["2026-12-03", "2026-12-04", "2026-12-07"]);
  });
});

describe("Mijn dag (opslaan en API)", () => {
  const stamp = Date.now();
  let me: CurrentUser;
  beforeAll(async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `mijndag-${stamp}@test.local`, name: "Dag" });
    me = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    await ensurePrivateSpace(me);
  });

  it("bewaart je volgorde, laat onbekende ids vallen en verandert de deadline niet", async () => {
    const a = await quickAddTodo(me, "Briefing sturen", null);
    const b = await quickAddTodo(me, "Copy nakijken", "2026-12-20");
    const today = localParts(new Date()).day;
    const saved = await setDayPlan(me, [b.id, "00000000-0000-4000-8000-000000000000", a.id]);
    expect(saved).toEqual({ day: today, ids: [b.id, a.id] });
    expect(await getDayPlan(me)).toEqual(saved);
    expect((await myTasks(me)).find((t) => t.id === b.id)!.day).toBe("2026-12-20");

    const view = (await runTool(me, "get_day_plan", {})) as { items: { id: string; title: string }[] };
    expect(view.items.map((x) => x.title)).toEqual(["Copy nakijken", "Briefing sturen"]);
    const set = (await runTool(me, "set_day_plan", { ids: [a.id] })) as { items: { id: string }[] };
    expect(set.items.map((x) => x.id)).toEqual([a.id]);
    await expect(setDayPlan(me, [], "2020-01-01")).rejects.toThrow(/vandaag/);
  });
});
