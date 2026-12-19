import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getSidebar, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, deleteRow, getBlockDatabases, getDatabase, getDatabaseChanges, getGroupRows, moveRow, saveSchema, updateRow } from "@/lib/databases";
import { setBoardRule } from "@/lib/boards";
import { subscribeDatabases } from "@/lib/live";
import { addGroupRows, applyChanges } from "@/lib/live-merge";
import { pgClient } from "@/db";
import type { DbSchema } from "@/lib/db-model";

/** R5: alleen wijzigingen ophalen, live seintjes, archiefgroepen die pas laden als je ze openklapt. */

const stamp = Date.now();
let eva: CurrentUser, tom: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let boardId: string;
let schema: DbSchema;
let ids: { groep: string; actief: string; klaar: string; status: string };

beforeAll(async () => {
  eva = cu(await upsertUserFromLogin({ entraOid: `l-eva-${stamp}`, email: `l-eva-${stamp}@test.local`, name: "Eva" }));
  tom = cu(await upsertUserFromLogin({ entraOid: `l-tom-${stamp}`, email: `l-tom-${stamp}@test.local`, name: "Tom" }));
  const space = (await getSidebar(eva)).privateSpace!;
  boardId = (await createDatabase(eva, { spaceId: space.space.id }, { title: "Live bord", template: "bord" })).id;
  schema = (await getDatabase(eva, boardId)).schema;
  const groep = schema.properties.find((p) => p.id === schema.board!.groupProperty)!;
  const status = schema.properties.find((p) => p.type === "status")!;
  ids = { groep: groep.id, actief: groep.options![0].id, klaar: groep.options![1].id, status: status.id };
  // De tweede groep wordt een archiefgroep.
  const next: DbSchema = { ...schema, properties: schema.properties.map((p) => (p.id === groep.id ? { ...p, options: p.options!.map((o) => (o.id === ids.klaar ? { ...o, archive: true } : o)) } : p)) };
  schema = await saveSchema(eva, boardId, next);
  await sharePage(eva, boardId, tom.id, "edit");
});

afterAll(async () => {
  await pgClient.unsafe("SELECT 1"); // verbinding netjes laten
});

