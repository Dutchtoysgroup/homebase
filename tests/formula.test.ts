import { describe, expect, it } from "vitest";
import { evaluate, FormulaError, parseFormula, stampIn, toText, type FValue } from "@/lib/formula";
import { computeRows, nextIdNumber } from "@/lib/db-compute";
import type { DbSchema, Row } from "@/lib/db-model";

const run = (src: string, props: Record<string, FValue> = {}, now = new Date(2026, 11, 3, 10, 0)) =>
  evaluate(parseFormula(src), { prop: (n) => (n in props ? props[n] : null), now });

describe("formuletaal", () => {
  it.each(["2026-03-29", "2026-10-25T02:25", "2027-01-01", "ongeldig"])("behoudt datumteksten bij hergebruik van de formatter (%s)", (start) => {
    const d = new Date(start.length > 10 ? start : start + "T00:00");
    const day = d.toLocaleDateString("nl-NL", { day: "numeric", month: "short", year: "numeric" });
    expect(toText({ start })).toBe(start.length > 10 ? day + " " + start.slice(11, 16) : day);
  });

  it("rekent en volgt de rekenregels", () => {
    expect(run("1 + 2 * 3")).toBe(7);
    expect(run("(1 + 2) * 3")).toBe(9);
    expect(run("10 / 4")).toBe(2.5);
    expect(run("-3 + 1")).toBe(-2);
    expect(run("7 % 3")).toBe(1);
  });
  it("leest velden en plakt tekst", () => {
    expect(run('prop("Prijs") * prop("Aantal")', { Prijs: 2.5, Aantal: 4 })).toBe(10);
    expect(run('concat(prop("Voornaam"), " ", prop("Achternaam"))', { Voornaam: "Fay", Achternaam: "de Vries" })).toBe("Fay de Vries");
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
    people: { u1: "Fay", u2: "Nikita" },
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
    expect(errors.c).toMatch(/geen kolom/);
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
  const ctx = { people: { u1: "Fay", u2: "Stef" }, related: { T: { id: "T", title: "Taken", schema: taken, rows: takenRows }, P: { id: "P", title: "Projecten", schema: projecten, rows: [] } } };

  it("som en lijst over een formule en over 'gemaakt door' in de gekoppelde database", () => {
    const { rows } = computeRows([r("p", "P", { rel: ["a", "b"] })], projecten, ctx);
    expect(rows[0].props).toMatchObject({ som: 14, lijst: ["A!", "B!"], wie: ["Fay", "Stef"] });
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
  it("wisselt van tijdzone en hergebruikt geen eerdere datum", () => {
    const now = new Date("2026-12-31T23:59:00Z");
    expect(stampIn(now, "Europe/Amsterdam", true).start).toBe("2027-01-01T00:59");
    expect(stampIn(new Date("2026-05-01T10:00:00Z"), "Europe/Amsterdam", false).start).toBe("2026-05-01");
    expect(stampIn(now, "UTC", true).start).toBe("2026-12-31T23:59");
    expect(stampIn(now, "Europe/Amsterdam", false).start).toBe("2027-01-01");
  });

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

describe("samentellingen met datums en alleen open (R7)", () => {
  const SUB = "44444444-4444-4444-8444-444444444444";
  const r = (id: string, title: string, props: Row["props"]): Row => ({ id, title, props, createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z" });
  const taken: DbSchema = {
    properties: [
      { id: "st", name: "Status", type: "status", options: [
        { id: "todo", name: "Nog niet gestart", color: "gray", group: "todo" },
        { id: "klaar", name: "Klaar", color: "green", group: "done" },
        { id: "stop", name: "Geannuleerd", color: "gray", group: "closed" },
      ] },
      { id: "dl", name: "Deadline", type: "date" },
      { id: "uren", name: "Uren", type: "number" },
    ],
    views: [{ id: "v", name: "Tabel", type: "table", filters: [], sorts: [] }],
  };
  const rows = [
    r("a1111111-1111-4111-8111-111111111111", "Klaar en vroeg", { st: "klaar", dl: { start: "2026-12-01" }, uren: 1 }),
    r("a2222222-2222-4222-8222-222222222222", "Open", { st: "todo", dl: { start: "2026-12-10T09:00" }, uren: 2 }),
    r("a3333333-3333-4333-8333-333333333333", "Open en later", { st: "todo", dl: { start: "2026-12-20" }, uren: 4 }),
    r("a4444444-4444-4444-8444-444444444444", "Gestopt", { st: "stop", dl: { start: "2026-12-05" }, uren: 8 }),
  ];
  const ctx = { people: {}, related: { [SUB]: { id: SUB, title: "Taken", schema: taken, rows } } };
  const schemaWith = (fn: "min" | "max" | "count" | "sum" | "average" | "countNotEmpty", target: string, onlyOpen?: boolean): DbSchema => ({
    properties: [
      { id: "rel", name: "Taken", type: "relation", relation: { databaseId: SUB } },
      { id: "x", name: "X", type: "rollup", rollup: { relation: "rel", target, fn, ...(onlyOpen ? { onlyOpen } : {}) } },
    ],
    views: [{ id: "v", name: "Tabel", type: "table", filters: [], sorts: [] }],
  });
  const value = (s: DbSchema) => computeRows([r("p", "Project", { rel: rows.map((x) => x.id) })], s, ctx).rows[0].props.x;

  it("hergebruikt de koppelingen alleen binnen een rij en houdt open en alle taken apart", () => {
    const schema = schemaWith("sum", "uren", true);
    schema.properties.push(
      { ...schemaWith("sum", "uren").properties[1], id: "alles" },
      { ...schemaWith("count", "title", true).properties[1], id: "aantal" },
    );
    const source = [
      r("p", "Eerste", { rel: rows.map((x) => x.id) }),
      r("q", "Tweede", { rel: [rows[1].id, "weg", rows[1].id] }),
      r("s", "Leeg", {}),
    ];
    expect(computeRows(source, schema, ctx).rows.map((row) => row.props)).toMatchObject([
      { x: 6, alles: 15, aantal: 2 },
      { x: 4, alles: 4, aantal: 2 },
      { x: 0, alles: 0, aantal: 0 },
    ]);
    expect(computeRows(source, schema, { people: {}, related: {} }).rows[0].props).toMatchObject({
      x: null, alles: null, aantal: null,
    });
  });

  it("geeft de vroegste en laatste datum", () => {
    expect(value(schemaWith("min", "dl"))).toEqual({ start: "2026-12-01" });
    expect(value(schemaWith("max", "dl"))).toEqual({ start: "2026-12-20" });
  });

  it("telt alleen getallen mee bij een gemengde reeks en houdt lege gemiddelden leeg", () => {
    const mixed = { ...ctx, related: { [SUB]: { ...ctx.related[SUB],
      rows: rows.map((row, i) => ({ ...row, props: { x: [{ start: "2026-03-12" }, 0, -3, null][i] } })),
    } } };
    const source = [r("p", "Project", { rel: rows.map((x) => x.id) })];
    for (const [fn, expected] of [["min", -3], ["max", 0], ["average", -1.5], ["sum", -3], ["countNotEmpty", 3]] as const) {
      expect(computeRows(source, schemaWith(fn, "x"), mixed).rows[0].props.x).toBe(expected);
    }
    expect(value(schemaWith("average", "dl"))).toBeNull();
    expect(value(schemaWith("sum", "dl"))).toBe(0);
  });

  it("volgende deadline: de vroegste van de open taken", () => {
    expect(value(schemaWith("min", "dl", true))).toEqual({ start: "2026-12-10T09:00" });
  });

  it("alleen open telt ook bij aantal en som", () => {
    expect(value(schemaWith("count", "title", true))).toBe(2);
    expect(value(schemaWith("sum", "uren", true))).toBe(6);
    expect(value(schemaWith("sum", "uren"))).toBe(15);
  });

  it("niets open: leeg", () => {
    const allDone = { ...ctx, related: { [SUB]: { ...ctx.related[SUB], rows: [rows[0], rows[3]] } } };
    expect(computeRows([r("p", "Project", { rel: [rows[0].id, rows[3].id] })], schemaWith("min", "dl", true), allDone).rows[0].props.x).toBeNull();
  });

  it("zonder status: het vinkje Klaar telt", async () => {
    const { isRowOpen } = await import("@/lib/db-compute");
    const todo: DbSchema = { properties: [{ id: "k", name: "Klaar", type: "checkbox" }], views: [] };
    expect(isRowOpen(todo, { k: true })).toBe(false);
    expect(isRowOpen(todo, {})).toBe(true);
  });
});

describe("samentelling over de subitems van een bord (R7)", () => {
  const BORD = "55555555-5555-4555-8555-555555555555";
  const r = (id: string, title: string, props: Row["props"]): Row => ({ id, title, props, createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z" });
  const schema: DbSchema = {
    properties: [
      { id: "st", name: "Status", type: "status", options: [{ id: "todo", name: "Nog niet gestart", color: "gray", group: "todo" }, { id: "klaar", name: "Klaar", color: "green", group: "done" }] },
      { id: "dl", name: "Deadline", type: "date" },
      { id: "hoofd", name: "Hoofditem", type: "relation", subitems: true, relation: { databaseId: BORD } },
      { id: "volgende", name: "Volgende deadline", type: "rollup", rollup: { relation: "hoofd", target: "dl", fn: "min", onlyOpen: true } },
    ],
    views: [{ id: "v", name: "Tabel", type: "table", filters: [], sorts: [] }],
  };
  const item = r("i", "Campagne", {});
  const rows = [
    item,
    r("s1", "Banner", { hoofd: ["i"], st: "klaar", dl: { start: "2026-12-02" } }),
    r("s2", "Mail", { hoofd: ["i"], st: "todo", dl: { start: "2026-12-12" } }),
    r("s3", "Post", { hoofd: ["i"], st: "todo", dl: { start: "2026-12-08" } }),
  ];
  it("geeft op het hoofditem de vroegste open deadline van zijn subitems", () => {
    const out = computeRows(rows, schema, { people: {}, related: { [BORD]: { id: BORD, title: "Bord", schema, rows } } }).rows;
    expect(out[0].props.volgende).toEqual({ start: "2026-12-08" });
  });
});
