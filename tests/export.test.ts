import { describe, expect, it } from "vitest";
import { createPage, ensurePrivateSpace, upsertUserFromLogin, AccessError, type CurrentUser } from "@/lib/access";
import { writeContent } from "@/lib/api/content";
import { createDatabase, createRow } from "@/lib/databases";
import { buildExport, exportHtml, exportMarkdown } from "@/lib/export";

const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

describe("exporteren", () => {
  it("pagina met subpagina's en een database, als HTML en Markdown", async () => {
    const liv = cu(await upsertUserFromLogin({ entraOid: null, email: `e-liv-${stamp}@test.local`, name: "Liv" }));
    const space = { spaceId: (await ensurePrivateSpace(liv)).id };
    const verslag = await createPage(liv, { ...space, title: "Stageverslag" });
    await writeContent(liv, verslag.id, { markdown: "Inleiding over **EXIT**. [klik](javascript:alert(1))", mode: "replace" });
    const h1 = await createPage(liv, { parentId: verslag.id, title: "Week 1" });
    await writeContent(liv, h1.id, { markdown: "- Box ingericht", mode: "replace" });
    const db = await createDatabase(liv, { parentId: verslag.id }, { title: "Uren" });
    await createRow(liv, db.id, { title: "Ontwerp" });

    const only = await buildExport(liv, verslag.id, { subpages: false });
    expect(only.sections).toHaveLength(1);
    const all = await buildExport(liv, verslag.id, { subpages: true });
    expect(all.sections.map((s) => s.title)).toEqual(["Stageverslag", "Week 1", "Uren"]);
    const html = exportHtml(all, { author: "Liv" });
    expect(html).toContain("<strong>EXIT</strong>");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("<td>Ontwerp</td>");
    expect(exportMarkdown(all)).toMatch(/^# Stageverslag[\s\S]*## Week 1[\s\S]*Box ingericht/);

    const sam = cu(await upsertUserFromLogin({ entraOid: null, email: `e-sam-${stamp}@test.local`, name: "Sam" }));
    await expect(buildExport(sam, verslag.id, { subpages: true })).rejects.toBeInstanceOf(AccessError);
  });
});

describe("exporteren met eigen blokken", () => {
  it("een pagina met een database- en grafiekblok", async () => {
    const liv = cu(await upsertUserFromLogin({ entraOid: null, email: `e2-liv-${stamp}@test.local`, name: "Liv" }));
    const page = await createPage(liv, { spaceId: (await ensurePrivateSpace(liv)).id, title: "Dashboard" });
    await writeContent(liv, page.id, { blocks: [{ type: "paragraph", content: "Hoi" }, { type: "chart", props: { title: "Open" } }, { type: "database", props: { databaseId: page.id } }], mode: "replace" });
    const exp = await buildExport(liv, page.id, { subpages: false });
    expect(exp.sections[0].html).toContain("[Grafiek: Open]");
  });
});
