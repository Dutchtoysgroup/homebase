import { beforeAll, describe, expect, it } from "vitest";
import { createPage, ensurePrivateSpace, sharePage, toggleFavorite, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, getDatabase } from "@/lib/databases";
import { setSharedSpaceMember } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";
import { setBoardRule } from "@/lib/boards";
import { listBoards, listBoardChoices } from "@/lib/board-list";
import { boardStats } from "@/lib/board-list-model";
import { NO_LIMITS } from "@/lib/board-model";
import { runTool } from "@/lib/api/tools";
import type { DbSchema } from "@/lib/db-model";

/** 4.10: Borden als eigen plek, met per bord een paar getallen. */

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `brd-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, cas: CurrentUser, team: string, board: string, schema: DbSchema;
let c: { groep: string; eigenaar: string; status: string; datum: string };
let s: { bezig: string; klaar: string };

beforeAll(async () => {
  [ann, bob, cas] = await Promise.all([cu("Ann"), cu("Bob"), cu("Cas")]);
  team = (await createSharedSpace(ann, `Marketing ${stamp}`)).id;
  await setSharedSpaceMember(ann, team, bob.id, "edit");
  board = (await createDatabase(ann, { spaceId: team }, { title: "Campagnes", template: "bord" })).id;
  schema = (await getDatabase(ann, board)).schema;
  const [groep, eigenaar, status, datum] = schema.properties;
  c = { groep: groep!.id, eigenaar: eigenaar!.id, status: status!.id, datum: datum!.id };
  const opt = (name: string) => status!.options!.find((o) => o.name === name)!.id;
  s = { bezig: opt("In de maak"), klaar: opt("Volledig afgerond") };
  await createRow(ann, board, { title: "Zomer", props: { [c.status]: s.bezig, [c.eigenaar]: [bob.id], [c.datum]: { start: "2020-01-01" } } });
  await createRow(ann, board, { title: "Winter", props: { [c.status]: s.klaar, [c.datum]: { start: "2020-01-01" } } });
  await createRow(ann, board, { title: "Lente", props: { [c.datum]: { start: "2999-01-01" } } });
});

describe("borden (puur)", () => {
  it("telt open, te laat en van mij; klaar telt niet als open", () => {
    const rows = [
      { props: { [c.status]: s.bezig, [c.eigenaar]: ["me"], [c.datum]: { start: "2026-12-01" } } },
      { props: { [c.status]: s.klaar, [c.datum]: { start: "2026-12-01" } } },
      { props: null },
    ];
    expect(boardStats(schema, rows, NO_LIMITS, "me", "2026-12-04")).toEqual({ items: 3, open: 2, late: 1, mine: 1 });
  });
});

describe("borden (server)", () => {
  it("per ruimte, met getallen, favorieten en wie mag maken", async () => {
    await toggleFavorite(bob, board);
    const spaces = await listBoards(bob);
    const t = spaces.find((x) => x.id === team)!;
    expect(t.kind).toBe("team");
    expect(t.canCreate).toBe(true);
    expect(t.boards).toHaveLength(1);
    expect(t.boards[0]).toMatchObject({ title: "Campagnes", items: 3, open: 2, late: 1, mine: 1, favorite: true, parentTitle: null });
    const own = spaces.find((x) => x.kind === "private")!;
    expect(own.boards).toHaveLength(0);
  });

  it("een bord op een pagina en een gedeeld bord", async () => {
    const page = await createPage(ann, { spaceId: (await ensurePrivateSpace(ann)).id, title: "Projectplan" });
    const sub = (await createDatabase(ann, { parentId: page.id }, { title: "Taken", template: "bord" })).id;
    await createDatabase(ann, { parentId: page.id }, { title: "Gewone tabel", template: "leeg" });
    const mine = (await listBoards(ann)).find((x) => x.kind === "private")!;
    expect(mine.boards.map((b) => [b.title, b.parentTitle])).toEqual([["Taken", "Projectplan"]]);

    expect((await listBoards(cas)).some((x) => x.kind === "shared")).toBe(false);
    await sharePage(ann, page.id, cas.id, "read");
    const shared = (await listBoards(cas)).find((x) => x.kind === "shared")!;
    expect(shared.canCreate).toBe(false);
    expect(shared.boards.map((b) => b.id)).toEqual([sub]);
  });

  it("afgeschermde kolommen tellen niet mee, en de API geeft hetzelfde", async () => {
    await setBoardRule(ann, board, { targetType: "column", targetId: c.status, viewers: [ann.id], editors: null });
    const forBob = (await listBoards(bob)).find((x) => x.id === team)!.boards[0]!;
    // Zonder zicht op de status telt alles als open.
    expect(forBob.open).toBe(3);
    const viaApi = (await runTool(bob, "list_boards", { query: "campa" })) as { id: string; boards: { title: string }[] }[];
    expect(viaApi.map((x) => x.boards.map((b) => b.title))).toEqual([["Campagnes"]]);
    expect(await runTool(bob, "list_boards", { query: "bestaat niet" })).toEqual([]);
  });

  it("telt per bord alleen zichtbare hoofditems, ook zonder ingevulde hoofditemrelatie", async () => {
    const id = (await createDatabase(ann, { spaceId: team }, { title: "Productie", template: "bord" })).id;
    const { schema } = await getDatabase(ann, id);
    const group = schema.properties.find((p) => p.id === schema.board!.groupProperty)!;
    const [visible, hidden] = group.options!;
    const owner = schema.properties.find((p) => p.type === "person")!;
    const parent = await createRow(ann, id, { title: "Fotoshoot", props: { [group.id]: visible.id, [owner.id]: [bob.id] } });
    await addSubitem(ann, parent.id, { title: "Locatie" });
    await createRow(ann, id, { title: "Concept", props: { [group.id]: hidden.id } });
    await setBoardRule(ann, id, { targetType: "group", targetId: hidden.id, viewers: [ann.id], editors: null });
    const boards = (await listBoards(bob)).find((x) => x.id === team)!.boards;
    expect(boards.find((b) => b.id === id)).toMatchObject({ items: 1, open: 1, mine: 1 });
    expect(boards.find((b) => b.id === board)).toMatchObject({ items: 3, open: 3 });
    expect((await listBoards(ann)).flatMap((s) => s.boards).find((b) => b.id === id)?.items).toBe(2);
  });
});

it("geeft dezelfde keuzelijst voor privé, team en via een gedeelde bovenliggende pagina", async () => {
  for (const user of [ann, bob, cas]) {
    const expected = (await listBoards(user)).map(space => ({
      ...space,
      boards: space.boards.map(({ id, title, kind, archivedAt, ownerId, favorite, updatedAt }) =>
        ({ id, title, kind, archivedAt, archivedBy: null, ownerId, favorite, updatedAt })),
    }));
    expect(await listBoardChoices(user)).toEqual(expected);
  }
  expect((await listBoardChoices(cas, board)).flatMap(s => s.boards)).toEqual([]);
});
