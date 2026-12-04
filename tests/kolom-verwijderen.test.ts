import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, getDatabase, saveSchema } from "@/lib/databases";
import { saveAutomation } from "@/lib/automations";
import { setBoardRule } from "@/lib/boards";
import { newId, withoutProperties, renameInFormulas, type DbSchema } from "@/lib/db-model";
import { propertyUsage } from "@/lib/property-usage";
import { runTool } from "@/lib/api/tools";
import { db } from "@/db";
import { boardAutomations, boardRules } from "@/db/schema";

/** R41: een kolom verwijderen mag niet stil iets anders breken; hernoemen is altijd veilig. */

const stamp = Date.now();
let ik: CurrentUser, bord: string, schema: DbSchema, deadline: string, status: string, formule: string;

beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `kv-${stamp}@test.local`, name: "Kolom" });
  ik = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  const space = await ensurePrivateSpace(ik);
  bord = (await createDatabase(ik, { spaceId: space.id }, { title: "Campagnes", template: "bord" })).id;
  const s0 = (await getDatabase(ik, bord)).schema;
  deadline = s0.properties.find((p) => p.type === "date")!.id;
  status = s0.properties.find((p) => p.type === "status")!.id;
  formule = newId("p");
  const view = s0.views[0];
  schema = await saveSchema(
    ik,
    bord,
    {
      ...s0,
      board: { ...s0.board!, dueProperty: deadline },
      properties: [...s0.properties, { id: formule, name: "Dagen over", type: "formula", formula: { expression: 'dateBetween(prop("Deadline"), today(), "days")' } }],
      views: [
        { ...view, filters: [{ property: deadline, op: "isNotEmpty" }], sorts: [{ property: deadline, dir: "asc" }] },
        { id: newId("v"), name: "Aanvraag", type: "form", filters: [], sorts: [], form: { title: "Aanvraag", description: "", questions: [{ property: deadline, required: false }], audience: "members" } },
      ],
    },
    s0,
  );
  await saveAutomation(ik, bord, { name: "Deadline gezet", trigger: { type: "columnChanged", column: deadline }, actions: [{ type: "setValue", column: status, value: schema.properties.find((p) => p.id === status)!.options![0].id }] });
  await setBoardRule(ik, bord, { targetType: "column", targetId: deadline, viewers: null, editors: [ik.id] });
});

describe("wat hangt er van een kolom af", () => {
  it("noemt deadline, weergave, formulier, formule, automatisering en kolomregel", async () => {
    const uses = (await propertyUsage(ik, bord, deadline)).map((u) => u.text);
    expect(uses).toEqual(
      expect.arrayContaining([
        "Telt als deadline: Mijn werk, herinneringen en deadlinemails",
        "Vraag in formulier \"Aanvraag\"",
        "Formule \"Dagen over\"",
        "Automatisering \"Deadline gezet\" (gaat uit)",
        "Rechten op deze kolom (wie hem ziet of aanpast)",
      ]),
    );
    expect(uses.some((t) => t.startsWith("Filter, sortering in weergave"))).toBe(true);
  });

  it("de groepkolom kan niet weg", async () => {
    const uses = await propertyUsage(ik, bord, schema.board!.groupProperty);
    expect(uses.some((u) => u.kind === "board")).toBe(true);
  });

  it("ook via de API", async () => {
    const r = (await runTool(ik, "get_property_usage", { databaseId: bord, propertyId: deadline })) as { uses: unknown[] };
    expect(r.uses.length).toBeGreaterThan(4);
  });
});

describe("hernoemen", () => {
  it("neemt formules mee", async () => {
    const s = (await getDatabase(ik, bord)).schema;
    const next = await saveSchema(ik, bord, { ...s, properties: s.properties.map((p) => (p.id === deadline ? { ...p, name: "Einddatum" } : p)) }, s);
    expect(next.properties.find((p) => p.id === formule)!.formula!.expression).toBe('dateBetween(prop("Einddatum"), today(), "days")');
  });

  it("ook met enkele aanhalingstekens en rare tekens in de naam", () => {
    const s = { properties: [{ id: "f", name: "F", type: "formula", formula: { expression: "prop('Prijs ($)') * 2 + prop(\"Prijs ($)\")" } }], views: [] } as unknown as DbSchema;
    expect(renameInFormulas(s, new Map([["Prijs ($)", "Bedrag"]])).properties[0].formula!.expression).toBe('prop("Bedrag") * 2 + prop("Bedrag")');
  });
});

describe("verwijderen", () => {
  it("ruimt alles op en zet de automatisering uit", async () => {
    const s = (await getDatabase(ik, bord)).schema;
    // Zoals een oude app of de API: alleen het veld eruit, de rest laten staan.
    const next = await saveSchema(ik, bord, { ...s, properties: s.properties.filter((p) => p.id !== deadline) }, s);
    expect(next.board?.dueProperty).toBeUndefined();
    expect(next.views[0].filters).toEqual([]);
    expect(next.views[0].sorts).toEqual([]);
    expect(next.views[1].form!.questions).toEqual([]);
    const autos = await db.select({ enabled: boardAutomations.enabled }).from(boardAutomations).where(eq(boardAutomations.pageId, bord));
    expect(autos).toEqual([{ enabled: false }]);
    expect(await db.select().from(boardRules).where(eq(boardRules.pageId, bord))).toEqual([]);
  });

  it("withoutProperties laat de rest van het schema staan", () => {
    expect(withoutProperties(schema, [])).toBe(schema);
  });
});
