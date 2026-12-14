import { beforeAll, describe, expect, it } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, pages } from "@/db/schema";
import { AccessError, createPage, getPageAccess, getSidebar, listTrash, renamePage, trashPage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addOption, createDatabase, createRow, deleteRow, getDatabase, saveSchema, SchemaConflictError, updateRow } from "@/lib/databases";
import { mapDatabase } from "@/lib/notion/convert";
import { dbSchemaSchema } from "@/lib/db-validation";

const stamp = Date.now();
let liv: CurrentUser, nikki: CurrentUser, admin: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });
const privateSpace = async (u: CurrentUser) => (await getSidebar(u)).privateSpace!;

beforeAll(async () => {
  liv = cu(await upsertUserFromLogin({ entraOid: `hd-liv-${stamp}`, email: `hd-liv-${stamp}@test.local`, name: "Liv" }));
  nikki = cu(await upsertUserFromLogin({ entraOid: `hd-nikki-${stamp}`, email: `hd-nikki-${stamp}@test.local`, name: "Nikki" }));
  admin = { ...cu(await upsertUserFromLogin({ entraOid: `hd-admin-${stamp}`, email: `hd-admin-${stamp}@test.local`, name: "Beheer" })), isAdmin: true };
});

describe("prullenbak", () => {
  it("weigert bewerken van, en aanmaken onder, een pagina in de prullenbak", async () => {
    const space = await privateSpace(liv);
    const parent = await createPage(liv, { spaceId: space.space.id, title: "Ouder" });
    await trashPage(liv, parent.id);
    await expect(renamePage(liv, parent.id, "Toch nog")).rejects.toBeInstanceOf(AccessError);
    await expect(createPage(liv, { parentId: parent.id, title: "Kind" })).rejects.toBeInstanceOf(AccessError);
  });

  it("neemt bij een verwijderde rij ook wat eronder hangt mee", async () => {
    const space = await privateSpace(liv);
    const { id } = await createDatabase(liv, { spaceId: space.space.id });
    const row = await createRow(liv, id, { title: "Rij" });
    const sub = await createPage(liv, { parentId: row.id, title: "Onder de rij" });
    await deleteRow(liv, row.id);
    const [r] = await db.select({ deletedAt: pages.deletedAt }).from(pages).where(eq(pages.id, sub.id));
    expect(r.deletedAt).not.toBeNull();
  });

  it("blijft werken als een verlopen pagina nog een levende subpagina heeft", async () => {
    const space = await privateSpace(liv);
    const parent = await createPage(liv, { spaceId: space.space.id, title: "Oud" });
    const child = await createPage(liv, { parentId: parent.id, title: "Leeft nog" });
    const other = await createPage(liv, { spaceId: space.space.id, title: "Ook oud" });
    // Zoals oude data: ouder verlopen in de prullenbak, kind niet verwijderd.
    await db.update(pages).set({ deletedAt: sql`now() - interval '40 days'` }).where(inArray(pages.id, [parent.id, other.id]));
    await expect(listTrash(liv)).resolves.toBeDefined();
    const left = await db.select({ id: pages.id }).from(pages).where(inArray(pages.id, [parent.id, child.id, other.id]));
    expect(left.map((p) => p.id).sort()).toEqual([parent.id, child.id].sort()); // "Ook oud" is opgeruimd, de rest niet
  });
});

