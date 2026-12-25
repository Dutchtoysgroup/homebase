import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, AccessError, type CurrentUser } from "@/lib/access";
import { readContent, writeContent } from "@/lib/api/content";
import { createDatabase, createRow, getDatabase, saveSchema } from "@/lib/databases";
import { createFromTemplate, deleteTemplate, saveRowAsTemplate, updateTemplate } from "@/lib/row-templates";
import { newId } from "@/lib/db-model";

let fay: CurrentUser, nikita: CurrentUser;
const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  fay = cu(await upsertUserFromLogin({ entraOid: null, email: `t-fay-${stamp}@test.local`, name: `Fay ${stamp}` }));
  nikita = cu(await upsertUserFromLogin({ entraOid: null, email: `t-nikita-${stamp}@test.local`, name: `Nikita ${stamp}` }));
});

describe("sjablonen voor rijen", () => {
  it("bewaart velden en tekst, en maakt er nieuwe rijen van", async () => {
    const board = await createDatabase(fay, { spaceId: (await ensurePrivateSpace(fay)).id }, { template: "bord", title: "Campagnes" });
    const schema = (await getDatabase(fay, board.id)).schema;
    const status = schema.properties.find((p) => p.type === "status")!;
    const row = await createRow(fay, board.id, { title: "Campagne {datum}", props: { [status.id]: status.options![1].id } });
    await writeContent(fay, row.id, { markdown: "## Checklist\n\n- Doelgroep\n- Budget", mode: "replace" });

    const { template } = await saveRowAsTemplate(fay, row.id, "Nieuwe campagne");
    const fresh = await createFromTemplate(fay, board.id, template.id);
    expect(fresh.title).toMatch(/^Campagne \d+ \w+ 20\d\d$/);
    expect(fresh.props[status.id]).toBe(status.options![1].id);
    expect(((await readContent(fay, fresh.id)) as { markdown: string }).markdown).toContain("Budget");

    // Alleen lezen = geen sjablonen bewaren of gebruiken.
    await sharePage(fay, board.id, nikita.id, "read");
    await expect(saveRowAsTemplate(nikita, row.id, "x")).rejects.toBeInstanceOf(AccessError);
    await expect(createFromTemplate(nikita, board.id, template.id)).rejects.toBeInstanceOf(AccessError);

    await deleteTemplate(fay, board.id, template.id);
    expect((await getDatabase(fay, board.id)).schema.templates).toBeUndefined();
  });
});

describe("sjablonen: standaard, namen en schema-opslag", () => {
  it("een schema opslaan (zoals de API doet, zonder sjablonen) laat de sjablonen staan", async () => {
    const tabel = await createDatabase(fay, { spaceId: (await ensurePrivateSpace(fay)).id }, { template: "leeg", title: "Influencers" });
    const row = await createRow(fay, tabel.id, { title: "Basis" });
    const { template } = await saveRowAsTemplate(fay, row.id, "Basis");
    const { templates: _t, ...zonderSjablonen } = (await getDatabase(fay, tabel.id)).schema;
    await saveSchema(fay, tabel.id, { ...zonderSjablonen, views: [...zonderSjablonen.views, { id: "vextra", name: "Extra", type: "table", filters: [], sorts: [] }] });
    const na = (await getDatabase(fay, tabel.id)).schema;
    expect(na.templates?.map((t) => t.id)).toEqual([template.id]);
    expect(na.views.some((v) => v.id === "vextra")).toBe(true);
  });

  it("titel los van de rijnaam, geen dubbele namen, en één standaardsjabloon", async () => {
    const tabel = await createDatabase(fay, { spaceId: (await ensurePrivateSpace(fay)).id }, { template: "leeg", title: "Contacten" });
    const row = await createRow(fay, tabel.id, { title: "Tijdelijk" });
    await writeContent(fay, row.id, { markdown: "## Contact\n\n- Mail:", mode: "replace" });
    const a = (await saveRowAsTemplate(fay, row.id, "Nieuw contact", { title: "Nieuw contact", isDefault: true })).template;
    expect(a.title).toBe("Nieuw contact");
    await expect(saveRowAsTemplate(fay, row.id, "nieuw CONTACT")).rejects.toBeInstanceOf(AccessError);
    const b = (await saveRowAsTemplate(fay, row.id, "Tweede", { isDefault: true })).template;
    let templates = (await getDatabase(fay, tabel.id)).schema.templates!;
    expect(templates.filter((t) => t.default).map((t) => t.id)).toEqual([b.id]);

    await updateTemplate(fay, tabel.id, a.id, { isDefault: true, title: "Contact {datum}" });
    templates = (await getDatabase(fay, tabel.id)).schema.templates!;
    expect(templates.find((t) => t.default)?.id).toBe(a.id);
    expect(templates.find((t) => t.id === a.id)?.title).toBe("Contact {datum}");

    // Zonder sjabloon-id: het standaardsjabloon; een meegegeven naam gaat voor, en de blokken krijgen eigen id's.
    const r1 = await createFromTemplate(fay, tabel.id, undefined, {}, "Anna");
    const r2 = await createFromTemplate(fay, tabel.id, undefined);
    expect(r1.title).toBe("Anna");
    expect(r2.title).toMatch(/^Contact \d+/);
    const ids = async (id: string) => ((await readContent(fay, id, "blocks")) as { blocks: { id: string }[] }).blocks.map((x) => x.id);
    const [i1, i2] = [await ids(r1.id), await ids(r2.id)];
    expect(i1.some((x) => i2.includes(x))).toBe(false);

    await updateTemplate(fay, tabel.id, a.id, { isDefault: false });
    await expect(createFromTemplate(fay, tabel.id, undefined)).rejects.toBeInstanceOf(AccessError);
  });

  it("standaardkeuze voor een status of keuzeveld bij een nieuwe rij", async () => {
    const tabel = await createDatabase(fay, { spaceId: (await ensurePrivateSpace(fay)).id }, { template: "leeg", title: "Pijplijn" });
    const schema = (await getDatabase(fay, tabel.id)).schema;
    const status = { id: "pstat", name: "Status", type: "status" as const, defaultOption: "s2", options: [
      { id: "s1", name: "Outreach", color: "yellow" as const, group: "todo" as const },
      { id: "s2", name: "In gesprek", color: "brown" as const, group: "todo" as const },
    ] };
    const land = { id: "pland", name: "Land", type: "select" as const, defaultOption: "nl", options: [{ id: "nl", name: "Nederland", color: "gray" as const }] };
    await saveSchema(fay, tabel.id, { ...schema, properties: [...schema.properties, status, land] });
    const r = await createRow(fay, tabel.id, { title: "x" });
    expect(r.props.pstat).toBe("s2");
    expect(r.props.pland).toBe("nl");
    const r2 = await createRow(fay, tabel.id, { title: "y", props: { pstat: "s1" } });
    expect(r2.props.pstat).toBe("s1");
  });
});

