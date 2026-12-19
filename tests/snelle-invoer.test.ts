import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { localParts } from "@/lib/automation-model";
import { runTool } from "@/lib/api/tools";
import { myTasks } from "@/lib/databases";
import { addToDayPlan, getDayPlan, removeFromDayPlan } from "@/lib/day-plan";
import { addDays } from "@/lib/db-model";
import { db } from "@/db";
import { pages } from "@/db/schema";
import { eq } from "drizzle-orm";

/**
 * Batch 1B: één ontleding voor alle ingangen. Snel vastleggen en quick_capture lezen datums en prioriteit (besluit 4
 * en 16), een nieuwe to-do zonder datum kan op Mijn dag (besluit 10 en 42).
 */
describe("snelle invoer: quick_capture en Mijn dag", () => {
  const stamp = Date.now();
  let me: CurrentUser;
  const today = () => localParts(new Date()).day;
  type Saved = { id: string; kind: "note" | "todo"; recognized: { day: string | null; priority: string | null } };
  const titleOf = async (id: string) => (await db.select({ title: pages.title }).from(pages).where(eq(pages.id, id)))[0]?.title;

  beforeAll(async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `snel-${stamp}@test.local`, name: "Snel" });
    me = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    await ensurePrivateSpace(me);
  });

  it('"Box bellen morgen !hoog" wordt een to-do voor morgen met hoge prioriteit, ook als je Notitie kiest', async () => {
    const r = (await runTool(me, "quick_capture", { target: "note", text: "Box bellen morgen !hoog" })) as Saved;
    expect(r.kind).toBe("todo");
    expect(r.recognized).toEqual({ day: addDays(today(), 1), priority: "hoog" });
    const t = (await myTasks(me)).find((x) => x.id === r.id)!;
    expect(t).toMatchObject({ title: "Box bellen", day: addDays(today(), 1), kind: "todo" });
  });

  it("een to-do leest ook alleen een prioriteit; een notitie zonder datum blijft zoals je hem typte", async () => {
    const todo = (await runTool(me, "quick_capture", { target: "todo", text: "Offerte nasturen !!" })) as Saved;
    expect(todo).toMatchObject({ kind: "todo", recognized: { day: null, priority: "hoog" } });
    expect((await myTasks(me)).find((x) => x.id === todo.id)?.title).toBe("Offerte nasturen");
    const note = (await runTool(me, "quick_capture", { target: "note", text: "Idee voor de beurs !hoog\nMeer tekst" })) as Saved;
    expect(note).toMatchObject({ kind: "note", recognized: { day: null, priority: null } });
    expect(await titleOf(note.id)).toBe("Idee voor de beurs !hoog");
  });

  it("parse: false bewaart de tekst precies; oude aanroepen zonder parse blijven werken", async () => {
    const off = (await runTool(me, "quick_capture", { target: "note", text: "Verslag morgen", parse: false })) as Saved;
    expect(off).toMatchObject({ kind: "note", recognized: { day: null, priority: null } });
    expect(await titleOf(off.id)).toBe("Verslag morgen");
    const plain = (await runTool(me, "quick_capture", { target: "todo", text: "Dozen halen" })) as Saved;
    expect(plain).toMatchObject({ kind: "todo", recognized: { day: null, priority: null } });
  });

  it("Mijn dag: toevoegen en weghalen in één stap, twee keer snel achter elkaar gaat niet verloren", async () => {
    const a = (await runTool(me, "add_task", { title: "Eerste", myDay: true })) as { id: string; myDay: boolean };
    const b = (await runTool(me, "add_task", { title: "Tweede", myDay: true })) as { id: string; myDay: boolean };
    expect(a.myDay && b.myDay).toBe(true);
    // Met een datum komt hij niet op Mijn dag.
    const dated = (await runTool(me, "add_task", { title: "Met datum", day: addDays(today(), 3), myDay: true })) as { myDay?: boolean };
    expect(dated.myDay).toBeUndefined();
    await Promise.all([addToDayPlan(me, "00000000-0000-4000-8000-000000000001"), addToDayPlan(me, "00000000-0000-4000-8000-000000000002")]);
    const plan = await getDayPlan(me);
    expect(plan?.day).toBe(today());
    // De volgorde van twee gelijktijdige toevoegingen ligt niet vast, maar geen van beide gaat verloren.
    expect(plan?.ids.slice(0, 2)).toEqual([a.id, b.id]);
    expect([...plan!.ids.slice(2)].sort()).toEqual(["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"]);
    expect(plan?.ids).toHaveLength(4);
    await removeFromDayPlan(me, a.id);
    expect((await getDayPlan(me))?.ids).not.toContain(a.id);
    await expect(addToDayPlan(me, a.id, "2020-01-01")).rejects.toThrow(/vandaag/);
  });
});