describe("databases tegelijk bewerken", () => {
  it("weigert een schema dat op een verouderde versie is gebaseerd", async () => {
    const space = await privateSpace(liv);
    const { id } = await createDatabase(liv, { spaceId: space.space.id }, { template: "taken" });
    const stale = (await getDatabase(liv, id)).schema;
    const added = { ...stale, properties: [...stale.properties, { id: "p-nieuw", name: "Platform", type: "text" as const }] };
    await saveSchema(liv, id, added, stale);
    const renamedView = { ...stale, views: stale.views.map((v, i) => (i === 0 ? { ...v, name: "Andere naam" } : v)) };
    await expect(saveSchema(liv, id, renamedView, stale)).rejects.toBeInstanceOf(SchemaConflictError);
    expect((await getDatabase(liv, id)).schema.properties.map((p) => p.name)).toContain("Platform");
  });

  it("voegt een keuze toe zonder andere schemawijzigingen te wissen", async () => {
    const space = await privateSpace(liv);
    const { id } = await createDatabase(liv, { spaceId: space.space.id }, { template: "taken" });
    const before = (await getDatabase(liv, id)).schema;
    const select = before.properties.find((p) => p.type === "select" || p.type === "status")!;
    await saveSchema(liv, id, { ...before, properties: [...before.properties, { id: "p-extra", name: "Extra", type: "text" as const }] }, before);
    const next = await addOption(liv, id, select.id, { id: "o-nieuw", name: "Nieuw", color: "blue" });
    expect(next.properties.map((p) => p.id)).toContain("p-extra");
    expect(next.properties.find((p) => p.id === select.id)!.options!.map((o) => o.id)).toContain("o-nieuw");
  });

  it("voegt celwijzigingen van twee mensen samen", async () => {
    const space = await privateSpace(liv);
    const { id } = await createDatabase(liv, { spaceId: space.space.id }, { template: "taken" });
    const data = await getDatabase(liv, id);
    const [a, b] = data.schema.properties.filter((p) => p.type === "text" || p.type === "date" || p.type === "checkbox");
    const row = await createRow(liv, id, { title: "Samen" });
    const valueFor = (t: string) => (t === "checkbox" ? true : t === "date" ? { start: "2026-12-01" } : "tekst");
    await Promise.all([
      updateRow(liv, row.id, { props: { [a.id]: valueFor(a.type) } }),
      b ? updateRow(liv, row.id, { props: { [b.id]: valueFor(b.type) } }) : Promise.resolve(),
    ]);
    const after = (await getDatabase(liv, id)).rows[0].props;
    expect(after[a.id]).toBeTruthy();
    if (b) expect(after[b.id]).toBeTruthy();
  });
});

describe("Notion-import binnen de grenzen", () => {
  it("kort te veel velden en keuzes in, zodat het schema geldig blijft", () => {
    const skipped: string[] = [];
    const properties: Record<string, unknown> = { Naam: { type: "title" } };
    for (let i = 0; i < 60; i++) properties[`Veld ${i}`] = { type: "rich_text" };
    properties["Tags"] = { type: "multi_select", multi_select: { options: Array.from({ length: 250 }, (_, i) => ({ id: `t${i}`, name: `Tag ${i}`, color: "blue" })) } };
    const mapping = mapDatabase({ properties }, { skip: (w: string) => skipped.push(w) });
    expect(() => dbSchemaSchema.parse(mapping.schema)).not.toThrow();
    expect(mapping.schema.properties.length).toBeLessThanOrEqual(50);
    expect(skipped.length).toBeGreaterThan(0);
  });
});

describe("geen beheerdersinzage", () => {
  it("laat een beheerder ook via achtergrondverzoeken niet in een privé-pagina", async () => {
    const space = await privateSpace(nikki);
    const page = await createPage(nikki, { spaceId: space.space.id, title: "Privé" });
    await expect(getPageAccess(admin, page.id)).rejects.toBeInstanceOf(AccessError);
    const rows = await db.select({ id: auditLog.id }).from(auditLog).where(eq(auditLog.pageId, page.id));
    expect(rows).toHaveLength(0);
  });
});

describe("sjablonen", () => {
  it("vult een sjabloonpagina maar één keer, ook bij twee gelijktijdige pogingen", async () => {
    const { fillTemplate, readContent } = await import("@/lib/api/content");
    const space = await privateSpace(liv);
    const page = await createPage(liv, { spaceId: space.space.id, title: "Notulen" });
    // De markering zelf zetten (zonder setTemplate, dat meteen vult), zoals bij een oude, nog niet gevulde pagina.
    await db.update(pages).set({ content: { template: "notulen", refs: {} } }).where(eq(pages.id, page.id));
    const results = await Promise.all([fillTemplate(liv, page.id), fillTemplate(liv, page.id)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const { markdown } = (await readContent(liv, page.id)) as { markdown: string };
    expect(markdown.match(/Actiepunten/g)).toHaveLength(1);
  });
});
