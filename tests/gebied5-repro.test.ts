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

describe("formules en de wisseling van zomer- en wintertijd (browser in Nederland)", () => {
  it.fails("dateBetween over de nacht van de zomertijd telt 1 dag", () => {
    inTz("Europe/Amsterdam", () => expect(f('dateBetween("2027-03-29", "2027-03-28", "days")')).toBe(1));
  });
  it.fails("dateAdd en + 1 op de dag van de wintertijd geven de volgende dag", () => {
    inTz("Europe/Amsterdam", () => {
      expect(f('dateAdd("2026-10-25", 1, "days")')).toEqual({ start: "2026-10-26" });
      expect(evaluate(parseFormula('prop("D") + 1'), { prop: () => ({ start: "2026-10-25" }) })).toEqual({ start: "2026-10-26" });
    });
  });
});

describe("uitrekenen op de server (API, export) in Nederlandse tijd", () => {
  it.fails("today() om 00:30 Nederlandse tijd is die dag, ook als de server in UTC draait", () => {
    inTz("UTC", () => expect(f("today()", new Date("2026-12-01T23:30:00Z"))).toEqual({ start: "2026-12-02" }));
  });
  it.fails("gemaakt om: 23:30 UTC is 00:30 de volgende dag in Nederland", () => {
    inTz("UTC", () => expect(localStamp("2026-12-01T23:30:00Z")).toBe("2026-12-02T00:30"));
  });
});

describe("samentelling over een uitgerekend veld van de gekoppelde database", () => {
  it.fails("som van een formuleveld in de gekoppelde database", async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `g5-${Date.now()}@test.local`, name: "G5" });
    const me: CurrentUser = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    const space = await ensurePrivateSpace(me);
    const taken = await createDatabase(me, { spaceId: space.id }, { title: "Taken", template: "leeg" });
    const t0 = (await getDatabase(me, taken.id)).schema;
    const t1 = await saveSchema(me, taken.id, { ...t0, properties: [...t0.properties, { id: "uren", name: "Uren", type: "number" }, { id: "dubbel", name: "Dubbel", type: "formula", formula: { expression: 'prop("Uren") * 2' } }] }, t0);
    void t1;
    const a = await createRow(me, taken.id, { title: "A", props: { uren: 3 } });
    const b = await createRow(me, taken.id, { title: "B", props: { uren: 4 } });
    const proj = await createDatabase(me, { spaceId: space.id }, { title: "Projecten", template: "leeg" });
    const p0 = (await getDatabase(me, proj.id)).schema;
    await saveSchema(me, proj.id, {
      ...p0,
      properties: [
        ...p0.properties,
        { id: "rel", name: "Taken", type: "relation", relation: { databaseId: taken.id } },
        { id: "somuren", name: "Som uren", type: "rollup", rollup: { relation: "rel", target: "uren", fn: "sum" } },
        { id: "somdubbel", name: "Som dubbel", type: "rollup", rollup: { relation: "rel", target: "dubbel", fn: "sum" } },
      ],
    }, p0);
    const p = await createRow(me, proj.id, { title: "P", props: { rel: [a.id, b.id] } });
    const view = (await runTool(me, "get_database", { databaseId: proj.id })) as { rows: { id: string; props: Record<string, unknown> }[] };
    const r = view.rows.find((x) => x.id === p.id)!;
    expect(r.props.somuren).toBe(7);
    expect(r.props.somdubbel).toBe(14);
  });
});

describe("sorteren", () => {
  const schema = (props: Property[]): DbSchema => ({ properties: props, views: [] }) as unknown as DbSchema;
  const view = (property: string, dir: "asc" | "desc" = "asc"): View => ({ id: "v", name: "v", type: "table", filters: [], sorts: [{ property, dir }] });
  it.fails("op persoon: op naam, niet op het (willekeurige) id", () => {
    const s = schema([{ id: "wie", name: "Wie", type: "person" }]);
    const rows = [row("r1", { wie: ["zzz-anna"] }), row("r2", { wie: ["aaa-zoe"] })];
    const people = { "zzz-anna": "Anna", "aaa-zoe": "Zoë" };
    const out = applyView(rows, view("wie"), s, { today: "2026-12-02", me: "x", people } as never);
    expect(out.map((r) => r.id)).toEqual(["r1", "r2"]);
  });
  it.fails("op vinkje: nooit aangeraakt telt als niet aangevinkt (niet apart onderaan)", () => {
    const s = schema([{ id: "ok", name: "OK", type: "checkbox" }]);
    const rows = [row("leeg", {}), row("aan", { ok: true }), row("uit", { ok: false })];
    const out = applyView(rows, view("ok", "desc"), s, { today: "2026-12-02", me: "x" });
    expect(out.map((r) => r.id)).toEqual(["aan", "leeg", "uit"]);
  });
});

describe("datums opslaan", () => {
  it.fails("een datum die niet bestaat, of een einde vóór het begin, wordt niet bewaard", () => {
    const p: Property = { id: "d", name: "D", type: "date" };
    expect(cleanValue(p, { start: "2026-02-31" })).toBeNull();
    expect(cleanValue(p, { start: "2026-12-10", end: "2026-12-01" })).toEqual({ start: "2026-12-10" });
  });
});

describe("relatie naar een verwijderde rij", () => {
  it.fails("telt niet mee en staat niet als Naamloos in de cel", () => {
    const target: DbSchema = { properties: [], views: [] } as unknown as DbSchema;
    const s: DbSchema = { properties: [{ id: "rel", name: "Rel", type: "relation", relation: { databaseId: "T" } }, { id: "n", name: "N", type: "formula", formula: { expression: 'length(prop("Rel"))' } }], views: [] } as unknown as DbSchema;
    const { rows } = computeRows([row("p", { rel: ["levend", "weg"] })], s, { people: {}, related: { T: { id: "T", title: "T", schema: target, rows: [row("levend", {})] } } });
    expect(rows[0].props.n).toBe(1);
  });
});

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
