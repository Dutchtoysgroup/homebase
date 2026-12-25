import { describe, expect, it } from "vitest";
import { createPage, ensurePrivateSpace, upsertUserFromLogin, AccessError, type CurrentUser } from "@/lib/access";
import { writeContent } from "@/lib/api/content";
import { createDatabase, createRow } from "@/lib/databases";
import { buildExport, exportHtml, exportMarkdown } from "@/lib/export";

const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

describe("exporteren", () => {
  it("pagina met subpagina's en een database, als HTML en Markdown", async () => {
    const fay = cu(await upsertUserFromLogin({ entraOid: null, email: `e-fay-${stamp}@test.local`, name: "Fay" }));
    const space = { spaceId: (await ensurePrivateSpace(fay)).id };
    const verslag = await createPage(fay, { ...space, title: "Stageverslag" });
    await writeContent(fay, verslag.id, { markdown: "Inleiding over **EXIT**. [klik](javascript:alert(1))", mode: "replace" });
    const h1 = await createPage(fay, { parentId: verslag.id, title: "Week 1" });
    await writeContent(fay, h1.id, { markdown: "- Box ingericht", mode: "replace" });
    const db = await createDatabase(fay, { parentId: verslag.id }, { title: "Uren" });
    await createRow(fay, db.id, { title: "Ontwerp" });

    const only = await buildExport(fay, verslag.id, { subpages: false });
    expect(only.sections).toHaveLength(1);
    const all = await buildExport(fay, verslag.id, { subpages: true });
    expect(all.sections.map((s) => s.title)).toEqual(["Stageverslag", "Week 1", "Uren"]);
    const html = exportHtml(all, { author: "Fay" });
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
    const fay = cu(await upsertUserFromLogin({ entraOid: null, email: `e2-fay-${stamp}@test.local`, name: "Fay" }));
    const page = await createPage(fay, { spaceId: (await ensurePrivateSpace(fay)).id, title: "Dashboard" });
    await writeContent(fay, page.id, { blocks: [{ type: "paragraph", content: "Hoi" }, { type: "chart", props: { title: "Open" } }, { type: "database", props: { databaseId: page.id } }], mode: "replace" });
    const exp = await buildExport(fay, page.id, { subpages: false });
    expect(exp.sections[0].html).toContain("[Grafiek: Open]");
  });
});