describe("archiefgroepen (R5)", () => {
  let oud: string, sub: string;

  it("bewaart de archiefvlag op een groep", () => {
    const groep = schema.properties.find((p) => p.id === ids.groep)!;
    expect(groep.options!.find((o) => o.id === ids.klaar)!.archive).toBe(true);
  });

  it("stuurt een dichte archiefgroep niet mee, wel het aantal", async () => {
    await createRow(eva, boardId, { title: "Lopend", props: { [ids.groep]: ids.actief } });
    oud = (await createRow(eva, boardId, { title: "Afgerond", props: { [ids.groep]: ids.klaar } })).id;
    await createRow(eva, boardId, { title: "Ook afgerond", props: { [ids.groep]: ids.klaar } });
    // Een subitem hoort bij de groep van zijn hoofditem, ook al staat hij zelf in een andere groep.
    sub = (await addSubitem(eva, oud, { title: "Deeltaak" })).id;
    await updateRow(eva, sub, { props: { [ids.groep]: ids.actief } });

    const lazy = await getDatabase(eva, boardId, { lazyArchive: true });
    expect(lazy.rows.map((r) => r.title)).toEqual(["Lopend"]);
    const [source] = await getBlockDatabases(eva, [boardId]);
    expect(source?.rows).toEqual(lazy.rows);
    expect(lazy.board?.archived).toEqual({ [ids.klaar]: 2 }); // twee items; het subitem telt niet apart
    expect(lazy.cursor).toMatch(/^\d{4}-/);

    const all = await getDatabase(eva, boardId);
    expect(all.rows).toHaveLength(4);
    expect(all.board?.archived).toBeUndefined();
  });

  it("geeft de items van een archiefgroep als je hem openklapt, met subitems", async () => {
    const g = await getGroupRows(eva, boardId, ids.klaar);
    expect(g.rows.map((r) => r.title).sort()).toEqual(["Afgerond", "Deeltaak", "Ook afgerond"]);
    const lazy = await getDatabase(eva, boardId, { lazyArchive: true });
    const merged = addGroupRows(lazy, ids.klaar, g);
    expect(merged.rows).toHaveLength(4);
    expect(merged.board?.archived).toEqual({});
    // Daarna telt de groep gewoon mee.
    const opened = await getDatabase(eva, boardId, { lazyArchive: true, loadedGroups: [ids.klaar] });
    expect(opened.rows).toHaveLength(4);
  });

  it("gebruikt de volledige, toegestane rijenset voor een relatie naar een geopend bord", async () => {
    const space = (await getSidebar(eva)).privateSpace!.space.id;
    const { id } = await createDatabase(eva, { spaceId: space }, { title: "Takenoverzicht", template: "bord" });
    const overview = (await getDatabase(eva, id)).schema;
    await saveSchema(eva, id, { ...overview, properties: [
      ...overview.properties,
      { id: "bron", name: "Bron", type: "relation", relation: { databaseId: boardId } },
    ] }, overview);
    await sharePage(eva, id, tom.id, "read");
    const overviewFor = async (user: CurrentUser) => {
      const blocks = await getBlockDatabases(user, [id, boardId]);
      expect(blocks.find(b => b.id === boardId)!.rows.map(r => r.title)).toEqual(["Lopend"]);
      return blocks.find(b => b.id === id)!.related[boardId]!.rows;
    };
    expect(await overviewFor(eva)).toEqual((await getDatabase(eva, boardId)).rows);
    await setBoardRule(eva, boardId, { targetType: "group", targetId: ids.klaar, viewers: [eva.id], editors: null });
    try {
      expect(await overviewFor(tom)).toEqual((await getDatabase(tom, boardId)).rows);
    } finally {
      await setBoardRule(eva, boardId, { targetType: "group", targetId: ids.klaar, viewers: null, editors: null });
    }
  });

  it("een groep die je niet mag zien, geeft niets", async () => {
    await setBoardRule(eva, boardId, { targetType: "group", targetId: ids.klaar, viewers: [eva.id], editors: null });
    expect((await getGroupRows(tom, boardId, ids.klaar)).rows).toEqual([]);
    const lazy = await getDatabase(tom, boardId, { lazyArchive: true });
    expect(lazy.board?.archived).toEqual({});
    const delta = await getDatabaseChanges(tom, boardId, lazy.cursor!, { lazyArchive: true });
    expect(delta.archived).toEqual({});
    expect(delta.total).toBe(lazy.rows.length);
    expect(delta.rows.some(r => r.id === sub)).toBe(false);
    await setBoardRule(eva, boardId, { targetType: "group", targetId: ids.klaar, viewers: null, editors: null });
  });

  it("volgt alleen actieve hoofditems op hetzelfde bord en houdt de volgorde aan", async () => {
    const { space } = (await getSidebar(eva)).privateSpace!;
    const { id } = await createDatabase(eva, { spaceId: space.id }, { title: "Deeltaken", template: "bord" });
    const { schema } = await getDatabase(eva, id);
    const group = schema.properties.find(p => p.id === schema.board!.groupProperty)!;
    const [active, archive] = group.options!;
    archive.archive = true;
    await saveSchema(eva, id, schema);
    const parent = await createRow(eva, id, { title: "Hoofditem", props: { [group.id]: archive.id } });
    const child = await addSubitem(eva, parent.id, { title: "Deeltaak" });
    await updateRow(eva, child.id, { props: { [group.id]: active.id } });
    const second = await createRow(eva, id, { title: "Tweede", props: { [group.id]: active.id } });
    const titles = async () => (await getGroupRows(eva, id, active.id)).rows.map(r => r.title);
    expect(await titles()).toEqual(["Tweede"]);
    await deleteRow(eva, parent.id);
    expect(await titles()).toEqual(["Deeltaak", "Tweede"]);
    const ref = (await getDatabase(eva, id)).schema.properties.find(p => p.subitems)!;
    for (const link of [[oud], ["geen-id"], [null], "geen-lijst", []]) {
      await pgClient`UPDATE pages SET props = props || ${JSON.stringify({ [ref.id]: link })}::jsonb WHERE id = ${child.id}`;
      expect(await titles()).toEqual(["Deeltaak", "Tweede"]);
      const current = await getDatabase(eva, id, { lazyArchive: true });
      expect(current.rows.map(r => r.id)).toEqual([child.id, second.id]);
      expect(current.board?.archived).toEqual({ [archive.id]: 0 });
      const delta = await getDatabaseChanges(eva, id, current.cursor!, { lazyArchive: true });
      expect(delta.total).toBe(2);
      expect(delta.archived).toEqual(current.board?.archived);
    }
  });
});

