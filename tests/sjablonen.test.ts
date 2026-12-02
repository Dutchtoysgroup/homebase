import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, AccessError, type CurrentUser } from "@/lib/access";
import { readContent, writeContent } from "@/lib/api/content";
import { createDatabase, createRow, getDatabase, saveSchema } from "@/lib/databases";
import { createFromTemplate, deleteTemplate, saveRowAsTemplate, updateTemplate } from "@/lib/row-templates";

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

describe("sjablonen: standaard, namen en schema-opslag", () => {
  it("een schema opslaan (zoals de API doet, zonder sjablonen) laat de sjablonen staan", async () => {
    const tabel = await createDatabase(liv, { spaceId: (await ensurePrivateSpace(liv)).id }, { template: "leeg", title: "Influencers" });
    const row = await createRow(liv, tabel.id, { title: "Basis" });
    const { template } = await saveRowAsTemplate(liv, row.id, "Basis");
    const { templates: _t, ...zonderSjablonen } = (await getDatabase(liv, tabel.id)).schema;
    await saveSchema(liv, tabel.id, { ...zonderSjablonen, views: [...zonderSjablonen.views, { id: "vextra", name: "Extra", type: "table", filters: [], sorts: [] }] });
    const na = (await getDatabase(liv, tabel.id)).schema;
    expect(na.templates?.map((t) => t.id)).toEqual([template.id]);
    expect(na.views.some((v) => v.id === "vextra")).toBe(true);
  });

  it("titel los van de rijnaam, geen dubbele namen, en één standaardsjabloon", async () => {
    const tabel = await createDatabase(liv, { spaceId: (await ensurePrivateSpace(liv)).id }, { template: "leeg", title: "Contacten" });
    const row = await createRow(liv, tabel.id, { title: "Tijdelijk" });
    await writeContent(liv, row.id, { markdown: "## Contact\n\n- Mail:", mode: "replace" });
    const a = (await saveRowAsTemplate(liv, row.id, "Nieuw contact", { title: "Nieuw contact", isDefault: true })).template;
    expect(a.title).toBe("Nieuw contact");
    await expect(saveRowAsTemplate(liv, row.id, "nieuw CONTACT")).rejects.toBeInstanceOf(AccessError);
    const b = (await saveRowAsTemplate(liv, row.id, "Tweede", { isDefault: true })).template;
    let templates = (await getDatabase(liv, tabel.id)).schema.templates!;
    expect(templates.filter((t) => t.default).map((t) => t.id)).toEqual([b.id]);

    await updateTemplate(liv, tabel.id, a.id, { isDefault: true, title: "Contact {datum}" });
    templates = (await getDatabase(liv, tabel.id)).schema.templates!;
    expect(templates.find((t) => t.default)?.id).toBe(a.id);
    expect(templates.find((t) => t.id === a.id)?.title).toBe("Contact {datum}");

    // Zonder sjabloon-id: het standaardsjabloon; een meegegeven naam gaat voor, en de blokken krijgen eigen id's.
    const r1 = await createFromTemplate(liv, tabel.id, undefined, {}, "Anna");
    const r2 = await createFromTemplate(liv, tabel.id, undefined);
    expect(r1.title).toBe("Anna");
    expect(r2.title).toMatch(/^Contact \d+/);
    const ids = async (id: string) => ((await readContent(liv, id, "blocks")) as { blocks: { id: string }[] }).blocks.map((x) => x.id);
    const [i1, i2] = [await ids(r1.id), await ids(r2.id)];
    expect(i1.some((x) => i2.includes(x))).toBe(false);

    await updateTemplate(liv, tabel.id, a.id, { isDefault: false });
    await expect(createFromTemplate(liv, tabel.id, undefined)).rejects.toBeInstanceOf(AccessError);
  });

  it("standaardkeuze voor een status of keuzeveld bij een nieuwe rij", async () => {
    const tabel = await createDatabase(liv, { spaceId: (await ensurePrivateSpace(liv)).id }, { template: "leeg", title: "Pijplijn" });
    const schema = (await getDatabase(liv, tabel.id)).schema;
    const status = { id: "pstat", name: "Status", type: "status" as const, defaultOption: "s2", options: [
      { id: "s1", name: "Outreach", color: "yellow" as const, group: "todo" as const },
      { id: "s2", name: "In gesprek", color: "brown" as const, group: "todo" as const },
    ] };
    const land = { id: "pland", name: "Land", type: "select" as const, defaultOption: "nl", options: [{ id: "nl", name: "Nederland", color: "gray" as const }] };
    await saveSchema(liv, tabel.id, { ...schema, properties: [...schema.properties, status, land] });
    const r = await createRow(liv, tabel.id, { title: "x" });
    expect(r.props.pstat).toBe("s2");
    expect(r.props.pland).toBe("nl");
    const r2 = await createRow(liv, tabel.id, { title: "y", props: { pstat: "s1" } });
    expect(r2.props.pstat).toBe("s1");
  });
});
