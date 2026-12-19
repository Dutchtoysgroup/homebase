import { beforeAll, expect, it, vi } from "vitest";
import { GET } from "@/app/api/live/route";
import { createPage, ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { listPlacements, placeItem, unplaceItem } from "@/lib/placements";
import { setBoardRule } from "@/lib/boards";
import { createDatabase, createRow, getDatabase } from "@/lib/databases";

let reader: CurrentUser;
let owner: CurrentUser;
let shared: string, privateId: string, other: string, pageId: string;
vi.mock("@/lib/session", () => ({ routeUser: async () => reader }));

beforeAll(async () => {
  const stamp = Date.now();
  owner = await upsertUserFromLogin({ entraOid: null, email: `owner-${stamp}@test.local`, name: "Eigenaar" });
  reader = await upsertUserFromLogin({ entraOid: null, email: `read-${stamp}@test.local`, name: "Lezer" });
  const spaceId = (await ensurePrivateSpace(owner)).id;
  const board = async (title: string) => (await createDatabase(owner, { spaceId }, { title, template: "bord" })).id;
  shared = await board("Gedeeld");
  privateId = await board("Alleen eigenaar");
  other = await board("Ook gedeeld");
  pageId = (await createPage(owner, { spaceId, title: "Tekst" })).id;
  for (const id of [shared, other, pageId]) await sharePage(owner, id, reader.id, "read");
});

function stream(ids: string[]) {
  const url = new URL("https://homebase.test/api/live");
  for (const id of ids) url.searchParams.append("db", id);
  return GET(new Request(url));
}

it("volgt per scherm alleen toegankelijke databases, één keer en in de gevraagde volgorde", async () => {
  const response = await stream([other, pageId, privateId, shared.toUpperCase(), shared, "-".repeat(36)]);
  expect(response.status).toBe(200);
  const channel = response.body!.getReader();
  try {
    expect(new TextDecoder().decode((await channel.read()).value)).toBe(`retry: 5000\nevent: ready\ndata: ${other},${shared}\n\n`);
  } finally {
    await channel.cancel();
  }
  expect((await stream([privateId, pageId])).status).toBe(404);
});

it("toont de titel van het bronbord alleen zolang het gekoppelde item zichtbaar is", async () => {
  const firstGroup = async (id: string) => {
    const { schema } = await getDatabase(owner, id);
    const group = schema.properties.find(p => p.id === schema.board!.groupProperty)!;
    return { key: group.id, id: group.options![0].id };
  };
  const group = await firstGroup(other);
  const item = await createRow(owner, other, { title: "Uit ander bord", props: { [group.key]: group.id } });
  const rule = { targetType: "group", targetId: group.id, editors: null };
  await placeItem(owner, { boardId: shared, groupId: (await firstGroup(shared)).id, rowId: item.id, position: 0 });
  try {
    expect(await listPlacements(reader, shared)).toMatchObject([{ title: item.title, sourceTitle: "Ook gedeeld", editable: false }]);
    await setBoardRule(owner, other, { ...rule, viewers: [owner.id] });
    expect(await listPlacements(reader, shared)).toEqual([]);
    expect(await listPlacements(owner, shared)).toMatchObject([{ sourceTitle: "Ook gedeeld", editable: true }]);
  } finally {
    await setBoardRule(owner, other, { ...rule, viewers: null });
    await unplaceItem(owner, shared, item.id);
  }
});

it("stuurt bij plaatsen, verplaatsen en losmaken alleen het id van het doelbord", async () => {
  const { schema } = await getDatabase(owner, shared);
  const groupId = schema.properties.find(p => p.id === schema.board!.groupProperty)!.options![0].id;
  const item = await createRow(owner, privateId, { title: "Verborgen bron", props: {} });
  const response = await stream([shared, privateId]);
  const channel = response.body!.getReader();
  const read = async () => new TextDecoder().decode((await channel.read()).value);
  const signal = `event: placements\ndata: ${shared}\n\n`;
  try {
    expect(await read()).toContain(`event: ready\ndata: ${shared}`);
    for (const position of [0, 1]) {
      await placeItem(owner, { boardId: shared, groupId, rowId: item.id, position });
      expect(await read()).toBe(signal);
      expect(await listPlacements(reader, shared)).toEqual([]);
    }
    await unplaceItem(owner, shared, item.id);
    expect(await read()).toBe(signal);
  } finally {
    await channel.cancel();
  }
});
