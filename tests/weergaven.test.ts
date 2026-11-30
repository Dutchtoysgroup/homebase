import { beforeAll, describe, expect, it } from "vitest";
import { getSidebar, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { SchemaConflictError, createDatabase, getDatabase, saveSchema } from "@/lib/databases";
import { newId } from "@/lib/db-model";

const stamp = Date.now();
let liv: CurrentUser;

beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: `w-liv-${stamp}`, email: `w-liv-${stamp}@test.local`, name: "Liv" });
  liv = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
});

describe("verwijderde weergaven (issue #4 en #5)", () => {
  it("bewaart een verwijderde weergave en zet hem terug", async () => {
    const space = (await getSidebar(liv)).privateSpace!;
    const { id } = await createDatabase(liv, { spaceId: space.space.id }, { template: "todo" });
    const before = (await getDatabase(liv, id)).schema;
    const copy = { ...structuredClone(before.views[0]), id: newId("v"), name: "Vandaag (kopie)" };
    const withCopy = await saveSchema(liv, id, { ...before, views: [before.views[0], copy, ...before.views.slice(1)] }, before);
    // Kopie verwijderen: het origineel blijft, de kopie gaat naar de prullenbak.
    const after = await saveSchema(liv, id, { ...withCopy, views: withCopy.views.filter((v) => v.id !== copy.id) }, withCopy);
    expect(after.views.map((v) => v.id)).toEqual(before.views.map((v) => v.id));
    expect(after.viewTrash?.map((v) => v.name)).toEqual(["Vandaag (kopie)"]);
    // Terugzetten = de weergave weer meesturen; hij verdwijnt dan uit de prullenbak.
    const { deletedAt: _d, deletedBy: _b, ...restored } = after.viewTrash![0];
    const back = await saveSchema(liv, id, { ...after, views: [...after.views, restored] }, after);
    expect(back.views.map((v) => v.name)).toContain("Vandaag (kopie)");
    expect(back.viewTrash).toBeUndefined();
  });

  it("negeert een meegestuurde prullenbak en meldt een conflict als iemand anders het schema veranderde", async () => {
    const space = (await getSidebar(liv)).privateSpace!;
    const { id } = await createDatabase(liv, { spaceId: space.space.id }, { template: "todo" });
    const s = (await getDatabase(liv, id)).schema;
    const saved = await saveSchema(liv, id, { ...s, viewTrash: [{ ...s.views[0], deletedAt: new Date().toISOString() }] }, s);
    expect(saved.viewTrash).toBeUndefined();
    await expect(saveSchema(liv, id, { ...s, views: s.views.slice(1) }, s)).resolves.toBeTruthy();
    await expect(saveSchema(liv, id, s, s)).rejects.toBeInstanceOf(SchemaConflictError);
  });
});
