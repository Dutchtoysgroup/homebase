import { beforeAll, describe, expect, it } from "vitest";
import { createPage, ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, deleteRow, getDatabase } from "@/lib/databases";
import { setBoardRule } from "@/lib/boards";
import { boardTargets, bordDoel, voorgesteldBord, convertActionItems, createActionItem, taskChips } from "@/lib/action-items";
import { readContent, writeContent } from "@/lib/api/content";
import { runTool } from "@/lib/api/tools";
import { completeNote } from "@/lib/notes";

/** 4.4: actiepunten uit notities worden to-do's of items, met een live chip in de tekst. */

const stamp = Date.now();
let ik: CurrentUser, collega: CurrentUser, bord: string, notitie: string, spaceId: string;

beforeAll(async () => {
  const person = async (name: string): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `ap-${name}-${stamp}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  };
  ik = await person("ik");
  collega = await person("collega");
  spaceId = (await ensurePrivateSpace(ik)).id;
  bord = (await createDatabase(ik, { spaceId }, { title: `Campagnes ${stamp}`, template: "bord" })).id;
  await sharePage(ik, bord, collega.id, "edit");
  notitie = (await createPage(ik, { spaceId, title: "Overleg" })).id;
});

describe("één actiepunt", () => {
  it("zonder bord: een to-do voor jezelf, met datum uit de tekst", async () => {
    const r = await createActionItem(ik, notitie, { text: "Offerte opvragen morgen" });
    expect(r).toMatchObject({ kind: "todo", title: "Offerte opvragen" });
    const [chip] = await taskChips(ik, [r.id]);
    expect(chip).toMatchObject({
      title: "Offerte opvragen", done: false, database: { id: r.databaseId, title: r.databaseTitle },
    });
    expect(chip.missing).toBeFalsy();
  });

  it("met een bord en een collega: een item met eigenaar", async () => {
    const r = await createActionItem(ik, notitie, { text: "Banner maken ", people: [collega.id], pages: [notitie, bord] });
    expect(r).toMatchObject({ kind: "item", databaseId: bord, databaseTitle: `Campagnes ${stamp}`, title: "Banner maken" });
    const data = await getDatabase(ik, bord);
    const person = data.schema.properties.find((p) => p.type === "person")!;
    expect(data.rows.find((x) => x.id === r.id)!.props[person.id]).toEqual([collega.id]);
    // De collega ziet de chip ook, en hij gaat mee met de status.
    const [chip] = await taskChips(collega, [r.id]);
    expect(chip).toMatchObject({ done: false, database: { id: bord } });
    await completeNote(collega, r.id);
    expect((await taskChips(ik, [r.id]))[0]).toMatchObject({ done: true, status: { group: "done" } });
  });

  it("een collega zonder bord kan niet", async () => {
    await expect(createActionItem(ik, notitie, { text: "Bellen", people: [collega.id] })).rejects.toThrow(/bord/);
  });

  it("wat je niet kunt zien, is 'missing'", async () => {
    const r = await createActionItem(ik, notitie, { text: "Privé dingetje" });
    expect((await taskChips(collega, [r.id]))[0]).toEqual({ id: r.id, missing: true });
  });

  it("dezelfde chip maar één keer, in volgorde, met verborgen, alleen-lezen en verwijderde items", async () => {
    const id = (await createDatabase(ik, { spaceId }, { title: "Notulen", template: "bord" })).id;
    await sharePage(ik, id, collega.id, "edit");
    const { schema } = await getDatabase(ik, id);
    const group = schema.properties.find(p => p.id === schema.board!.groupProperty)!;
    const [a, b] = group.options!;
    const maak = (g: string) => createRow(ik, id, { title: g, props: { [group.id]: g } });
    const hidden = await maak(a.id);
    const read = await maak(b.id);
    const removed = await maak(b.id);
    await deleteRow(ik, removed.id);
    await setBoardRule(ik, id, { targetType: "group", targetId: a.id, viewers: [ik.id], editors: null });
    await setBoardRule(ik, id, { targetType: "group", targetId: b.id, viewers: null, editors: [ik.id] });
    expect(await taskChips(collega, [read.id, hidden.id, read.id, id, removed.id])).toEqual([
      expect.objectContaining({ id: read.id, editable: false, title: b.id }),
      { id: hidden.id, missing: true }, { id, missing: true }, { id: removed.id, missing: true },
    ]);
    expect((await taskChips(ik, [hidden.id]))[0]).toMatchObject({ editable: true, title: a.id });
  });

  it("# vindt borden waar je in mag schrijven", async () => {
    expect(await boardTargets(ik, `Campagnes ${stamp}`)).toEqual([{ id: bord, title: `Campagnes ${stamp}`, isBoard: true }]);
  });

  it("# telt de eerste acht bewerkbare resultaten en laat privé- en leesborden weg", async () => {
    const title = `Acties ${stamp}`;
    const ids: string[] = [];
    for (let i = 0; i < 11; i++) {
      const { id } = await createDatabase(ik, { spaceId }, { title: `${title} ${i}`, template: "bord" });
      if (i < 10) await sharePage(ik, id, collega.id, i === 9 ? "read" : "edit");
      if (i < 9) ids.push(id);
    }
    const matches = await boardTargets(collega, title);
    expect(matches).toHaveLength(8);
    expect(matches.every(m => ids.includes(m.id))).toBe(true);
  });
});

describe("alle open vinkjes in één keer", () => {
  it("zet ze om, laat afgevinkte en mislukte staan, en schrijft chips in de tekst", async () => {
    const page = (await createPage(ik, { spaceId, title: "Notulen" })).id;
    await writeContent(ik, page, {
      mode: "replace",
      blocks: [
        { type: "checkListItem", props: { checked: false }, content: "Persbericht schrijven vrijdag" },
        { type: "checkListItem", props: { checked: true }, content: "Al gedaan" },
        {
          type: "checkListItem",
          props: { checked: false },
          content: [
            { type: "text", text: "Fotos kiezen ", styles: {} },
            { type: "mention", props: { kind: "person", targetId: collega.id, label: "collega" } },
            { type: "mention", props: { kind: "page", targetId: bord, label: "Campagnes" } },
          ],
        },
        { type: "checkListItem", props: { checked: false }, content: [{ type: "text", text: "Zonder bord ", styles: {} }, { type: "mention", props: { kind: "person", targetId: collega.id, label: "collega" } }] },
      ],
    });
    const r = await convertActionItems(ik, page);
    expect(r.created.map((c) => [c.title, c.kind])).toEqual([["Persbericht schrijven", "todo"], ["Fotos kiezen", "item"]]);
    expect(r.skipped).toHaveLength(1);
    const { blocks } = (await readContent(ik, page, "blocks")) as { blocks: { type: string; props: Record<string, unknown>; content: { type: string; props?: Record<string, unknown> }[] }[] };
    expect(blocks.map((b) => b.type)).toEqual(["paragraph", "checkListItem", "paragraph", "checkListItem"]);
    expect(blocks[0].content[0]).toMatchObject({ type: "mention", props: { kind: "task", targetId: r.created[0].id } });
    // Nog een keer: niets meer te doen (de chips tellen niet opnieuw).
    expect((await convertActionItems(ik, page)).created).toHaveLength(0);
  });

  it("via de API", async () => {
    const page = (await createPage(ik, { spaceId, title: "API" })).id;
    await writeContent(ik, page, { mode: "replace", markdown: "- [ ] Mail sturen\n- [x] Klaar" });
    const r = (await runTool(ik, "convert_action_items", { pageId: page })) as { created: { title: string }[] };
    expect(r.created.map((c) => c.title)).toEqual(["Mail sturen"]);
  });
});

describe("het bord dat we bij een regel voorstellen (besluit 43)", () => {
  it("eerst het bord op de pagina, dan het laatst gebruikte uit dezelfde ruimte, met de groep waar het item landt", async () => {
    const ander = (await createDatabase(ik, { spaceId }, { title: "Ander bord", template: "bord" })).id;
    const op = await voorgesteldBord(ik, notitie, [bord], ander);
    expect(op).toMatchObject({ id: bord, title: `Campagnes ${stamp}` });
    expect((await voorgesteldBord(ik, notitie, [], ander))?.id).toBe(ander);
    expect((await voorgesteldBord(ik, notitie, [], null))?.id).toBeTruthy();
    // De groep in het chipje is de groep waar het item echt komt.
    const r = await createActionItem(ik, notitie, { text: "Folder nakijken", pages: [bord] });
    const { schema, rows } = await getDatabase(ik, bord);
    const groep = schema.properties.find((p) => p.id === schema.board!.groupProperty)!;
    expect(groep.options!.find((o) => o.id === rows.find((x) => x.id === r.id)!.props[groep.id])!.name).toBe(op!.groep);
    // Op de pagina van een item: het bord waar het op staat.
    expect((await voorgesteldBord(ik, r.id, [], ander))?.id).toBe(bord);
  });

  it("nooit een bord waar je niets op mag zetten, of een bord uit een andere ruimte", async () => {
    const eigen = (await ensurePrivateSpace(collega)).id;
    const vanCollega = (await createPage(collega, { spaceId: eigen, title: "Van collega" })).id;
    expect(await voorgesteldBord(collega, vanCollega, [], bord)).toBeNull();
    const dicht = (await createDatabase(ik, { spaceId }, { title: "Dicht", template: "bord" })).id;
    expect(await bordDoel(collega, [dicht])).toBeNull();
    await sharePage(ik, dicht, collega.id, "read");
    expect(await bordDoel(collega, [dicht])).toBeNull();
    // Een tabel zonder groepen stellen we niet voor, maar noemen mag.
    const tabel = (await createDatabase(ik, { spaceId }, { title: "Tabel", template: "notities" })).id;
    expect(await bordDoel(ik, [tabel])).toBeNull();
    expect(await bordDoel(ik, [tabel], true)).toEqual({ id: tabel, title: "Tabel", groep: null });
    await expect(voorgesteldBord(collega, notitie, [], null)).rejects.toThrow();
  });
});
