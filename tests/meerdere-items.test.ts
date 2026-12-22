import { beforeAll, describe, expect, it } from "vitest";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase } from "@/lib/databases";
import { setSharedSpaceMember } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";
import { runTool } from "@/lib/api/tools";

/** 2.1: meerdere items tegelijk aanpassen, ook via de API. */

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `bulk-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, bob: CurrentUser, board: string, other: string;

beforeAll(async () => {
  [ann, bob] = await Promise.all([cu("Ann"), cu("Bob")]);
  const team = (await createSharedSpace(ann, `Bulk ${stamp}`)).id;
  await setSharedSpaceMember(ann, team, bob.id, "edit");
  board = (await createDatabase(ann, { spaceId: team }, { title: "Campagnes", template: "bord" })).id;
  other = (await createDatabase(ann, { spaceId: team }, { title: "Anders", template: "bord" })).id;
});

describe("update_rows", () => {
  it("zet dezelfde waarde bij alle rijen, en slaat rijen van een andere database over", async () => {
    const a = await createRow(ann, board, { title: "A" });
    const b = await createRow(ann, board, { title: "B" });
    const x = await createRow(ann, other, { title: "X" });
    const r = (await runTool(bob, "update_rows", { databaseId: board, rowIds: [a.id, b.id, x.id], values: { Status: "Volledig afgerond", Eigenaar: [bob.email] } })) as { updated: number; skipped: { rowId: string }[] };
    expect(r.updated).toBe(2);
    expect(r.skipped.map((s) => s.rowId)).toEqual([x.id]);
    const { rows, schema } = await getDatabase(ann, board);
    const status = schema.properties.find((p) => p.type === "status")!;
    const done = status.options!.find((o) => o.name === "Volledig afgerond")!.id;
    const person = schema.properties.find((p) => p.type === "person")!;
    for (const id of [a.id, b.id]) {
      const row = rows.find((y) => y.id === id)!;
      expect(row.props[status.id]).toBe(done);
      expect(row.props[person.id]).toEqual([bob.id]);
    }
  });
});
