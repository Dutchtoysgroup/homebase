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

describe("samentellingen over uitgerekende velden en verwijderde koppelingen (gebied 5, groep F)", () => {
  const r = (id: string, title: string, props: Row["props"], over: Partial<Row> = {}): Row => ({ id, title, props, createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z", ...over });
  const taken = {
    properties: [
      { id: "uren", name: "Uren", type: "number" },
      { id: "dubbel", name: "Dubbel", type: "formula", formula: { expression: 'prop("Uren") * 2' } },
      { id: "label", name: "Label", type: "formula", formula: { expression: 'concat(prop("Naam"), "!")' } },
      { id: "door", name: "Gemaakt door", type: "createdBy" },
      { id: "terug", name: "Terug", type: "relation", relation: { databaseId: "P" } },
      { id: "terugtel", name: "Terugtel", type: "rollup", rollup: { relation: "terug", target: "title", fn: "count" } },
    ],
    views: [],
  } as unknown as DbSchema;
  const projecten = {
    properties: [
      { id: "rel", name: "Taken", type: "relation", relation: { databaseId: "T" } },
      { id: "som", name: "Som dubbel", type: "rollup", rollup: { relation: "rel", target: "dubbel", fn: "sum" } },
      { id: "lijst", name: "Labels", type: "rollup", rollup: { relation: "rel", target: "label", fn: "list" } },
      { id: "wie", name: "Makers", type: "rollup", rollup: { relation: "rel", target: "door", fn: "list" } },
      { id: "diep", name: "Diep", type: "rollup", rollup: { relation: "rel", target: "terugtel", fn: "sum" } },
      { id: "aantal", name: "Aantal", type: "rollup", rollup: { relation: "rel", target: "title", fn: "count" } },
      { id: "len", name: "Len", type: "formula", formula: { expression: 'length(prop("Taken"))' } },
    ],
    views: [],
  } as unknown as DbSchema;
  const takenRows = [r("a", "A", { uren: 3, terug: ["p"] }, { createdBy: "u1" }), r("b", "B", { uren: 4 }, { createdBy: "u2" })];
  const ctx = { people: { u1: "Liv", u2: "Sven" }, related: { T: { id: "T", title: "Taken", schema: taken, rows: takenRows }, P: { id: "P", title: "Projecten", schema: projecten, rows: [] } } };

  it("som en lijst over een formule en over 'gemaakt door' in de gekoppelde database", () => {
    const { rows } = computeRows([r("p", "P", { rel: ["a", "b"] })], projecten, ctx);
    expect(rows[0].props).toMatchObject({ som: 14, lijst: ["A!", "B!"], wie: ["Liv", "Sven"] });
    // Eén niveau diep: een samentelling in de gekoppelde database blijft leeg (geen kringloop tussen databases).
    expect(rows[0].props.diep).toBe(0);
  });

  it("een verwijderde rij telt nergens mee: niet in de formule, niet als Naamloos, niet in de samentelling", () => {
    const { rows } = computeRows([r("p", "P", { rel: ["a", "weg"] })], projecten, ctx);
    expect(rows[0].props).toMatchObject({ aantal: 1, len: 1, som: 6, lijst: ["A!"] });
    // Zonder toegang tot de gekoppelde database: wel zichtbaar dát er iets gekoppeld is.
    const blind = computeRows([r("p", "P", { rel: ["a", "weg"] })], projecten, { people: {}, related: {} });
    expect(blind.rows[0].props.len).toBe(2);
  });
});

describe("datums in formules: zomer- en wintertijd, en Nederlandse tijd op de server (gebied 5, groep G)", () => {
  const inTz = <T,>(tz: string, fn: () => T): T => {
    const old = process.env.TZ;
    process.env.TZ = tz;
    try {
      return fn();
    } finally {
      process.env.TZ = old;
    }
  };
  const f = (src: string, ctx: Partial<{ now: Date; timeZone: string; d: FValue }> = {}) =>
    evaluate(parseFormula(src), { prop: () => ctx.d ?? null, now: ctx.now, timeZone: ctx.timeZone });

  it("dagen en weken tellen in kalenderdagen, ook over de nacht van de zomer- of wintertijd (browser in Nederland)", () => {
    inTz("Europe/Amsterdam", () => {
      expect(f('dateBetween("2027-03-29", "2027-03-28", "days")')).toBe(1);
      expect(f('dateBetween("2027-03-28", "2027-03-29", "days")')).toBe(-1);
      expect(f('dateBetween("2027-04-15", "2027-02-15", "days")')).toBe(59);
      expect(f('dateBetween("2027-04-01", "2027-03-25", "weeks")')).toBe(1);
      expect(f('dateBetween("2026-10-26", "2026-10-25", "days")')).toBe(1);
      // Uren blijven echt verstreken tijd: van 01:00 tot 04:00 in de nacht van de zomertijd zijn 2 uur.
      expect(f('dateBetween("2027-03-28T04:00", "2027-03-28T01:00", "hours")')).toBe(2);
      expect(f('dateAdd("2026-10-25", 1, "days")')).toEqual({ start: "2026-10-26" });
      expect(f('dateAdd("2027-03-27", 1, "weeks")')).toEqual({ start: "2027-04-03" });
      expect(f('prop("D") + 1', { d: { start: "2026-10-25" } })).toEqual({ start: "2026-10-26" });
      expect(f('prop("D") - 1', { d: { start: "2027-03-29" } })).toEqual({ start: "2027-03-28" });
    });
  });

  it("op de server (UTC) met timeZone: today() en now() in Nederlandse tijd; zonder: de eigen klok", () => {
    inTz("UTC", () => {
      const now = new Date("2026-12-01T23:30:00Z");
      expect(f("today()", { now, timeZone: "Europe/Amsterdam" })).toEqual({ start: "2026-12-02" });
      expect(f("now()", { now, timeZone: "Europe/Amsterdam" })).toEqual({ start: "2026-12-02T00:30" });
      expect(f("today()", { now: new Date("2027-07-01T22:30:00Z"), timeZone: "Europe/Amsterdam" })).toEqual({ start: "2027-07-02" });
      expect(f("today()", { now })).toEqual({ start: "2026-12-01" });
    });
  });

  it("gemaakt en bewerkt om in Nederlandse tijd als de server dat vraagt", () => {
    const schema = { properties: [{ id: "c", name: "Gemaakt", type: "createdTime" }, { id: "e", name: "Bewerkt", type: "lastEditedTime" }], views: [] } as unknown as DbSchema;
    const rows: Row[] = [{ id: "r", title: "R", props: {}, createdAt: "2026-12-01T23:30:00Z", updatedAt: "2027-07-01T22:15:00Z" }];
    inTz("UTC", () => {
      expect(computeRows(rows, schema, { people: {}, related: {}, timeZone: "Europe/Amsterdam" }).rows[0].props).toEqual({ c: { start: "2026-12-02T00:30" }, e: { start: "2027-07-02T00:15" } });
      expect(computeRows(rows, schema, { people: {}, related: {} }).rows[0].props.c).toEqual({ start: "2026-12-01T23:30" });
    });
  });

  it("via de API: gemaakt om in Nederlandse tijd", async () => {
    const { ensurePrivateSpace, upsertUserFromLogin } = await import("@/lib/access");
    const { createDatabase, createRow, getDatabase, saveSchema } = await import("@/lib/databases");
    const { runTool } = await import("@/lib/api/tools");
    const { stampIn } = await import("@/lib/formula");
    const u = await upsertUserFromLogin({ entraOid: null, email: `formule-g-${Date.now()}@test.local`, name: "G" });
    const me = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    const d = await createDatabase(me, { spaceId: (await ensurePrivateSpace(me)).id }, { title: "Tijd", template: "leeg" });
    const s0 = (await getDatabase(me, d.id)).schema;
    await saveSchema(me, d.id, { ...s0, properties: [...s0.properties, { id: "c", name: "Gemaakt", type: "createdTime" }] }, s0);
    const r = await createRow(me, d.id, { title: "R" });
    const view = (await runTool(me, "get_database", { databaseId: d.id })) as { rows: { id: string; props: Record<string, unknown> }[] };
    expect(view.rows.find((x) => x.id === r.id)!.props.c).toEqual({ start: stampIn(new Date(r.createdAt), "Europe/Amsterdam", true).start });
  });
});
