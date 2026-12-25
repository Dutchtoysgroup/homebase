import { beforeAll, describe, expect, it } from "vitest";
import { getSidebar, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { SchemaConflictError, createDatabase, getDatabase, saveSchema } from "@/lib/databases";
import { newId } from "@/lib/db-model";

const stamp = Date.now();
let fay: CurrentUser;

beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: `w-fay-${stamp}`, email: `w-fay-${stamp}@test.local`, name: "Fay" });
  fay = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
});

describe("verwijderde weergaven (issue #4 en #5)", () => {
  it("bewaart een verwijderde weergave en zet hem terug", async () => {
    const space = (await getSidebar(fay)).privateSpace!;
    const { id } = await createDatabase(fay, { spaceId: space.space.id }, { template: "todo" });
    const before = (await getDatabase(fay, id)).schema;
    const copy = { ...structuredClone(before.views[0]), id: newId("v"), name: "Vandaag (kopie)" };
    const withCopy = await saveSchema(fay, id, { ...before, views: [before.views[0], copy, ...before.views.slice(1)] }, before);
    // Kopie verwijderen: het origineel blijft, de kopie gaat naar de prullenbak.
    const after = await saveSchema(fay, id, { ...withCopy, views: withCopy.views.filter((v) => v.id !== copy.id) }, withCopy);
    expect(after.views.map((v) => v.id)).toEqual(before.views.map((v) => v.id));
    expect(after.viewTrash?.map((v) => v.name)).toEqual(["Vandaag (kopie)"]);
    // Terugzetten = de weergave weer meesturen; hij verdwijnt dan uit de prullenbak.
    const { deletedAt: _d, deletedBy: _b, ...restored } = after.viewTrash![0];
    const back = await saveSchema(fay, id, { ...after, views: [...after.views, restored] }, after);
    expect(back.views.map((v) => v.name)).toContain("Vandaag (kopie)");
    expect(back.viewTrash).toBeUndefined();
  });

  it("negeert een meegestuurde prullenbak en meldt een conflict als iemand anders het schema veranderde", async () => {
    const space = (await getSidebar(fay)).privateSpace!;
    const { id } = await createDatabase(fay, { spaceId: space.space.id }, { template: "todo" });
    const s = (await getDatabase(fay, id)).schema;
    const saved = await saveSchema(fay, id, { ...s, viewTrash: [{ ...s.views[0], deletedAt: new Date().toISOString() }] }, s);
    expect(saved.viewTrash).toBeUndefined();
    await expect(saveSchema(fay, id, { ...s, views: s.views.slice(1) }, s)).resolves.toBeTruthy();
    await expect(saveSchema(fay, id, s, s)).rejects.toBeInstanceOf(SchemaConflictError);
  });
});
