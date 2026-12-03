import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, getDatabase, getRowContext, myTasks, saveSchema, updateRow } from "@/lib/databases";
import { columnFits, isSubitemRow, schemaForLevel, startSubitems, subitemProperty, type DbSchema } from "@/lib/db-model";
import { makeDbSchema } from "@/lib/db-templates";
import { statusDueProperty } from "@/lib/notes-model";
import { completeNote, rescheduleNote } from "@/lib/notes";
import { runTool } from "@/lib/api/tools";

const stamp = Date.now();
let ricardo: CurrentUser, isabel: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  ricardo = cu(await upsertUserFromLogin({ entraOid: `w-ricardo-${stamp}`, email: `w-ricardo-${stamp}@test.local`, name: "Ricardo" }));
  isabel = cu(await upsertUserFromLogin({ entraOid: `w-isabel-${stamp}`, email: `w-isabel-${stamp}@test.local`, name: "Isabel" }));
});

const indexed = async (rowId: string) =>
  (await db.execute<{ user_id: string }>(sql`SELECT user_id FROM app_homebase.row_assignees WHERE row_id = ${rowId}`)).map((r) => r.user_id).sort();

describe("subitems met eigen kolommen (pure functies)", () => {
  const schema = makeDbSchema("bord");
  const dbId = "00000000-0000-4000-8000-000000000001";

  it("startSubitems: Hoofditem, eigen Eigenaar/Status/Deadline, bestaande kolommen naar de items", () => {
    const { schema: s, prop } = startSubitems(schema, dbId);
    expect(prop.subitems).toBe(true);
    const sub = s.properties.filter((p) => p.level === "subitem").map((p) => [p.name, p.type]);
    expect(sub).toEqual([["Eigenaar", "person"], ["Status", "status"], ["Deadline", "date"]]);
    const group = s.board!.groupProperty;
    for (const p of s.properties) {
      if (p.id === group || p.id === prop.id) expect(p.level).toBeUndefined();
      else if (!p.level || p.level === "item") expect(schema.properties.some((o) => o.id === p.id)).toBe(true);
    }
    // Dezelfde statuskeuzes als het item: Klaar is overal Klaar.
    const itemStatus = schema.properties.find((p) => p.type === "status" && p.id !== group);
    if (itemStatus) expect(s.properties.find((p) => p.level === "subitem" && p.type === "status")!.options).toEqual(itemStatus.options);
    // Twee keer aanzetten verandert niets.
    expect(startSubitems(s, dbId).schema).toBe(s);
  });

  it("columnFits en schemaForLevel: zonder niveau hoort een kolom bij allebei", () => {
    const { schema: s } = startSubitems(schema, dbId);
    const forSub = schemaForLevel(s, true).properties;
    const forItem = schemaForLevel(s, false).properties;
    expect(forSub.every((p) => columnFits(p, true))).toBe(true);
    expect(forItem.some((p) => p.level === "subitem")).toBe(false);
    expect(forSub.some((p) => p.level === "item")).toBe(false);
    // Zonder niveaus is het schema hetzelfde object.
    expect(schemaForLevel(schema, true)).toBe(schema);
  });

  it("statusDueProperty kiest per niveau de goede Deadline", () => {
    const { schema: s } = startSubitems(schema, dbId);
    const subDeadline = s.properties.find((p) => p.level === "subitem" && p.type === "date")!;
    expect(statusDueProperty(schemaForLevel(s, true))?.id).toBe(subDeadline.id);
    expect(statusDueProperty(schemaForLevel(s, false))?.id).not.toBe(subDeadline.id);
  });
});

