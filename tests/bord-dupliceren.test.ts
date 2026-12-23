import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { boardAutomations, boardRules, pageGrants, pages } from "@/db/schema";
import { AccessError, ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { listAutomations, saveAutomation } from "@/lib/automations";
import { setBoardRule } from "@/lib/boards";
import { addSubitem, createDatabase, createRow, getDatabase, updateRow } from "@/lib/databases";
import { duplicatePage } from "@/lib/duplicate";
import type { DbSchema } from "@/lib/db-model";

/** Plan 4.9: een bord dupliceren, met of zonder items, met de automatiseringen en (op verzoek) de rechten. */

const stamp = Date.now();
let ann: CurrentUser, bob: CurrentUser;
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });
let board: string;
let status: { id: string; klaar: string };
let datum: string;

beforeAll(async () => {
  ann = cu(await upsertUserFromLogin({ entraOid: null, email: `bd-ann-${stamp}@test.local`, name: "Ann" }));
  bob = cu(await upsertUserFromLogin({ entraOid: null, email: `bd-bob-${stamp}@test.local`, name: "Bob" }));
  const space = (await ensurePrivateSpace(ann)).id;
  board = (await createDatabase(ann, { spaceId: space }, { title: "Campagnes", template: "bord" })).id;
  const schema = (await getDatabase(ann, board)).schema as DbSchema;
  const s = schema.properties.find((p) => p.type === "status" && p.level !== "subitem" && p.id !== schema.board?.groupProperty)!;
  status = { id: s.id, klaar: s.options!.find((o) => o.group === "done")!.id };
  datum = schema.properties.find((p) => p.type === "date" && p.level !== "subitem")!.id;
  const item = await createRow(ann, board, { title: "Zomeractie" });
  await addSubitem(ann, item.id, { title: "Banner" });
  await createRow(ann, board, { title: "Kerst" });
  await saveAutomation(ann, board, { name: "Klaar = datum", trigger: { type: "columnChanged", column: status.id, to: status.klaar }, actions: [{ type: "setValue", column: datum, value: { start: "2026-12-04" } }] });
  await setBoardRule(ann, board, { targetType: "column", targetId: datum, viewers: [ann.id], editors: null });
  await sharePage(ann, board, bob.id, "edit");
});

const children = async (id: string) => db.select().from(pages).where(eq(pages.parentId, id));

describe("bord dupliceren", () => {
  it("met items, automatiseringen en rechten", async () => {
    const copy = await duplicatePage(ann, board, { permissions: true });
    expect(copy.title).toBe("Campagnes (kopie)");
    expect(copy.automations).toBe(1);
    expect(copy.rules).toBe(1);
    expect(copy.grants).toBe(1);
    const rows = await children(copy.id);
    // Subitems staan in dezelfde database als de items.
    expect(rows.map((r) => r.title).sort()).toEqual(["Banner", "Kerst", "Zomeractie"]);
    const [auto] = await db.select().from(boardAutomations).where(eq(boardAutomations.pageId, copy.id));
    expect(auto).toMatchObject({ name: "Klaar = datum", createdBy: ann.id, runCount: 0 });
    expect((await db.select().from(boardRules).where(eq(boardRules.pageId, copy.id)))[0]).toMatchObject({ targetId: datum, viewers: [ann.id] });
    expect((await db.select().from(pageGrants).where(eq(pageGrants.pageId, copy.id)))[0]).toMatchObject({ userId: bob.id, level: "edit" });

    // De gekopieerde automatisering werkt op de kopie.
    const item = rows.find((r) => r.title === "Kerst")!;
    await updateRow(ann, item.id, { props: { [status.id]: status.klaar } });
    const [after] = await db.select().from(pages).where(eq(pages.id, item.id));
    expect((after.props as Record<string, unknown>)[datum]).toEqual({ start: "2026-12-04" });
  });

  it("zonder items: dezelfde opzet, een leeg bord; standaard zonder rechten", async () => {
    const copy = await duplicatePage(ann, board, { rows: false });
    expect(copy.count).toBe(1);
    expect(await children(copy.id)).toEqual([]);
    expect(copy.automations).toBe(1);
    expect(copy.rules + copy.grants).toBe(0);
    const [orig, dup] = await Promise.all([getDatabase(ann, board), getDatabase(ann, copy.id)]);
    expect(dup.schema.properties.map((p) => p.id)).toEqual(orig.schema.properties.map((p) => p.id));
  });

  it("zonder automatiseringen", async () => {
    const copy = await duplicatePage(ann, board, { rows: false, automations: false });
    expect(copy.automations).toBe(0);
    expect(await db.select().from(boardAutomations).where(eq(boardAutomations.pageId, copy.id))).toEqual([]);
  });

  it("rechten meenemen kan alleen met volledige toegang; afgeschermde kolommen alleen zonder items", async () => {
    await expect(duplicatePage(bob, board, { rows: false, permissions: true })).rejects.toBeInstanceOf(AccessError);
    await expect(duplicatePage(bob, board)).rejects.toBeInstanceOf(AccessError);
    const copy = await duplicatePage(bob, board, { rows: false });
    expect(copy.inPrivateSpace).toBe(true);
    expect((await db.select().from(boardAutomations).where(eq(boardAutomations.pageId, copy.id)))[0]?.createdBy).toBe(bob.id);
  });

  it("een automatisering met een koppeling gaat alleen mee als je hem mag wijzigen", async () => {
    const id = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Koppelingen", template: "bord" })).id;
    await sharePage(ann, id, bob.id, "edit");
    const webhook = (name: string, url: string) => ({ name, trigger: { type: "itemCreated" }, actions: [{ type: "webhook", url, secret: "test" }] });
    await saveAutomation(ann, id, webhook("Van Ann", "https://example.com/ann"));
    await saveAutomation(ann, id, { name: "Gewoon", trigger: { type: "itemCreated" }, actions: [{ type: "notify", to: { actor: true }, message: "Hoi" }] });
    await saveAutomation(bob, id, webhook("Van Bob", "https://example.com/bob"));

    const namen = async (u: CurrentUser, board: string) => (await listAutomations(u, board)).automations.map((a) => a.name).sort();
    const vanBob = await duplicatePage(bob, id);
    expect(vanBob.automations).toBe(2);
    expect(await namen(bob, vanBob.id)).toEqual(["Gewoon", "Van Bob"]);
    const vanAnn = await duplicatePage(ann, id);
    expect(await namen(ann, vanAnn.id)).toEqual(["Gewoon", "Van Ann", "Van Bob"]);
  });
});
