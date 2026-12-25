import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { automationRuns, boardAutomations, notifications } from "@/db/schema";
import { AccessError, getSidebar, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, updateRow, deleteRow } from "@/lib/databases";
import { setBoardRule } from "@/lib/boards";
import {
  automationLog,
  listAutomations,
  runButton,
  runScheduledAutomations,
  saveAutomation,
  setAutomationEnabled,
} from "@/lib/automations";
import { describeAutomation, eventMatches, itemDayFor, localParts, recurringDue, renderTemplate } from "@/lib/automation-model";
import { makeDbSchema } from "@/lib/db-templates";

const stamp = Date.now();
let stef: CurrentUser, fay: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  stef = cu(await upsertUserFromLogin({ entraOid: `a-stef-${stamp}`, email: `a-stef-${stamp}@test.local`, name: "Stef" }));
  fay = cu(await upsertUserFromLogin({ entraOid: `a-fay-${stamp}`, email: `a-fay-${stamp}@test.local`, name: "Fay Jansen" }));
});

async function newBoard(title: string) {
  const space = (await getSidebar(stef)).privateSpace!;
  const id = (await createDatabase(stef, { spaceId: space.space.id }, { title, template: "bord" })).id;
  const schema = (await getDatabase(stef, id)).schema;
  const [groep, eigenaar, status, datum] = schema.properties;
  const opt = (name: string) => status.options!.find((o) => o.name === name)!.id;
  return {
    id,
    schema,
    c: { groep: groep.id, eigenaar: eigenaar.id, status: status.id, datum: datum.id },
    g: { dezeWeek: groep.options![0].id, later: groep.options![1].id },
    s: { start: opt("Nog niet gestart"), bezig: opt("In de maak"), vast: opt("Vastgelopen"), klaar: opt("Volledig afgerond") },
  };
}

const itemOf = async (boardId: string, rowId: string) => (await getDatabase(stef, boardId)).rows.find((r) => r.id === rowId)!;
const lastRuns = (automationId: string) => db.select().from(automationRuns).where(eq(automationRuns.automationId, automationId));

describe("model", () => {
  const schema = makeDbSchema("bord");
  const [groep, , status] = schema.properties;
  const klaar = status.options!.find((o) => o.name === "Volledig afgerond")!.id;

  it("herkent 'van … naar …' bij een kolom", () => {
    const t = { type: "columnChanged" as const, column: status.id, to: klaar };
    const ev = (a: string, b: string) => ({ kind: "updated" as const, before: { title: "x", props: { [status.id]: a } }, after: { title: "x", props: { [status.id]: b } } });
    expect(eventMatches(t, schema, ev("x", klaar))).toBe(true);
    expect(eventMatches(t, schema, ev(klaar, klaar))).toBe(false);
    expect(eventMatches({ ...t, from: "y" }, schema, ev("x", klaar))).toBe(false);
    expect(eventMatches({ type: "groupChanged", to: groep.options![1].id }, schema, { kind: "updated", before: { title: "", props: { [groep.id]: groep.options![0].id } }, after: { title: "", props: { [groep.id]: groep.options![1].id } } })).toBe(true);
  });

  it("vult teksten met waarden uit het item", () => {
    const text = renderTemplate("{item} staat op {kolom:status} in {groep} ({wie})", {
      item: { id: "1", title: "Kerstvideo", props: { [status.id]: klaar, [groep.id]: groep.options![0].id } },
      boardTitle: "Content",
      actorName: "Fay",
      people: {},
      schema,
      today: "2026-12-01",
      appUrl: "https://x",
    });
    expect(text).toBe("Kerstvideo staat op Volledig afgerond in Deze week (Fay)");
  });

  it("rekent tijd in Nederlandse tijd en weet wanneer iets afgaat", () => {
    expect(localParts(new Date("2026-12-01T08:30:00Z"))).toEqual({ day: "2026-12-01", time: "09:30", weekday: 2 });
    expect(localParts(new Date("2026-03-29T00:59:00Z")).time).toBe("01:59");
    const summer = new Date("2026-03-29T01:00:00Z");
    expect(localParts(summer, "UTC").time).toBe("01:00");
    expect(localParts(summer)).toEqual({ day: "2026-03-29", time: "03:00", weekday: 7 });
    expect(itemDayFor("2026-12-01", -2)).toBe("2026-12-03");
    expect(recurringDue({ type: "recurring", every: "month", monthDay: 31, time: "09:00" }, { day: "2026-02-28", weekday: 6 })).toBe(true);
    expect(recurringDue({ type: "recurring", every: "weekday", time: "09:00" }, { day: "2026-12-05", weekday: 6 })).toBe(false);
  });

  it("beschrijft een automatisering als zin", () => {
    const zin = describeAutomation({ trigger: { type: "columnChanged", column: status.id, to: klaar }, conditions: [], actions: [{ type: "moveToGroup", group: groep.options![1].id }] }, schema);
    expect(zin).toBe("Als Status verandert naar Volledig afgerond, dan verplaats het item naar Later.");
  });
});