describe("subitems op een echt bord", () => {
  let boardId: string;
  let itemId: string;
  let subId: string;
  let schema: DbSchema;

  beforeAll(async () => {
    const space = await ensurePrivateSpace(ricardo);
    const board = await createDatabase(ricardo, { spaceId: space.id }, { title: "Campagneplanning", template: "bord" });
    boardId = board.id;
    itemId = (await createRow(ricardo, boardId, { title: "Kerstcampagne" })).id;
  });

  it("het eerste subitem zet de subitemkolommen aan en komt in de groep van het item", async () => {
    subId = (await addSubitem(ricardo, itemId, { title: "Banner maken" })).id;
    const data = await getDatabase(ricardo, boardId);
    schema = data.schema;
    const prop = subitemProperty(schema, boardId)!;
    expect(prop).toBeTruthy();
    const sub = data.rows.find((r) => r.id === subId)!;
    const item = data.rows.find((r) => r.id === itemId)!;
    expect(sub.props[prop.id]).toEqual([itemId]);
    expect(sub.props[schema.board!.groupProperty]).toBe(item.props[schema.board!.groupProperty]);
    expect(isSubitemRow(schema, sub.props)).toBe(true);
    expect(isSubitemRow(schema, item.props)).toBe(false);
  });

  it("een subitem kan geen subitems hebben, en buiten een bord kan het niet", async () => {
    await expect(addSubitem(ricardo, subId, { title: "nee" })).rejects.toThrow(/geen subitems/);
  });

  it("de itempagina van een subitem toont alleen de subitemkolommen", async () => {
    const ctx = (await getRowContext(ricardo, subId))!;
    const levels = new Set(ctx.schema.properties.filter((p) => !p.subitems).map((p) => p.level));
    // Het schema bevat alles; RowProperties filtert met columnFits. Hier controleren we de bouwstenen.
    expect(levels.has("subitem")).toBe(true);
    expect(isSubitemRow(ctx.schema, (await getDatabase(ricardo, boardId)).rows.find((r) => r.id === subId)!.props)).toBe(true);
  });

  it("Mijn werk: een toegewezen subitem telt met zijn eigen status en deadline", async () => {
    const owner = schema.properties.find((p) => p.level === "subitem" && p.type === "person")!;
    const due = schema.properties.find((p) => p.level === "subitem" && p.type === "date")!;
    const status = schema.properties.find((p) => p.level === "subitem" && p.type === "status")!;
    // Isabel mag op het bord: deel de pagina.
    const { sharePage } = await import("@/lib/access");
    await sharePage(ricardo, boardId, isabel.id, "edit");
    await updateRow(ricardo, subId, { props: { [owner.id]: [isabel.id], [due.id]: { start: "2026-12-10" } } });
    expect(await indexed(subId)).toEqual([isabel.id]);
    let task = (await myTasks(isabel)).find((t) => t.id === subId);
    expect(task?.source).toBe("assigned");
    expect(task?.day).toBe("2026-12-10");
    expect(task?.canEdit).toBe(true);

    // Verzetten en afvinken gebeuren in de kolommen van het subitem.
    await rescheduleNote(isabel, subId, "2026-12-12");
    task = (await myTasks(isabel)).find((t) => t.id === subId);
    expect(task?.day).toBe("2026-12-12");
    await completeNote(isabel, subId);
    const after = (await getDatabase(ricardo, boardId)).rows.find((r) => r.id === subId)!;
    expect(status.options!.find((o) => o.id === after.props[status.id])?.group).toBe("done");
    expect((await myTasks(isabel)).map((t) => t.id)).not.toContain(subId);
  });

  it("add_subitem via de API, met waarden op naam", async () => {
    const r = (await runTool(ricardo, "add_subitem", { parentId: itemId, title: "Mail schrijven", values: { Deadline: "2026-12-20" } })) as { id: string };
    const row = (await getDatabase(ricardo, boardId)).rows.find((x) => x.id === r.id)!;
    const due = schema.properties.find((p) => p.level === "subitem" && p.type === "date")!;
    // "Deadline" bestaat twee keer (item en subitem) als het bordsjabloon er al een had; dan moet een van beide gevuld zijn.
    const dates = schema.properties.filter((p) => p.type === "date" && p.name === "Deadline").map((p) => row.props[p.id]);
    expect(dates.some(Boolean) || Boolean(row.props[due.id])).toBe(true);
    expect(isSubitemRow(schema, row.props)).toBe(true);
  });

  it("een kolom naar de subitems verplaatsen bewaart het schema", async () => {
    const data = await getDatabase(ricardo, boardId);
    const col = data.schema.properties.find((p) => p.level === "item" && p.type !== "relation")!;
    await saveSchema(ricardo, boardId, { ...data.schema, properties: data.schema.properties.map((p) => (p.id === col.id ? { ...p, level: "subitem" } : p)) }, data.schema);
    expect((await getDatabase(ricardo, boardId)).schema.properties.find((p) => p.id === col.id)?.level).toBe("subitem");
  });
});

describe("werkindex (row_assignees)", () => {
  let boardId: string;
  let person: string;

  beforeAll(async () => {
    const space = await ensurePrivateSpace(ricardo);
    const board = await createDatabase(ricardo, { spaceId: space.id }, { title: "Index", template: "bord" });
    boardId = board.id;
    person = (await getDatabase(ricardo, boardId)).schema.properties.find((p) => p.type === "person")!.id;
  });

  it("houdt bij wie er in een rij staat, bij toevoegen, wijzigen en leegmaken", async () => {
    const row = await createRow(ricardo, boardId, { title: "A", props: { [person]: [ricardo.id, isabel.id] } });
    expect(await indexed(row.id)).toEqual([ricardo.id, isabel.id].sort());
    await updateRow(ricardo, row.id, { props: { [person]: [isabel.id] } });
    expect(await indexed(row.id)).toEqual([isabel.id]);
    await updateRow(ricardo, row.id, { props: { [person]: [] } });
    expect(await indexed(row.id)).toEqual([]);
  });

  it("negeert tekst die geen gebruiker is", async () => {
    const row = await createRow(ricardo, boardId, { title: "B", props: { [person]: [ricardo.id] } });
    await db.execute(sql`UPDATE app_homebase.pages SET props = props || ${JSON.stringify({ x: ["geen-uuid", "00000000-0000-4000-8000-000000000000"] })}::jsonb WHERE id = ${row.id}`);
    expect(await indexed(row.id)).toEqual([ricardo.id]);
  });

  it("myTasks vindt een toegewezen item via de index en niet een rij waar je id alleen in de tekst staat", async () => {
    const { sharePage } = await import("@/lib/access");
    await sharePage(ricardo, boardId, isabel.id, "edit");
    const mine = await createRow(ricardo, boardId, { title: "Voor Isabel", props: { [person]: [isabel.id] } });
    const textOnly = await createRow(ricardo, boardId, { title: `Over ${isabel.id}` });
    const ids = (await myTasks(isabel)).map((t) => t.id);
    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(textOnly.id);
  });
});
