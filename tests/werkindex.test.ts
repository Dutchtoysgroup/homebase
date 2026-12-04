import { beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase } from "@/lib/databases";
import { checkWorkIndex, isNightlyHour, runNightlyWorkIndexCheck } from "@/lib/werkindex";
import { db } from "@/db";
import { rowAssignees } from "@/db/schema";

/** R11: de werkindex wordt elke nacht opnieuw opgebouwd en verschillen worden gelogd. */

const stamp = Date.now();
let eigenaar: CurrentUser, collega: CurrentUser, bord: string, personen: string;

const inIndex = async (rowId: string, userId: string) =>
  (await db.select().from(rowAssignees).where(and(eq(rowAssignees.rowId, rowId), eq(rowAssignees.userId, userId)))).length > 0;

beforeAll(async () => {
  const person = async (name: string): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `wi-${name}-${stamp}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  };
  eigenaar = await person("eigenaar");
  collega = await person("collega");
  const space = await ensurePrivateSpace(eigenaar);
  bord = (await createDatabase(eigenaar, { spaceId: space.id }, { title: "Campagnes", template: "bord" })).id;
  personen = (await getDatabase(eigenaar, bord)).schema.properties.find((p) => p.type === "person")!.id;
});

describe("werkindex", () => {
  it("klopt na gewoon opslaan (de trigger is het schrijfpad)", async () => {
    const item = await createRow(eigenaar, bord, { title: "Banner", props: { [personen]: [collega.id] } });
    expect(await inIndex(item.id, collega.id)).toBe(true);
    const r = await checkWorkIndex();
    expect(r.missing).toBe(0);
    expect(r.extra).toBe(0);
  });

  it("vindt en herstelt wat ontbreekt en wat te veel is", async () => {
    const item = await createRow(eigenaar, bord, { title: "Persbericht", props: { [personen]: [collega.id] } });
    const ander = await createRow(eigenaar, bord, { title: "Zonder eigenaar" });
    // Zoals na een import of terugzetactie met triggers uit: de index raakt uit de pas.
    await db.delete(rowAssignees).where(eq(rowAssignees.rowId, item.id));
    await db.insert(rowAssignees).values({ rowId: ander.id, userId: eigenaar.id });

    const before = await checkWorkIndex();
    expect(before).toMatchObject({ missing: 1, extra: 1, fixed: false });
    expect(before.examples).toContainEqual({ rowId: item.id, userId: collega.id, kind: "missing" });
    expect(before.examples).toContainEqual({ rowId: ander.id, userId: eigenaar.id, kind: "extra" });

    const fixed = await checkWorkIndex({ fix: true });
    expect(fixed).toMatchObject({ missing: 1, extra: 1, fixed: true });
    expect(await inIndex(item.id, collega.id)).toBe(true);
    expect(await inIndex(ander.id, eigenaar.id)).toBe(false);
    expect(await checkWorkIndex()).toMatchObject({ missing: 0, extra: 0 });
  });

  it("de nachtelijke ronde draait alleen tussen 03:00 en 04:00", async () => {
    expect(isNightlyHour(new Date("2026-12-07T02:15:00Z"))).toBe(true); // 03:15 in Nederland
    expect(isNightlyHour(new Date("2026-12-07T03:15:00Z"))).toBe(false);
    expect(isNightlyHour(new Date("2026-07-07T01:15:00Z"))).toBe(true); // zomertijd
    expect(await runNightlyWorkIndexCheck(new Date("2026-12-07T12:00:00Z"))).toBeNull();
    const item = await createRow(eigenaar, bord, { title: "Nacht", props: { [personen]: [eigenaar.id] } });
    await db.execute(sql`DELETE FROM app_homebase.row_assignees WHERE row_id = ${item.id}`);
    const r = await runNightlyWorkIndexCheck(new Date("2026-12-07T02:15:00Z"));
    expect(r).toMatchObject({ missing: 1, fixed: true });
    expect(await inIndex(item.id, eigenaar.id)).toBe(true);
  }, 60_000);
});
