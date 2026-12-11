import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { boardAutomations } from "@/db/schema";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, getDatabase, updateRow } from "@/lib/databases";
import { runScheduledAutomations, saveAutomation } from "@/lib/automations";
import { describeAutomation, levelFits, type AutomationInput } from "@/lib/automation-model";
import { listNotifications } from "@/lib/notifications";
import { listComments } from "@/lib/comments";
import { runTool } from "@/lib/api/tools";
import type { DbSchema } from "@/lib/db-model";

/** R55: automatiseringen op subitems, met voorwaarden en acties op het hoofditem (de Monday-automatiseringen uit 2.4). */

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `aus-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, board: string, schema: DbSchema, parent: string;
const col: Record<string, string> = {};
const opt: Record<string, string> = {};

beforeAll(async () => {
  [ann, bob] = await Promise.all([cu("Ann"), cu("Bob")]);
  board = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Campagneplanning", template: "bord" })).id;
  await sharePage(ann, board, bob.id, "read");
  parent = (await createRow(ann, board, { title: "Zomercampagne" })).id;
  await addSubitem(ann, parent, { title: "Banner" });
  schema = (await getDatabase(ann, board)).schema;
  const item = schema.properties.filter((p) => p.level !== "subitem");
  const sub = schema.properties.filter((p) => p.level === "subitem");
  col.status = item.find((p) => p.type === "status" && p.id !== schema.board!.groupProperty)!.id;
  col.datum = item.find((p) => p.type === "date")!.id;
  col.subStatus = sub.find((p) => p.type === "status")!.id;
  col.subDeadline = sub.find((p) => p.type === "date")!.id;
  col.subEigenaar = sub.find((p) => p.type === "person")!.id;
  const status = schema.properties.find((p) => p.id === col.status)!;
  opt.bezig = status.options!.find((o) => o.name === "In de maak")!.id;
  opt.klaar = status.options!.find((o) => o.name === "Volledig afgerond")!.id;
  opt.subKlaar = schema.properties.find((p) => p.id === col.subStatus)!.options!.find((o) => o.name === "Volledig afgerond")!.id;
});

describe("automatiseringen op subitems", () => {
  it("een automatisering op items slaat subitems over, en andersom", () => {
    const subProps = { [schema.properties.find((p) => p.type === "relation" && p.subitems)!.id]: [parent] };
    expect(levelFits({}, schema, {})).toBe(true);
    expect(levelFits({}, schema, subProps)).toBe(false);
    expect(levelFits({ level: "subitem" }, schema, subProps)).toBe(true);
  });

  it("Monday #3: elke dag, als de deadline van een subitem verstreken is en het hoofditem In de maak is, meld het", async () => {
    const a: AutomationInput = {
      name: "Subitem te laat",
      enabled: true,
      level: "subitem",
      trigger: { type: "recurring", every: "day", time: "09:00", perItem: true },
      conditions: [
        { property: col.subDeadline, op: "overdue" },
        { property: col.subStatus, op: "notDone" },
        { property: col.status, op: "is", value: opt.bezig, on: "parent" },
      ],
      actions: [{ type: "notify", to: { users: [bob.id], columns: [] }, message: "{item} is te laat" }],
    };
    expect(describeAutomation(a, schema)).toMatch(/^Elke dag om 09:00, voor elk subitem, en alleen als .* en bij het hoofditem Status is In de maak, dan stuur een melding/);
    await saveAutomation(ann, board, a);
    await db.update(boardAutomations).set({ updatedAt: new Date("2026-11-01T08:00:00Z") }).where(eq(boardAutomations.pageId, board));
    const subs = (await getDatabase(ann, board)).rows.filter((r) => r.title === "Banner");
    await updateRow(ann, subs[0]!.id, { props: { [col.subDeadline]: { start: "2026-11-20" } } });

    // Hoofditem nog niet In de maak: niets.
    await runScheduledAutomations(new Date("2026-12-01T09:05:00Z"));
    const automation = async () => (await listNotifications(bob, 10)).filter((x) => x.kind === "automation");
    expect(await automation()).toHaveLength(0);
    await updateRow(ann, parent, { props: { [col.status]: opt.bezig } });
    await runScheduledAutomations(new Date("2026-12-02T09:05:00Z"));
    expect((await automation()).map((x) => x.details?.message)).toEqual(["Banner is te laat"]);
  });

  it("Business Automation #5 en #6: subitem klaar of gemaakt → datum en update op het hoofditem", async () => {
    await saveAutomation(ann, board, {
      name: "Subitem klaar",
      level: "subitem",
      trigger: { type: "columnChanged", column: col.subStatus, to: opt.subKlaar },
      actions: [
        { type: "setDate", column: col.datum, days: 0, on: "parent" },
        { type: "addUpdate", text: "{item} is klaar", on: "parent" },
      ],
    });
    await saveAutomation(ann, board, {
      name: "Item gemaakt",
      trigger: { type: "itemCreated" },
      actions: [{ type: "addUpdate", text: "nieuw item" }],
    });
    const sub = await addSubitem(ann, parent, { title: "Flyer" });
    await updateRow(ann, sub.id, { props: { [col.subStatus]: opt.subKlaar } });
    const row = (await getDatabase(ann, board)).rows.find((r) => r.id === parent)!;
    expect((row.props[col.datum] as { start: string }).start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const updates = (await listComments(ann, parent)).threads.map((t) => t.body);
    expect(updates).toContain("Flyer is klaar");
    // "Item gemaakt" (op items) liep niet voor het nieuwe subitem.
    expect((await listComments(ann, sub.id)).threads).toHaveLength(0);
  });

  it("controles: alleen op een bord met subitems, kolommen van het juiste niveau, groepen via het hoofditem", async () => {
    await expect(saveAutomation(ann, board, { level: "subitem", trigger: { type: "columnChanged", column: col.status }, actions: [{ type: "archive", on: "parent" }] })).rejects.toThrow(/hoort niet bij de subitems/);
    await expect(saveAutomation(ann, board, { level: "subitem", trigger: { type: "itemCreated" }, actions: [{ type: "archive" }] })).rejects.toThrow(/hoofditem/);
    await expect(saveAutomation(ann, board, { trigger: { type: "itemCreated" }, actions: [{ type: "clear", column: col.datum, on: "parent" }] })).rejects.toThrow(/alleen bij een automatisering op subitems/);
    await expect(saveAutomation(ann, board, { level: "subitem", trigger: { type: "itemCreated" }, actions: [{ type: "clear", column: col.subDeadline, on: "parent" }] })).rejects.toThrow(/hoort niet bij het hoofditem/);
    const plain = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Zonder subitems", template: "bord" })).id;
    await expect(saveAutomation(ann, plain, { level: "subitem", trigger: { type: "itemCreated" }, actions: [{ type: "addUpdate", text: "x" }] })).rejects.toThrow(/geen subitems/);
    const r = (await runTool(ann, "save_board_automation", { boardId: board, automation: { level: "subitem", trigger: { type: "itemCreated" }, actions: [{ type: "assign", column: col.subEigenaar, who: "creator", mode: "add" }] } })) as { id: string };
    expect(r.id).toBeTruthy();
  });
  it("Monday #2 en #3: een automatisering op subitems waarschuwt ook de Eigenaar van het hoofditem", async () => {
    const own = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Campagnes met eigenaar", template: "bord" })).id;
    await sharePage(ann, own, bob.id, "read");
    const campagne = (await createRow(ann, own, { title: "Wintercampagne" })).id;
    const sub = await addSubitem(ann, campagne, { title: "Poster" });
    const sch = (await getDatabase(ann, own)).schema;
    const itemEigenaar = sch.properties.find((p) => p.type === "person" && p.level === "item")!.id;
    const subEigenaar = sch.properties.find((p) => p.type === "person" && p.level === "subitem")!.id;
    const subDeadline = sch.properties.find((p) => p.type === "date" && p.level === "subitem")!.id;
    // Een kolom die geen personen bevat, kan niet als ontvanger.
    await expect(saveAutomation(ann, own, { level: "subitem", trigger: { type: "itemCreated" }, actions: [{ type: "notify", to: { users: [], columns: [subDeadline] }, message: "x" }] })).rejects.toThrow(/geen kolom met personen/);
    // Op items bestaat de Eigenaar van een subitem niet.
    await expect(saveAutomation(ann, own, { trigger: { type: "itemCreated" }, actions: [{ type: "notify", to: { users: [], columns: [subEigenaar] }, message: "x" }] })).rejects.toThrow(/hoort niet bij de items/);
    await saveAutomation(ann, own, {
      name: "Subitem te laat, ook naar de campagne-eigenaar",
      enabled: true,
      level: "subitem",
      trigger: { type: "recurring", every: "day", time: "09:00", perItem: true },
      conditions: [{ property: subDeadline, op: "overdue" }],
      actions: [{ type: "notify", to: { users: [], columns: [subEigenaar, itemEigenaar] }, message: "{item} van de campagne is te laat" }],
    });
    await db.update(boardAutomations).set({ updatedAt: new Date("2026-11-01T08:00:00Z") }).where(eq(boardAutomations.pageId, own));
    await updateRow(ann, campagne, { props: { [itemEigenaar]: [bob.id] } });
    await updateRow(ann, sub.id, { props: { [subDeadline]: { start: "2026-11-20" } } });
    await runScheduledAutomations(new Date("2026-12-03T09:05:00Z"));
    const got = (await listNotifications(bob, 20)).filter((x) => x.kind === "automation").map((x) => x.details?.message);
    expect(got).toContain("Poster van de campagne is te laat");
  });
  it("de zin noemt opties bij naam en zegt welke Eigenaar van het hoofditem is", () => {
    const status = schema.properties.find((p) => p.id === col.status)!;
    const id = (n: string) => status.options!.find((o) => o.name === n)!.id;
    const itemEigenaar = schema.properties.find((p) => p.type === "person" && p.level === "item")!.id;
    const s = describeAutomation(
      {
        level: "subitem",
        trigger: { type: "recurring", every: "day", time: "09:00", perItem: true },
        conditions: [{ property: col.status, op: "isAnyOf", value: [id("In de maak"), id("Herzien"), id("Nog niet gestart")], on: "parent" }],
        actions: [{ type: "notify", to: { users: [], columns: [col.subEigenaar, itemEigenaar] }, message: "x" }],
      },
      schema,
    );
    expect(s).toContain("bij het hoofditem Status is In de maak, Herzien of Nog niet gestart");
    expect(s).toContain("naar iedereen in Eigenaar, iedereen in Eigenaar van het hoofditem.");
    expect(s).not.toMatch(/isAnyOf|o[0-9a-f]{10}/);
  });
});
