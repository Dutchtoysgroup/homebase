import { beforeAll, describe, expect, it } from "vitest";
import { createPage, ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, getDatabase, updateRow } from "@/lib/databases";
import { addNote, quickAddTask } from "@/lib/notes";
import { describeHits, searchPages } from "@/lib/search";
import type { DbSchema } from "@/lib/db-model";

/** Plan 4.10: zoeken en Ctrl+K tonen wat elk resultaat is (pagina, bord, item, to-do, notitie), met de status. */

const stamp = Date.now();
let ann: CurrentUser;
beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `zs-ann-${stamp}@test.local`, name: "Ann" });
  ann = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
});

describe("soort en status van zoekresultaten", () => {
  it("pagina, bord, item met status, subitem, to-do en notitie", async () => {
    const word = `zebra${stamp}`;
    const space = (await ensurePrivateSpace(ann)).id;
    const page = await createPage(ann, { spaceId: space, title: `Plan ${word}` });
    const board = (await createDatabase(ann, { spaceId: space }, { title: `Bord ${word}`, template: "bord" })).id;
    const schema = (await getDatabase(ann, board)).schema as DbSchema;
    const status = schema.properties.find((p) => p.type === "status" && p.level !== "subitem" && p.id !== schema.board?.groupProperty)!;
    const bezig = status.options!.find((o) => o.group === "doing")!;
    const item = await createRow(ann, board, { title: `Item ${word}` });
    await updateRow(ann, item.id, { props: { [status.id]: bezig.id } });
    const sub = await addSubitem(ann, item.id, { title: `Sub ${word}` });
    const todo = await quickAddTask(ann, `Bellen ${word}`, null);
    const note = await addNote(ann, { title: `Idee ${word}` });

    const hits = await searchPages(ann, word, 20);
    const info = await describeHits(ann, hits);
    expect(await describeHits(ann, [])).toEqual({});
    expect(await describeHits(ann, hits.filter((h) => h.id === page.id || h.id === board))).toEqual({
      [page.id]: info[page.id], [board]: info[board],
    });
    expect(info[page.id]).toMatchObject({ type: "page", href: `/p/${page.id}` });
    expect(info[board]).toMatchObject({ type: "board" });
    expect(info[item.id]).toMatchObject({ type: "item", status: { label: bezig.name }, href: `?item=${item.id}` });
    expect(info[sub.id]).toMatchObject({ type: "subitem" });
    expect(info[(todo as { id: string }).id]?.type).toBe("todo");
    expect(info[note.id]).toMatchObject({ type: "note", status: null });

    // Bij een item staat het bord erbij (NAV-14); een notitie, to-do of pagina staat op geen bord.
    const bordVan = Object.fromEntries(hits.map((h) => [h.id, h.boardTitle]));
    expect(bordVan).toMatchObject({ [item.id]: `Bord ${word}`, [sub.id]: `Bord ${word}`, [page.id]: null, [board]: null, [note.id]: null });
  });

  it("noemt het bord niet bij een item dat los met je gedeeld is", async () => {
    const word = `okapi${stamp}`;
    const b = await upsertUserFromLogin({ entraOid: null, email: `zs-bob-${stamp}@test.local`, name: "Bob" });
    const bob: CurrentUser = { id: b.id, isAdmin: false, active: true, name: b.name, email: b.email };
    const board = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Geheim project", template: "bord" })).id;
    const item = await createRow(ann, board, { title: `Item ${word}` });
    await sharePage(ann, item.id, bob.id, "read");
    expect(await searchPages(bob, word)).toMatchObject([{ id: item.id, boardTitle: null }]);
    await sharePage(ann, board, bob.id, "read");
    expect(await searchPages(bob, word)).toMatchObject([{ id: item.id, boardTitle: "Geheim project" }]);
  });
});
