/**
 * Kladbestand voor gebied 5 (databases en borden): elke test legt het GEWENSTE gedrag vast en staat op it.fails zolang
 * de bug er is. Een fix zet de test om naar it en verhuist hem naar het testbestand waar hij hoort.
 */
import { describe, expect, it } from "vitest";
import { evaluate, parseFormula } from "@/lib/formula";
import { computeRows, localStamp } from "@/lib/db-compute";
import { applyView, cleanValue, type DbSchema, type Property, type Row, type View } from "@/lib/db-model";
import { ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, saveSchema } from "@/lib/databases";
import { runTool } from "@/lib/api/tools";

const f = (src: string, now?: Date) => evaluate(parseFormula(src), { prop: () => null, now });
const inTz = <T,>(tz: string, fn: () => T): T => {
  const old = process.env.TZ;
  process.env.TZ = tz;
  try {
    return fn();
  } finally {
    process.env.TZ = old;
  }
};
const row = (id: string, props: Row["props"], over: Partial<Row> = {}): Row => ({ id, title: id, props, createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z", ...over });

describe("vergrendelde database", () => {
  it.fails("wie alleen mag bewerken, kan geen nieuwe keuze aan een veld toevoegen", async () => {
    const { addOption } = await import("@/lib/databases");
    const { sharePage } = await import("@/lib/access");
    const mk = async (n: string) => {
      const u = await upsertUserFromLogin({ entraOid: null, email: `g5-lock-${n}-${Date.now()}@test.local`, name: n });
      return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email } as CurrentUser;
    };
    const owner = await mk("eigenaar");
    const editor = await mk("bewerker");
    const d = await createDatabase(owner, { spaceId: (await ensurePrivateSpace(owner)).id }, { title: "Slot", template: "leeg" });
    const s0 = (await getDatabase(owner, d.id)).schema;
    const s1 = await saveSchema(owner, d.id, { ...s0, locked: true, properties: [...s0.properties, { id: "soort", name: "Soort", type: "select", options: [{ id: "a", name: "A", color: "blue" }] }] }, s0);
    expect(s1.locked).toBe(true);
    await sharePage(owner, d.id, editor.id, "edit");
    // Velden aanpassen mag niet (zo hoort het)...
    await expect(saveSchema(editor, d.id, { ...s1, properties: s1.properties.map((p) => (p.id === "soort" ? { ...p, name: "X" } : p)) }, s1)).rejects.toThrow(/vergrendeld/);
    // ...en een keuze toevoegen is ook het schema aanpassen.
    await expect(addOption(editor, d.id, "soort", { id: "b", name: "B", color: "red" })).rejects.toThrow();
    expect((await getDatabase(owner, d.id)).schema.properties.find((p) => p.id === "soort")!.options!.map((o) => o.name)).toEqual(["A"]);
  });
});
