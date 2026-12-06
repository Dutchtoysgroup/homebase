import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, getDatabase, saveSchema } from "@/lib/databases";
import { addRecipe, boardRecipes, listAutomations, saveAutomation } from "@/lib/automations";
import { RECIPE_CATALOG, recipeSignature, recipesFor } from "@/lib/automation-recipes";
import { automationInput } from "@/lib/automation-model";
import { runTool } from "@/lib/api/tools";
import { makeDbSchema } from "@/lib/db-templates";
import { newId, type DbSchema } from "@/lib/db-model";

/** Plan 4.7: de receptengalerij. */

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `ar-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser;

beforeAll(async () => {
  [ann, bob] = await Promise.all([cu("Ann"), cu("Bob")]);
});

describe("recepten", () => {
  it("elk recept geeft een geldige automatisering, en alleen als het bord het heeft", () => {
    const schema = makeDbSchema("bord");
    const list = recipesFor(schema, { boardId: "b", me: "00000000-0000-4000-8000-000000000000" });
    expect(list.length).toBeGreaterThan(8);
    // Recepten met een link (Teams, webhook) zijn pas geldig als je de link invult in de bouwer.
    for (const r of list) expect(automationInput.safeParse(r.draft).success, r.id).toBe(!r.needsInput);
    const ids = new Set(list.map((r) => r.id));
    // Zonder subitems, Wacht op of formulier: die recepten passen niet.
    expect(ids.has("subitems-klaar")).toBe(false);
    expect(ids.has("wachten-klaar")).toBe(false);
    expect(ids.has("formulier-melden")).toBe(false);
    expect(ids.has("vastgelopen-melden")).toBe(true);
    // Elk recept heeft een unieke id in de catalogus.
    expect(new Set(RECIPE_CATALOG.map((r) => r.id)).size).toBe(RECIPE_CATALOG.length);
  });

  it("de handtekening negeert naam, aan/uit en standaardwaarden", () => {
    const a = { trigger: { type: "itemCreated" as const }, conditions: [], actions: [{ type: "assign" as const, column: "p1", who: "creator" as const, mode: "add" as const }] };
    const b = { trigger: { type: "itemCreated" as const }, conditions: [], actions: [{ type: "assign" as const, column: "p1", who: "creator" as const }] };
    expect(recipeSignature(a)).toBe(recipeSignature(b as never));
    expect(recipeSignature(a)).not.toBe(recipeSignature({ ...a, level: "subitem" }));
  });

  it("aanzetten met één klik, één keer, en alleen met bewerkrecht", async () => {
    const id = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Campagnes", template: "bord" })).id;
    await sharePage(ann, id, bob.id, "read");
    await addSubitem(ann, (await createRow(ann, id, { title: "Opzet" })).id, { title: "Sub" });
    const before = await boardRecipes(ann, id);
    expect(before.canCreate).toBe(true);
    expect(before.recipes.find((r) => r.id === "subitems-klaar")?.active).toBe(false);
    await addRecipe(ann, id, "subitems-klaar");
    const after = await boardRecipes(ann, id);
    expect(after.recipes.find((r) => r.id === "subitems-klaar")?.active).toBe(true);
    expect((await listAutomations(ann, id)).automations.some((a) => a.name === "Subitems klaar" && a.trigger.type === "subitemsDone")).toBe(true);
    await expect(addRecipe(ann, id, "subitems-klaar")).rejects.toThrow(/staat al aan/);
    await expect(addRecipe(ann, id, "klaar-teams")).rejects.toThrow(/link/);
    await expect(addRecipe(ann, id, "bestaat-niet")).rejects.toThrow(/past niet/);
    await expect(addRecipe(bob, id, "maker-eigenaar")).rejects.toThrow(/niet bewerken/);
    // Zelf gebouwd met hetzelfde werk telt ook als "staat aan".
    const r = (await boardRecipes(ann, id)).recipes.find((x) => x.id === "maker-eigenaar")!;
    expect(r.active).toBe(false);
    const draft = recipesFor((await getDatabase(ann, id)).schema as DbSchema, { boardId: id, me: ann.id }).find((x) => x.id === "maker-eigenaar")!.draft;
    await saveAutomation(ann, id, { ...draft, name: "Mijn eigen versie" });
    expect((await boardRecipes(ann, id)).recipes.find((x) => x.id === "maker-eigenaar")!.active).toBe(true);
  });

  it("formulier en Wacht op maken hun recepten beschikbaar", async () => {
    const id = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Aanvragen", template: "bord" })).id;
    const schema = (await getDatabase(ann, id)).schema as DbSchema;
    await saveSchema(ann, id, {
      ...schema,
      properties: [...schema.properties, { id: newId("p"), name: "Wacht op", type: "relation", relation: { databaseId: id }, dependsOn: true }],
      views: [...schema.views, { id: "vform", name: "Formulier", type: "form", filters: [], sorts: [], form: { title: "Aanvraag", description: "", audience: "members", questions: [{ property: "title", required: true }] } }],
    });
    const ids = (await boardRecipes(ann, id)).recipes.map((r) => r.id);
    expect(ids).toContain("formulier-melden");
    expect(ids).toContain("wachten-klaar");
    await addRecipe(ann, id, "formulier-melden");
    const a = (await listAutomations(ann, id)).automations.find((x) => x.trigger.type === "formSubmitted")!;
    expect(a.actions[0]).toMatchObject({ type: "notify", to: { users: [ann.id] } });
  });

  it("op een bord met alles (subitems, Wacht op, formulier) gaat elk recept zonder link aan", async () => {
    const id = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Alles", template: "bord" })).id;
    await addSubitem(ann, (await createRow(ann, id, { title: "Opzet" })).id, { title: "Sub" });
    const schema = (await getDatabase(ann, id)).schema as DbSchema;
    await saveSchema(ann, id, {
      ...schema,
      properties: [...schema.properties, { id: newId("p"), name: "Wacht op", type: "relation", relation: { databaseId: id }, dependsOn: true }],
      views: [...schema.views, { id: "vform", name: "Formulier", type: "form", filters: [], sorts: [], form: { title: "Aanvraag", description: "", audience: "members", questions: [{ property: "title", required: true }] } }],
    });
    const list = (await boardRecipes(ann, id)).recipes;
    expect(list.length).toBe(RECIPE_CATALOG.length);
    for (const r of list.filter((x) => !x.needsInput)) await expect(addRecipe(ann, id, r.id), r.id).resolves.toBeTruthy();
    expect((await boardRecipes(ann, id)).recipes.filter((r) => r.active).length).toBe(list.filter((x) => !x.needsInput).length);
  });

  it("via de API en MCP", async () => {
    const all = (await runTool(ann, "list_automation_recipes", {})) as { recipes: { id: string; category: string }[] };
    expect(all.recipes.length).toBe(RECIPE_CATALOG.length);
    expect(all.recipes[0].category).toMatch(/[A-Z]/);
    const id = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Via API", template: "bord" })).id;
    await runTool(ann, "add_automation_recipe", { boardId: id, recipeId: "herinnering-dag-ervoor" });
    const mine = (await runTool(ann, "list_automation_recipes", { boardId: id })) as { recipes: { id: string; active: boolean }[] };
    expect(mine.recipes.find((r) => r.id === "herinnering-dag-ervoor")?.active).toBe(true);
  });
});