describe("automatiseringen op een bord", () => {
  it("status naar Klaar: verplaats naar Later, meld de eigenaar en schrijf een update", async () => {
    const b = await newBoard("Status-bord");
    await sharePage(stef, b.id, fay.id, "edit");
    const { id: auto } = await saveAutomation(stef, b.id, {
      name: "Klaar opruimen",
      trigger: { type: "columnChanged", column: b.c.status, to: b.s.klaar },
      actions: [
        { type: "moveToGroup", group: b.g.later },
        { type: "notify", to: { columns: [b.c.eigenaar] }, message: "{item} is klaar!" },
        { type: "addUpdate", text: "Afgerond door {wie}." },
      ],
    });
    const row = await createRow(stef, b.id, { title: "Kerstvideo", props: { [b.c.eigenaar]: [fay.id] } });
    await updateRow(stef, row.id, { props: { [b.c.status]: b.s.klaar } });
    expect((await itemOf(b.id, row.id)).props[b.c.groep]).toBe(b.g.later);
    const n = await db.select().from(notifications).where(eq(notifications.pageId, row.id));
    expect(n.some((x) => x.userId === fay.id && x.kind === "automation" && (x.details as { message: string }).message === "Kerstvideo is klaar!")).toBe(true);
    const runs = await lastRuns(auto);
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe("ok");
    // De update staat als reactie op het item, met de naam van de automatisering erbij.
    const { listComments } = await import("@/lib/comments");
    const { threads } = await listComments(stef, row.id);
    expect(threads.some((t) => t.body === "Afgerond door Stef." && t.automation)).toBe(true);
  });

  it("nieuw item: maker wordt eigenaar en de datum wordt over 3 dagen, alleen als de voorwaarde klopt", async () => {
    const b = await newBoard("Nieuw-bord");
    await saveAutomation(stef, b.id, {
      trigger: { type: "itemCreated" },
      conditions: [{ property: b.c.groep, op: "is", value: b.g.dezeWeek }],
      actions: [
        { type: "assign", column: b.c.eigenaar, who: "creator" },
        { type: "setDate", column: b.c.datum, days: 3 },
      ],
    });
    const a = await createRow(stef, b.id, { title: "A" });
    expect(a.props[b.c.eigenaar]).toEqual([stef.id]);
    expect((a.props[b.c.datum] as { start: string }).start).toBeTruthy();
    const later = await createRow(stef, b.id, { title: "B", props: { [b.c.groep]: b.g.later } });
    expect(later.props[b.c.eigenaar] ?? []).toEqual([]);
  });

  it("stopt een lus van automatiseringen die elkaar aanroepen", async () => {
    const b = await newBoard("Lus-bord");
    const { id: one } = await saveAutomation(stef, b.id, { trigger: { type: "columnChanged", column: b.c.status, to: b.s.bezig }, actions: [{ type: "setValue", column: b.c.status, value: b.s.vast }] });
    await saveAutomation(stef, b.id, { trigger: { type: "columnChanged", column: b.c.status, to: b.s.vast }, actions: [{ type: "setValue", column: b.c.status, value: b.s.bezig }] });
    const row = await createRow(stef, b.id, { title: "Pingpong" });
    await updateRow(stef, row.id, { props: { [b.c.status]: b.s.bezig } });
    const runs = await lastRuns(one);
    expect(runs.some((r) => r.status === "skipped" && r.message.includes("lus"))).toBe(true);
    expect(runs.length).toBeLessThan(5);
  });

  it("een automatisering mag niets wat de maker zelf niet mag", async () => {
    const b = await newBoard("Rechten-bord");
    await sharePage(stef, b.id, fay.id, "edit");
    await setBoardRule(stef, b.id, { targetType: "column", targetId: b.c.status, viewers: null, editors: [stef.id] });
    await setBoardRule(stef, b.id, { targetType: "group", targetId: b.g.later, viewers: [stef.id], editors: null });
    await expect(saveAutomation(fay, b.id, { trigger: { type: "itemCreated" }, actions: [{ type: "setValue", column: b.c.status, value: b.s.klaar }] })).rejects.toThrow(/zelf niet aanpassen/);
    await expect(saveAutomation(fay, b.id, { trigger: { type: "itemCreated" }, actions: [{ type: "moveToGroup", group: b.g.later }] })).rejects.toBeInstanceOf(AccessError);
    // Een automatisering van Stef die naar de verborgen groep verwijst, ziet Fay niet (alleen het aantal).
    await saveAutomation(stef, b.id, { trigger: { type: "itemCreated" }, actions: [{ type: "moveToGroup", group: b.g.later }] });
    const asFay = await listAutomations(fay, b.id);
    expect(asFay.automations).toHaveLength(0);
    expect(asFay.hidden).toBe(1);
    expect((await listAutomations(stef, b.id)).automations).toHaveLength(1);
    await saveAutomation(stef, b.id, { trigger: { type: "button", label: "Verplaatsen" }, actions: [{ type: "moveToGroup", group: b.g.later }] });
    expect((await getDatabase(fay, b.id)).board).toMatchObject({ automationCount: 2, buttons: [] });
    expect((await getDatabase(stef, b.id)).board).toMatchObject({ automationCount: 2, buttons: [{ label: "Verplaatsen" }] });
  });

  it("acties die een item nodig hebben, kunnen niet bij een terugkerende trigger voor het hele bord", async () => {
    const b = await newBoard("Tijd-check");
    await expect(
      saveAutomation(stef, b.id, { trigger: { type: "recurring", every: "day", time: "09:00" }, actions: [{ type: "delete" }] }),
    ).rejects.toThrow(/item nodig/);
  });

  it("knop op een item, en uit = niets", async () => {
    const b = await newBoard("Knop-bord");
    const { id } = await saveAutomation(stef, b.id, { trigger: { type: "button", label: "Afronden" }, actions: [{ type: "setValue", column: b.c.status, value: b.s.klaar }, { type: "rename", name: "✔ {item}" }] });
    const row = await createRow(stef, b.id, { title: "Factuur" });
    expect((await getDatabase(stef, b.id)).board?.buttons).toEqual([{ id, label: "Afronden" }]);
    const r = await runButton(stef, id, row.id);
    expect(r.ran).toBe(true);
    const now = await itemOf(b.id, row.id);
    expect(now.props[b.c.status]).toBe(b.s.klaar);
    expect(now.title).toBe("✔ Factuur");
    await setAutomationEnabled(stef, id, false);
    expect((await getDatabase(stef, b.id)).board).toMatchObject({ automationCount: 1, buttons: [] });
    await expect(runButton(stef, id, row.id)).rejects.toThrow(/staat uit/);
  });

  it("verwijderd item: maak een item op een ander bord met overgenomen waarden", async () => {
    const b = await newBoard("Bron");
    const archief = await newBoard("Archief");
    await saveAutomation(stef, b.id, {
      trigger: { type: "itemDeleted" },
      actions: [{ type: "createItem", boardId: archief.id, group: archief.g.later, name: "Verwijderd: {item}", copyValues: true }],
    });
    const row = await createRow(stef, b.id, { title: "Oud plan", props: { [b.c.status]: b.s.vast } });
    await deleteRow(stef, row.id);
    const copy = (await getDatabase(stef, archief.id)).rows.find((r) => r.title === "Verwijderd: Oud plan")!;
    expect(copy).toBeTruthy();
    expect(copy.props[archief.c.groep]).toBe(archief.g.later);
    expect(copy.props[archief.c.status]).toBe(archief.s.vast);
  });

  it("houdt de dag en het tijdstip per regel uit elkaar als een eerdere regel al heeft gedraaid", async () => {
    const b = await newBoard("Dagstart");
    for (const time of ["09:00", "13:00"]) {
      await saveAutomation(stef, b.id, {
        trigger: { type: "recurring", every: "day", time },
        actions: [{ type: "createItem", group: b.g.dezeWeek, name: `Overleg ${time}` }],
      });
    }
    await db.update(boardAutomations).set({ updatedAt: new Date("2026-11-30T08:00:00Z") }).where(eq(boardAutomations.pageId, b.id));
    const titles = async () => (await getDatabase(stef, b.id)).rows.map((r) => r.title).filter((t) => t.startsWith("Overleg ")).sort();
    await runScheduledAutomations(new Date("2026-12-01T08:00:00Z"));
    expect(await titles()).toEqual(["Overleg 09:00"]);
    await runScheduledAutomations(new Date("2026-12-01T12:00:00Z"));
    expect(await titles()).toEqual(["Overleg 09:00", "Overleg 13:00"]);
    await runScheduledAutomations(new Date("2026-12-02T08:00:00Z"));
    expect(await titles()).toEqual(["Overleg 09:00", "Overleg 09:00", "Overleg 13:00"]);
  });

  it("datum komt eraan en terugkerend: draait één keer op het tijdstip", async () => {
    const b = await newBoard("Planner");
    const today = localParts(new Date("2026-12-01T10:00:00Z")).day;
    const { id: herinnering } = await saveAutomation(stef, b.id, {
      trigger: { type: "dateArrives", column: b.c.datum, offsetDays: -1, time: "09:00" },
      actions: [{ type: "setValue", column: b.c.status, value: b.s.bezig }],
    });
    const { id: wekelijks } = await saveAutomation(stef, b.id, {
      trigger: { type: "recurring", every: "week", weekday: 2, time: "09:00" },
      actions: [{ type: "createItem", group: b.g.dezeWeek, name: "Weekoverleg {datum}" }],
    });
    // Gemaakt "gisteren", anders begint hij pas morgen.
    await db.update(boardAutomations).set({ updatedAt: new Date("2026-11-30T08:00:00Z") }).where(eq(boardAutomations.pageId, b.id));
    const row = await createRow(stef, b.id, { title: "Deadline", props: { [b.c.datum]: { start: "2026-12-02" } } });
    // Vóór 09:00 niets, erna wel, en een tweede keer niet nog eens.
    await runScheduledAutomations(new Date("2026-12-01T07:30:00Z"));
    expect((await itemOf(b.id, row.id)).props[b.c.status]).toBe(b.s.start);
    await runScheduledAutomations(new Date("2026-12-01T08:05:00Z"));
    await runScheduledAutomations(new Date("2026-12-01T08:10:00Z"));
    expect((await itemOf(b.id, row.id)).props[b.c.status]).toBe(b.s.bezig);
    expect(today).toBe("2026-12-01");
    const titles = (await getDatabase(stef, b.id)).rows.map((r) => r.title);
    expect(titles.filter((t) => t === "Weekoverleg 1 december 2026")).toHaveLength(1);
    expect((await automationLog(stef, herinnering))[0].status).toBe("ok");
    expect(await lastRuns(wekelijks)).toHaveLength(1);
  });
});

