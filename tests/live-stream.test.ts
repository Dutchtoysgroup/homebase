import { beforeAll, expect, it, vi } from "vitest";
import { GET } from "@/app/api/live/route";
import { createPage, ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase } from "@/lib/databases";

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
