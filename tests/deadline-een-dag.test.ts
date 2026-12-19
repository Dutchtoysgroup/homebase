import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pages } from "@/db/schema";
import { ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { resolveProps } from "@/lib/api/props";
import { createDatabase, createRow, getDatabase, myTasks, updateRow } from "@/lib/databases";
import { cleanValue, isDeadlineColumn, withOneDeadline, type DbSchema, type Property, type Row } from "@/lib/db-model";
import { redactRows, resolveBoardPerms } from "@/lib/board-model";
import { rescheduleItem } from "@/lib/schedule";

const col = (name: string, type: Property["type"] = "date") => ({ id: "d", name, type }) as Property;

/** #52: een deadline is één dag, geen periode. */
describe("deadline is één dag", () => {
  it("herkent deadlinekolommen aan hun naam", () => {
    for (const n of ["Deadline", "deadline concept", "Volgende deadline", "Deadlines", "Due date", "Uiterlijk", "Einddatum", "Deadline (intern)"]) expect(isDeadlineColumn(col(n)), n).toBe(true);
    for (const n of ["Periode", "Looptijd", "Datum", "Publicatiedatum", "Gewenste start"]) expect(isDeadlineColumn(col(n)), n).toBe(false);
    expect(isDeadlineColumn(col("Deadline", "text"))).toBe(false);
  });

  it("bewaart bij een deadline alleen de laatste dag; een periode blijft een periode", () => {
    const v = { start: "2026-12-01", end: "2026-12-04T15:00" };
    expect(cleanValue(col("Deadline"), v)).toEqual({ start: "2026-12-04T15:00" });
    expect(cleanValue(col("Periode"), v)).toEqual(v);
    expect(cleanValue(col("Deadline"), { start: "2026-12-04" })).toEqual({ start: "2026-12-04" });
  });

  it("leest een oude periode als de laatste dag, en laat de rest ongemoeid", () => {
    const schema = { properties: [{ ...col("Deadline") }, { ...col("Periode"), id: "p" }], views: [] } as unknown as DbSchema;
    const range = { start: "2026-12-01", end: "2026-12-04" };
    expect(withOneDeadline(schema, { d: range, p: range })).toEqual({ d: { start: "2026-12-04" }, p: range });
    const same = { d: { start: "2026-12-04" } };
    expect(withOneDeadline(schema, same)).toBe(same);
  });

  it("normaliseert meerdere oude deadlines zonder verborgen waarden terug te zetten", () => {
    const schema = {
      board: { groupProperty: "g" },
      properties: [col("Deadline"), { ...col("Einddatum"), id: "e" }, { ...col("Deadline privé"), id: "h" }, { ...col("Groep", "select"), id: "g" }],
    } as DbSchema;
    const range = { start: "2026-12-01", end: "2026-12-04" };
    const original = Object.freeze({ d: range, e: range, h: range, g: "open" });
    const base = { title: "Test", createdAt: range.start, updatedAt: range.end };
    const rows: Row[] = [{ ...base, id: "a", props: original }, { ...base, id: "b", props: { ...original, g: "dicht" } }];
    const perms = resolveBoardPerms([
      { targetType: "column", targetId: "h", viewers: [], editors: null },
      { targetType: "group", targetId: "dicht", viewers: [], editors: null },
    ], "me", false);
    expect(redactRows(rows, schema, perms)).toEqual([
      { ...base, id: "a", props: { d: { start: range.end }, e: { start: range.end }, g: "open" } },
    ]);
    expect(original.d).toBe(range);
  });

  it("de API legt uit waarom een periode niet kan", () => {
    const schema = { properties: [col("Deadline")], views: [] } as unknown as DbSchema;
    expect(() => resolveProps(schema, { Deadline: { start: "2026-12-01", end: "2026-12-04" } }, [], {})).toThrow(/één datum/);
  });

  let noa: CurrentUser, board: string, due: string, owner: string;
  beforeAll(async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `deadline-noa-${Date.now()}@test.local`, name: "Noa" });
    noa = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    board = (await createDatabase(noa, { spaceId: (await ensurePrivateSpace(noa)).id }, { title: "Campagnes", template: "bord" })).id;
    const s = (await getDatabase(noa, board)).schema;
    due = s.properties.find((p) => p.name === "Deadline")!.id;
    owner = s.properties.find((p) => p.type === "person")!.id;
  });

  it("op een bord: opslaan, verzetten en lezen geven één dag", async () => {
    const row = await createRow(noa, board, { title: "Flyer", props: { [due]: { start: "2030-01-07", end: "2030-01-09" }, [owner]: [noa.id] } });
    expect(row.props[due]).toEqual({ start: "2030-01-09" });
    await updateRow(noa, row.id, { props: { [due]: { start: "2030-01-10", end: "2030-01-11" } } });
    expect((await getDatabase(noa, board)).rows[0].props[due]).toEqual({ start: "2030-01-11" });
    expect((await rescheduleItem(noa, row.id, { start: "2030-01-14", end: "2030-01-16" })).item).toMatchObject({ start: "2030-01-16", end: "2030-01-16" });

    // Een periode van vóór deze versie staat nog zo in de database: overal telt de laatste dag.
    const [raw] = await db.select({ props: pages.props }).from(pages).where(eq(pages.id, row.id));
    await db.update(pages).set({ props: { ...(raw.props as object), [due]: { start: "2030-02-01", end: "2030-02-05" } } }).where(eq(pages.id, row.id));
    expect((await getDatabase(noa, board)).rows[0].props[due]).toEqual({ start: "2030-02-05" });
    expect((await myTasks(noa)).find((t) => t.id === row.id)?.day).toBe("2030-02-05");
    const reminders = await myTasks(noa, { reminderWindow: { from: "2030-02-05", until: "2030-02-06" } });
    expect(reminders.find((t) => t.id === row.id)?.day).toBe("2030-02-05");
  });
});