describe("automatiseringen via de API", () => {
  it("maakt een automatisering, toont hem als zin en drukt op een knop", async () => {
    const { runTool } = await import("@/lib/api/tools");
    const b = await newBoard("API-automatisering");
    const { id } = (await runTool(stef, "save_board_automation", {
      boardId: b.id,
      automation: { name: "Start", trigger: { type: "button", label: "Start" }, actions: [{ type: "setValue", column: b.c.status, value: b.s.bezig }] },
    })) as { id: string };
    const list = (await runTool(stef, "list_board_automations", { boardId: b.id })) as { automations: { sentence: string }[] };
    expect(list.automations[0].sentence).toBe('Als iemand op de knop "Start" klikt, dan zet Status op In de maak.');
    const row = await createRow(stef, b.id, { title: "Taak" });
    await runTool(stef, "press_board_button", { automationId: id, rowId: row.id });
    expect((await itemOf(b.id, row.id)).props[b.c.status]).toBe(b.s.bezig);
    const log = (await runTool(stef, "get_board_automation_log", { automationId: id })) as { status: string }[];
    expect(log[0].status).toBe("ok");
  });
});

it("waarschuwt voor tegengestelde statusstappen en respecteert niveau, van-waarde en zichtbaarheid", async () => {
  const { runTool } = await import("@/lib/api/tools");
  const { id: boardId, c, s } = await newBoard("Tegenstrijdige stappen");
  const rule = (name: string, to: string, value: string) => ({
    name, trigger: { type: "columnChanged", column: c.status, to }, actions: [{ type: "setValue", column: c.status, value }],
  });
  const a = await saveAutomation(stef, boardId, rule("Terug", s.klaar, s.bezig));
  const automation = rule("Afronden", s.bezig, s.klaar);
  const check = (patch: object = {}, user = stef) => runTool(user, "check_automation_conflicts", { boardId, automation: { ...automation, ...patch } });
  expect(await check()).toMatchObject([{ first: { name: "Afronden", step: 1, to: "Volledig afgerond" }, second: { id: a.id, step: 1, to: "In de maak" } }]);
  expect(await check({ trigger: { ...automation.trigger, from: s.start } })).toEqual([]);
  expect(await check({ conditions: [{ property: c.status, op: "is", value: s.start }] })).toEqual([]);
  expect(await check({ level: "subitem" })).toEqual([]);
  expect(await check({ enabled: false })).toEqual([]);
  expect(await runTool(stef, "check_automation_conflicts", { boardId, automation, automationId: a.id })).toEqual([]);
  await sharePage(stef, boardId, fay.id, "edit");
  await setBoardRule(stef, boardId, { targetType: "column", targetId: c.status, viewers: [stef.id], editors: null });
  expect(await check({}, fay)).toEqual([]);
  await setAutomationEnabled(stef, a.id, false);
  expect(await check()).toEqual([]);
});
