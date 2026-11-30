import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, AccessError, type CurrentUser } from "@/lib/access";
import { readContent, writeContent } from "@/lib/api/content";
import { createDatabase, createRow, getDatabase } from "@/lib/databases";
import { createFromTemplate, deleteTemplate, saveRowAsTemplate } from "@/lib/row-templates";

let liv: CurrentUser, nikki: CurrentUser;
const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  liv = cu(await upsertUserFromLogin({ entraOid: null, email: `t-liv-${stamp}@test.local`, name: `Liv ${stamp}` }));
  nikki = cu(await upsertUserFromLogin({ entraOid: null, email: `t-nikki-${stamp}@test.local`, name: `Nikki ${stamp}` }));
});

describe("sjablonen voor rijen", () => {
  it("bewaart velden en tekst, en maakt er nieuwe rijen van", async () => {
    const board = await createDatabase(liv, { spaceId: (await ensurePrivateSpace(liv)).id }, { template: "bord", title: "Campagnes" });
    const schema = (await getDatabase(liv, board.id)).schema;
    const status = schema.properties.find((p) => p.type === "status")!;
    const row = await createRow(liv, board.id, { title: "Campagne {datum}", props: { [status.id]: status.options![1].id } });
    await writeContent(liv, row.id, { markdown: "## Checklist\n\n- Doelgroep\n- Budget", mode: "replace" });

    const { template } = await saveRowAsTemplate(liv, row.id, "Nieuwe campagne");
    const fresh = await createFromTemplate(liv, board.id, template.id);
    expect(fresh.title).toMatch(/^Campagne \d+ \w+ 20\d\d$/);
    expect(fresh.props[status.id]).toBe(status.options![1].id);
    expect(((await readContent(liv, fresh.id)) as { markdown: string }).markdown).toContain("Budget");

    // Alleen lezen = geen sjablonen bewaren of gebruiken.
    await sharePage(liv, board.id, nikki.id, "read");
    await expect(saveRowAsTemplate(nikki, row.id, "x")).rejects.toBeInstanceOf(AccessError);
    await expect(createFromTemplate(nikki, board.id, template.id)).rejects.toBeInstanceOf(AccessError);

    await deleteTemplate(liv, board.id, template.id);
    expect((await getDatabase(liv, board.id)).schema.templates).toBeUndefined();
  });
});