describe("alleen wijzigingen ophalen (R5)", () => {
  it("verplaatst vooraan, tussenin en achteraan zonder een verwijderd item als buur te tellen", async () => {
    const { space } = (await getSidebar(eva)).privateSpace!;
    const { id } = await createDatabase(eva, { spaceId: space.id }, { title: "Sorteren", template: "bord" });
    const insert = (title: string) => createRow(eva, id, { title });
    const a = await insert("A");
    const positions = async () => (await getDatabase(eva, id)).rows.map(r => [r.title, r.position]);
    await moveRow(eva, a.id, null);
    expect(await positions()).toEqual([["A", 1]]);
    const b = await insert("B");
    const c = await insert("C");
    await moveRow(eva, c.id, a.id);
    expect(await positions()).toEqual([["C", 0.5], ["A", 1], ["B", 2]]);
    await moveRow(eva, c.id, b.id);
    expect(await positions()).toEqual([["A", 1], ["C", 1.5], ["B", 2]]);
    await deleteRow(eva, b.id);
    await moveRow(eva, a.id, null);
    expect(await positions()).toEqual([["C", 1.5], ["A", 2.5]]);
    await moveRow(eva, a.id, b.id);
    expect((await positions()).map(([, pos]) => pos)).toEqual([1.5, 1.5]);
  });

  it("telt per groep zonder subitems en schermt verborgen groepen af, ook als het archief open is", async () => {
    const { space } = (await getSidebar(eva)).privateSpace!;
    const { id } = await createDatabase(eva, { spaceId: space.id }, { title: "Groepstellingen", template: "bord" });
    const { schema } = await getDatabase(eva, id);
    const group = schema.properties.find(p => p.id === schema.board!.groupProperty)!;
    const [active, archive] = group.options!;
    const hidden = { ...active, id: "verstoptegroep", name: "Verborgen" };
    group.options = [active, { ...archive, archive: true }, hidden];
    await saveSchema(eva, id, schema);
    await sharePage(eva, id, tom.id, "read");
    await setBoardRule(eva, id, { targetType: "group", targetId: hidden.id, viewers: [eva.id], editors: null });
    for (const g of [active, active, archive, archive, archive, hidden]) {
      await createRow(eva, id, { title: g.name, props: { [group.id]: g.id } });
    }
    for (const viewer of [tom, eva]) {
      for (const lazyArchive of [true, false]) {
        const data = await getDatabase(viewer, id, { lazyArchive });
        const delta = await getDatabaseChanges(viewer, id, data.cursor!, { lazyArchive });
        expect(delta.total).toBe(data.rows.length);
        expect(delta.total).toBe((lazyArchive ? 2 : 5) + Number(viewer === eva));
        expect(delta.archived).toEqual(lazyArchive ? { [archive.id]: 3 } : undefined);
        if (viewer === tom) expect(delta.rows.some(r => r.title === hidden.name)).toBe(false);
      }
    }
  });

  it("geeft gewijzigde, nieuwe en verwijderde rijen, en het totaal", async () => {
    const start = await getDatabase(eva, boardId, { lazyArchive: true });
    await wait(10);
    const changes0 = await getDatabaseChanges(eva, boardId, start.cursor!, { lazyArchive: true });
    // Binnen de marge van 5 seconden komen recente rijen opnieuw mee; samenvoegen geeft hetzelfde.
    expect(applyChanges(start, changes0)?.rows.map((r) => r.id)).toEqual(start.rows.map((r) => r.id));

    const before = start.rows.find((r) => r.title === "Lopend")!;
    await updateRow(tom, before.id, { title: "Lopend (bijgewerkt)" });
    const nieuw = await createRow(tom, boardId, { title: "Nieuw van Tom", props: { [ids.groep]: ids.actief } });
    const weg = await createRow(tom, boardId, { title: "Even", props: { [ids.groep]: ids.actief } });
    await deleteRow(tom, weg.id);

    const ch = await getDatabaseChanges(eva, boardId, start.cursor!, { lazyArchive: true });
    expect(ch.schemaChanged).toBe(false);
    expect(ch.rows.map((r) => r.title)).toEqual(expect.arrayContaining(["Lopend (bijgewerkt)", "Nieuw van Tom"]));
    expect(ch.removed).toContain(weg.id);
    const merged = applyChanges(start, ch)!;
    expect(merged).not.toBeNull();
    expect(merged.rows.map((r) => r.title)).toEqual(expect.arrayContaining(["Lopend (bijgewerkt)", "Nieuw van Tom"]));
    expect(merged.rows.find((r) => r.id === weg.id)).toBeUndefined();
    expect(merged.rows.length).toBe(ch.total);
    expect(merged.cursor).toBe(ch.cursor);
    // Volgorde zoals op de server.
    const fresh = await getDatabase(eva, boardId, { lazyArchive: true });
    expect(merged.rows.map((r) => r.id)).toEqual(fresh.rows.map((r) => r.id));
    expect(nieuw.id).toBeTruthy();
  });

  it("behoudt ongewijzigde rijen bij overlap, ook bij nieuwe reacties en voorbeelden", async () => {
    const start = await getDatabase(eva, boardId, { lazyArchive: true });
    const data = { ...start, previews: {} };
    const row = start.rows[0];
    const change = {
      cursor: "volgende", total: data.rows.length, rows: [structuredClone(row)], removed: [],
      schemaChanged: false, commentCounts: {}, archived: { ...start.board?.archived },
    };
    const overlap = applyChanges(data, change)!;
    expect(overlap.cursor).toBe("volgende");
    for (const key of ["rows", "related", "previews", "commentCounts", "board"] as const) {
      expect(overlap[key]).toBe(data[key]);
    }
    const comments = applyChanges(data, { ...change, commentCounts: { [row.id]: 2 }, previews: { [row.id]: "Tekst" } })!;
    expect(comments.rows).toBe(data.rows);
    expect(comments.commentCounts?.[row.id]).toBe(2);
    expect(comments.previews?.[row.id]).toBe("Tekst");
    expect(applyChanges(comments, change)?.commentCounts?.[row.id]).toBeUndefined();
    expect(data.commentCounts?.[row.id]).toBeUndefined();
    const edit = applyChanges(data, { ...change, rows: [{ ...row, props: { ...row.props, extra: true } }] });
    expect(edit?.rows[0].props.extra).toBe(true);
  });

  it("volgt de volgorde na verplaatsen", async () => {
    const start = await getDatabase(eva, boardId, { lazyArchive: true });
    const last = start.rows[start.rows.length - 1];
    await moveRow(eva, last.id, start.rows[0].id);
    const merged = applyChanges(start, await getDatabaseChanges(eva, boardId, start.cursor!, { lazyArchive: true }))!;
    expect(merged.rows[0].id).toBe(last.id);
  });

  it("een item naar het archief: weg uit de lijst, aantal omhoog", async () => {
    const start = await getDatabase(eva, boardId, { lazyArchive: true });
    const item = start.rows.find((r) => r.title === "Nieuw van Tom")!;
    await updateRow(tom, item.id, { props: { [ids.groep]: ids.klaar } });
    const ch = await getDatabaseChanges(eva, boardId, start.cursor!, { lazyArchive: true });
    expect(ch.removed).toContain(item.id);
    expect(ch.archived).toEqual({ [ids.klaar]: (start.board!.archived![ids.klaar] ?? 0) + 1 });
    const merged = applyChanges(start, ch)!;
    expect(merged.rows.find((r) => r.id === item.id)).toBeUndefined();
    expect(merged.board?.archived?.[ids.klaar]).toBe(ch.archived![ids.klaar]);
  });

  it("schema gewijzigd of iets gemist: alles opnieuw laden", async () => {
    const start = await getDatabase(eva, boardId, { lazyArchive: true });
    const ch = await getDatabaseChanges(eva, boardId, start.cursor!, { lazyArchive: true });
    // Een rij die de browser kwijt is, merkt het totaal op.
    expect(applyChanges({ ...start, rows: start.rows.slice(1) }, { ...ch, rows: [], removed: [] })).toBeNull();
    await saveSchema(eva, boardId, { ...start.schema, views: start.schema.views.map((v) => ({ ...v, name: v.name + " 2" })) });
    const after = await getDatabaseChanges(eva, boardId, start.cursor!, { lazyArchive: true });
    expect(after.schemaChanged).toBe(true);
    expect(applyChanges(start, after)).toBeNull();
  });

  it("niets veranderd: geen rijen buiten de marge", async () => {
    const start = await getDatabase(eva, boardId, { lazyArchive: true });
    const [at, version] = start.cursor!.split("|");
    const later = `${new Date(Date.parse(at) + 60_000).toISOString()}|${version}`;
    const ch = await getDatabaseChanges(eva, boardId, later, { lazyArchive: true });
    expect(ch.rows).toEqual([]);
    expect(ch.removed).toEqual([]);
    expect(ch.total).toBe(start.rows.length);
  });

  it("een veld dat er niet toe doet (inhoud) verschuift changed_at niet", async () => {
    const row = (await getDatabase(eva, boardId)).rows[0];
    const [before] = await pgClient`SELECT changed_at::text AS changed_at FROM pages WHERE id = ${row.id}`;
    await pgClient`UPDATE pages SET search_text = 'iets' WHERE id = ${row.id}`;
    const [after] = await pgClient`SELECT changed_at::text AS changed_at FROM pages WHERE id = ${row.id}`;
    expect(after.changed_at).toBe(before.changed_at);
  });
});

