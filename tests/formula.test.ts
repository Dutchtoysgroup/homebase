import { describe, expect, it } from "vitest";
import { evaluate, FormulaError, parseFormula, type FValue } from "@/lib/formula";
import { computeRows, nextIdNumber } from "@/lib/db-compute";
import type { DbSchema, Row } from "@/lib/db-model";

const run = (src: string, props: Record<string, FValue> = {}, now = new Date(2026, 11, 3, 10, 0)) =>
  evaluate(parseFormula(src), { prop: (n) => (n in props ? props[n] : null), now });

describe("formuletaal", () => {
  it("rekent en volgt de rekenregels", () => {
    expect(run("1 + 2 * 3")).toBe(7);
    expect(run("(1 + 2) * 3")).toBe(9);
    expect(run("10 / 4")).toBe(2.5);
    expect(run("-3 + 1")).toBe(-2);
    expect(run("7 % 3")).toBe(1);
  });
  it("leest velden en plakt tekst", () => {
    expect(run('prop("Prijs") * prop("Aantal")', { Prijs: 2.5, Aantal: 4 })).toBe(10);
    expect(run('concat(prop("Voornaam"), " ", prop("Achternaam"))', { Voornaam: "Liv", Achternaam: "de Vries" })).toBe("Liv de Vries");
    expect(run('"Taak: " + prop("Naam")', { Naam: "Bellen" })).toBe("Taak: Bellen");
  });
  it("kent als-dan, en/of en vergelijkingen", () => {
    expect(run('if(prop("Klaar"), "✓", "open")', { Klaar: true })).toBe("✓");
    expect(run('if(prop("Klaar") and prop("Aantal") > 3, 1, 0)', { Klaar: true, Aantal: 2 })).toBe(0);
    expect(run('prop("Status") == "Klaar" or prop("Status") == "Bezig"', { Status: "Bezig" })).toBe(true);
    expect(run("not empty(prop(\"Tags\"))", { Tags: ["a"] })).toBe(true);
  });
  it("rekent met datums", () => {
    expect(run('dateBetween(prop("Deadline"), today(), "days")', { Deadline: { start: "2026-12-10" } })).toBe(7);
    expect(run('dateAdd(prop("Start"), 1, "months")', { Start: { start: "2026-01-31" } })).toEqual({ start: "2026-03-03" });
    expect(run('prop("Start") + 2', { Start: { start: "2026-12-30" } })).toEqual({ start: "2027-01-01" });
    expect(run("year(today())")).toBe(2026);
  });
  it("werkt met lijsten", () => {
    expect(run('length(prop("Tags"))', { Tags: ["a", "b"] })).toBe(2);
    expect(run('contains(prop("Tags"), "B")', { Tags: ["a", "b"] })).toBe(true);
    expect(run('sum(prop("Bedragen"))', { Bedragen: [1, 2, 3] })).toBe(6);
    expect(run('join(prop("Tags"), " / ")', { Tags: ["a", "b"] })).toBe("a / b");
  });
  it("geeft begrijpelijke fouten", () => {
    expect(() => parseFormula("1 +")).toThrow(FormulaError);
    expect(() => parseFormula('concat("a"')).toThrow(/sluithaakje/);
    expect(() => parseFormula("Prijs * 2")).toThrow(/prop\("Prijs"\)/);
    expect(() => run("1 / 0")).toThrow(/nul/);
    expect(() => run("bestaatniet(1)")).toThrow(/Onbekende functie/);
  });
  it("is veilig: geen toegang tot JavaScript", () => {
    expect(() => run("constructor(1)")).toThrow(FormulaError);
    expect(() => parseFormula("this.x")).toThrow(FormulaError);
    expect(() => parseFormula("a[0]")).toThrow(FormulaError);
  });
});

