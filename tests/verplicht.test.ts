import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, getDatabase } from "@/lib/databases";
import { runTool } from "@/lib/api/tools";
import type { DbSchema, Property } from "@/lib/db-model";
import { canBeRequired, isEmptyValue, listNames, missingRequired, requiredColumns, toggleRequired } from "@/lib/required-fields";

/** 1.60: verplichte velden bij nieuwe items (een waarschuwing, geen blokkade). */

const owner: Property = { id: "own", name: "Eigenaar", type: "person" };
const due: Property = { id: "due", name: "Deadline", type: "date" };
const formula: Property = { id: "f", name: "Som", type: "formula" };
const subOnly: Property = { id: "s", name: "Uren", type: "number", level: "subitem" };
const base: DbSchema = { properties: [owner, due, formula, subOnly], views: [], board: { groupProperty: "g" } } as unknown as DbSchema;

describe("verplichte velden (puur)", () => {
  it("aan- en uitzetten; het startmoment blijft staan zolang er een kolom verplicht is", () => {
    const a = toggleRequired(base, "own", true, "2026-12-01T10:00:00.000Z");
    expect(a.board?.required).toEqual({ columns: ["own"], since: "2026-12-01T10:00:00.000Z" });
    const b = toggleRequired(a, "due", true, "2026-12-05T10:00:00.000Z");
    expect(b.board?.required).toEqual({ columns: ["own", "due"], since: "2026-12-01T10:00:00.000Z" });
    expect(requiredColumns(b).map((c) => c.name)).toEqual(["Eigenaar", "Deadline"]);
    const c = toggleRequired(toggleRequired(b, "own", false, "x"), "due", false, "x");
    expect(c.board?.required).toBeUndefined();
  });

  it("alleen nieuwe items, geen subitems, en alleen lege velden tellen", () => {
    const s = toggleRequired(toggleRequired(base, "own", true, "2026-12-01T00:00:00.000Z"), "due", true, "2026-12-01T00:00:00.000Z");
    const nieuw = { props: { own: [], due: null }, createdAt: "2026-12-02T09:00:00.000Z" };
    expect(missingRequired(s, nieuw).map((c) => c.id)).toEqual(["own", "due"]);
    expect(missingRequired(s, { ...nieuw, props: { own: ["u1"], due: { start: "2026-12-10" } } })).toEqual([]);
    expect(missingRequired(s, { ...nieuw, createdAt: "2026-11-30T09:00:00.000Z" })).toEqual([]);
    expect(missingRequired(s, nieuw, { subitem: true })).toEqual([]);
  });

  it("formules, subitemkolommen en lege waarden", () => {
    expect([owner, due, formula, subOnly].map(canBeRequired)).toEqual([true, true, false, false]);
    expect([null, "", [], { start: null }, 0, "x", ["a"], { start: "2026-01-01" }].map(isEmptyValue)).toEqual([true, true, true, true, false, false, false, false]);
    expect(listNames(["Eigenaar"])).toBe("Eigenaar");
    expect(listNames(["Eigenaar", "Deadline", "Status"])).toBe("Eigenaar, Deadline en Status");
  });
});

describe("verplichte velden via de API", () => {
  const stamp = Date.now();
  let ann: CurrentUser, bord: string;
  beforeAll(async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `verplicht-${stamp}@test.local`, name: "Ann" });
    ann = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    bord = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Dealeraanvragen", template: "bord" })).id;
  });

  it("set_required_columns op naam, en add_row noemt wat er nog mist en wat erop lijkt", async () => {
    const s = (await getDatabase(ann, bord)).schema;
    const person = s.properties.find((p) => p.type === "person" && p.level !== "subitem")!;
    const date = s.properties.find((p) => p.type === "date" && p.level !== "subitem")!;
    const set = (await runTool(ann, "set_required_columns", { databaseId: bord, columns: [person.name, date.id] })) as { required: { id: string }[] };
    expect(set.required.map((c) => c.id).sort()).toEqual([person.id, date.id].sort());

    await runTool(ann, "add_row", { databaseId: bord, title: "Pool StarterKit" });
    const r = (await runTool(ann, "add_row", { databaseId: bord, title: "Pool Starter Kit" })) as { missing?: string[]; similar?: { title: string }[] };
    expect(r.missing?.sort()).toEqual([person.name, date.name].sort());
    expect(r.similar?.map((m) => m.title)).toEqual(["Pool StarterKit"]);

    const ok = (await runTool(ann, "add_row", { databaseId: bord, title: "Iets anders", values: { [person.id]: ann.email, [date.id]: "2026-12-20" } })) as { missing?: string[] };
    expect(ok.missing).toBeUndefined();

    await expect(runTool(ann, "set_required_columns", { databaseId: bord, columns: ["Bestaat niet"] })).rejects.toThrow(/Onbekende kolom/);
    const off = (await runTool(ann, "set_required_columns", { databaseId: bord, columns: [] })) as { required: unknown[] };
    expect(off.required).toEqual([]);
  });
});