describe("live seintjes (R5)", () => {
  it("meldt een wijziging aan wie luistert, en niet meer na afmelden", async () => {
    const seen: string[] = [];
    const off = await subscribeDatabases([boardId], (id) => seen.push(id));
    const row = (await getDatabase(eva, boardId)).rows[0];
    await updateRow(eva, row.id, { title: "Live!" });
    for (let i = 0; i < 40 && !seen.length; i++) await wait(25);
    expect(seen).toContain(boardId);
    off();
    seen.length = 0;
    await updateRow(eva, row.id, { title: "Stil" });
    await wait(200);
    expect(seen).toEqual([]);
  });

  it("geen seintje als er niets veranderde", async () => {
    const seen: string[] = [];
    const off = await subscribeDatabases([boardId], (id) => seen.push(id));
    const row = (await getDatabase(eva, boardId)).rows[0];
    await pgClient`UPDATE pages SET search_text = 'nog iets' WHERE id = ${row.id}`;
    await wait(200);
    off();
    expect(seen).toEqual([]);
  });
});

describe("snelheid (R5)", () => {
  it("een bord met 1000 items: wijzigingen ophalen blijft snel", async () => {
    const space = (await getSidebar(eva)).privateSpace!;
    const big = (await createDatabase(eva, { spaceId: space.space.id }, { title: "Groot bord", template: "bord" })).id;
    const s = (await getDatabase(eva, big)).schema;
    const gp = s.board!.groupProperty;
    const [g1, g2] = s.properties.find((p) => p.id === gp)!.options!;
    await pgClient`
      INSERT INTO pages (space_id, parent_id, kind, title, props, position, created_by)
      SELECT space_id, id, 'row', 'Item ' || n, jsonb_build_object(${gp}::text, CASE WHEN n % 2 = 0 THEN ${g1.id}::text ELSE ${g2.id}::text END), n, created_by
      FROM pages, generate_series(1, 1000) AS n WHERE id = ${big}`;
    let t = performance.now();
    const full = await getDatabase(eva, big);
    const fullMs = performance.now() - t;
    expect(full.rows).toHaveLength(1000);
    await updateRow(eva, full.rows[10].id, { title: "Aangepast" });
    t = performance.now();
    const ch = await getDatabaseChanges(eva, big, `${new Date(Date.now() + 10_000).toISOString()}|${full.cursor!.split("|")[1]}`);
    const deltaMs = performance.now() - t;
    expect(ch.total).toBe(1000);
    expect(fullMs).toBeLessThan(1000);
    expect(deltaMs).toBeLessThan(1000);
    console.log(`1000 items: alles laden ${fullMs.toFixed(0)} ms, wijzigingen ${deltaMs.toFixed(0)} ms`);
  });
});

it("hergebruikt de rijen bij een stille synchronisatie en controleert de aantallen", async () => {
  const data = await getDatabase(eva, boardId);
  const poll = { cursor: "volgende", rows: [], removed: [], total: data.rows.length, schemaChanged: false, commentCounts: {} };
  const next = applyChanges(data, poll)!;
  expect(next.rows).toBe(data.rows);
  expect(next.cursor).toBe("volgende");
  expect(applyChanges(data, { ...poll, total: poll.total + 1 })).toBeNull();
  expect(applyChanges(data, { ...poll, archived: { later: 5 } })?.board?.archived).toEqual({ later: 5 });
});