const row = (id: string, title: string, props: Row["props"], extra: Partial<Row> = {}): Row => ({
  id, title, props, createdAt: "2026-12-01T09:30:00.000Z", updatedAt: "2026-12-02T14:00:00.000Z", createdBy: "u1", updatedBy: "u2", ...extra,
});

describe("uitgerekende velden", () => {
  const projectSchema: DbSchema = {
    properties: [
      { id: "uren", name: "Uren", type: "number" },
      { id: "klaar", name: "Klaar", type: "checkbox" },
    ],
    views: [{ id: "v", name: "Tabel", type: "table", filters: [], sorts: [] }],
  };
  const projects = [row("11111111-1111-4111-8111-111111111111", "Site", { uren: 3, klaar: true }), row("22222222-2222-4222-8222-222222222222", "App", { uren: 5, klaar: false })];
  const schema: DbSchema = {
    properties: [
      { id: "prijs", name: "Prijs", type: "number" },
      { id: "st", name: "Status", type: "status", options: [{ id: "o1", name: "Klaar", color: "green", group: "done" }] },
      { id: "rel", name: "Projecten", type: "relation", relation: { databaseId: "33333333-3333-4333-8333-333333333333" } },
      { id: "som", name: "Totaal uren", type: "rollup", rollup: { relation: "rel", target: "uren", fn: "sum" } },
      { id: "pct", name: "Klaar %", type: "rollup", rollup: { relation: "rel", target: "klaar", fn: "percentChecked" } },
      { id: "f1", name: "Btw", type: "formula", formula: { expression: 'prop("Prijs") * 0.21' } },
      { id: "f2", name: "Incl", type: "formula", formula: { expression: 'prop("Prijs") + prop("Btw")' } },
      { id: "f3", name: "Label", type: "formula", formula: { expression: 'if(prop("Status") == "Klaar", "✓ " + prop("Naam"), prop("Naam"))' } },
      { id: "door", name: "Gemaakt door", type: "createdBy" },
      { id: "om", name: "Gemaakt om", type: "createdTime" },
    ],
    views: [{ id: "v", name: "Tabel", type: "table", filters: [], sorts: [] }],
  };
  const ctx = {
    people: { u1: "Liv", u2: "Nikki" },
    related: { "33333333-3333-4333-8333-333333333333": { id: "33333333-3333-4333-8333-333333333333", title: "Projecten", schema: projectSchema, rows: projects } },
  };

  it("rekent relaties, samentellingen, formules en automatische velden uit", () => {
    const { rows, errors } = computeRows([row("r1", "Factuur", { prijs: 100, st: "o1", rel: projects.map((p) => p.id) })], schema, ctx);
    expect(errors).toEqual({});
    const p = rows[0].props;
    expect(p.som).toBe(8);
    expect(p.pct).toBe(50);
    expect(p.f1).toBe(21);
    expect(p.f2).toBe(121);
    expect(p.f3).toBe("✓ Factuur");
    expect(p.door).toEqual(["u1"]);
    expect((p.om as { start: string }).start).toMatch(/^2026-12-01T\d{2}:30$/);
  });

  it("meldt een kringverwijzing en een onbekend veld", () => {
    const loop: DbSchema = {
      ...schema,
      properties: [
        { id: "a", name: "A", type: "formula", formula: { expression: 'prop("B") + 1' } },
        { id: "b", name: "B", type: "formula", formula: { expression: 'prop("A") + 1' } },
        { id: "c", name: "C", type: "formula", formula: { expression: 'prop("Bestaat niet")' } },
      ],
    };
    const { errors } = computeRows([row("r1", "x", {})], loop, ctx);
    expect(errors.a ?? errors.b).toMatch(/zichzelf/);
    expect(errors.c).toMatch(/geen veld/);
  });

  it("geeft het volgende ID-nummer", () => {
    expect(nextIdNumber([{ props: { id: 3 } }, { props: { id: 7 } }, { props: {} }], { id: "id", name: "ID", type: "id" })).toBe(8);
  });
});