describe("sjablonen en schema tegelijk aanpassen (groep J)", () => {
  /** Zoals de browser: bij een conflict één keer opnieuw op de nieuwste versie. */
  async function addFieldLikeBrowser(u: CurrentUser, dbId: string, field: { id: string; name: string; type: "text" }) {
    const base = (await getDatabase(u, dbId)).schema;
    try {
      await saveSchema(u, dbId, { ...base, properties: [...base.properties, field] }, base);
    } catch {
      const fresh = (await getDatabase(u, dbId)).schema;
      await saveSchema(u, dbId, { ...fresh, properties: [...fresh.properties, field] }, fresh);
    }
  }

  it("een sjabloon bewaren, aanpassen of weghalen gooit een veld dat net bijkwam niet weg", async () => {
    const u = cu(await upsertUserFromLogin({ entraOid: null, email: `sj-j-${stamp}@test.local`, name: "J" }));
    const d = await createDatabase(u, { spaceId: (await ensurePrivateSpace(u)).id }, { title: "Tegelijk", template: "leeg" });
    const row = await createRow(u, d.id, { title: "R" });
    for (let i = 0; i < 6; i++) {
      const field = { id: newId("p"), name: `Veld ${i}`, type: "text" as const };
      const t = await saveRowAsTemplate(u, row.id, `Sjabloon ${i}`);
      const other = { id: newId("p"), name: `Ander ${i}`, type: "text" as const };
      await Promise.all([addFieldLikeBrowser(u, d.id, field), updateTemplate(u, d.id, t.template.id, { title: `Titel ${i}` })]);
      await Promise.all([addFieldLikeBrowser(u, d.id, other), i % 2 ? deleteTemplate(u, d.id, t.template.id) : saveRowAsTemplate(u, row.id, `Extra ${i}`)]);
      const after = (await getDatabase(u, d.id)).schema;
      expect(after.properties.map((p) => p.id)).toEqual(expect.arrayContaining([field.id, other.id]));
      if (i % 2 === 0) expect(after.templates?.find((x) => x.id === t.template.id)?.title).toBe(`Titel ${i}`);
      else expect(after.templates?.some((x) => x.id === t.template.id)).toBe(false);
    }
  });

  it("na het verwijderen van een weergave is de volgende wijziging geen conflict met jezelf", async () => {
    const u = cu(await upsertUserFromLogin({ entraOid: null, email: `sj-j2-${stamp}@test.local`, name: "J2" }));
    const d = await createDatabase(u, { spaceId: (await ensurePrivateSpace(u)).id }, { title: "Weergaven", template: "leeg" });
    const s0 = (await getDatabase(u, d.id)).schema;
    const extra = { ...s0.views[0], id: newId("v"), name: "Tweede" };
    const s1 = await saveSchema(u, d.id, { ...s0, views: [...s0.views, extra] }, s0);
    // De browser haalt de tweede weergave weg en past vóór het antwoord al iets anders aan (op zijn eigen nieuwe stand).
    const optimistic = { ...s1, views: s1.views.filter((v) => v.id !== extra.id) };
    await saveSchema(u, d.id, optimistic, s1);
    const renamed = { ...optimistic, views: optimistic.views.map((v, i) => (i === 0 ? { ...v, name: "Hernoemd" } : v)) };
    const saved = await saveSchema(u, d.id, renamed, optimistic);
    expect(saved.views.map((v) => v.name)).toEqual(["Hernoemd"]);
    // De verwijderde weergave staat nog in de prullenbak (terug te zetten).
    expect(saved.viewTrash?.some((v) => v.id === extra.id)).toBe(true);
    // Een echte wijziging van iemand anders blijft wel een conflict.
    await expect(saveSchema(u, d.id, { ...optimistic, views: optimistic.views.map((v) => ({ ...v, name: "Oud" })) }, optimistic)).rejects.toThrow(/Iemand anders/);
  });
});
