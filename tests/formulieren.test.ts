import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, AccessError, type CurrentUser } from "@/lib/access";
import { createDatabase, getDatabase, saveSchema } from "@/lib/databases";
import { getForm, submitForm } from "@/lib/forms";
import type { DbSchema } from "@/lib/db-model";

let liv: CurrentUser, nikki: CurrentUser, sam: CurrentUser;
const stamp = Date.now();
const cu = (u: { id: string; isAdmin: boolean; active: boolean; name: string; email: string }): CurrentUser => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  liv = cu(await upsertUserFromLogin({ entraOid: null, email: `f-liv-${stamp}@test.local`, name: `Liv ${stamp}` }));
  nikki = cu(await upsertUserFromLogin({ entraOid: null, email: `f-nikki-${stamp}@test.local`, name: `Nikki ${stamp}` }));
  sam = cu(await upsertUserFromLogin({ entraOid: null, email: `f-sam-${stamp}@test.local`, name: `Sam ${stamp}` }));
});

async function boardWithForm(audience: "members" | "everyone") {
  const board = await createDatabase(liv, { spaceId: (await ensurePrivateSpace(liv)).id }, { template: "bord", title: "Aanvragen" });
  const schema = (await getDatabase(liv, board.id)).schema as DbSchema;
  const datum = schema.properties.find((p) => p.type === "date")!;
  const status = schema.properties.find((p) => p.type === "status")!;
  const form = {
    id: "vform",
    name: "Formulier",
    type: "form" as const,
    filters: [],
    sorts: [],
    form: { title: "Nieuwe aanvraag", description: "", audience, questions: [{ property: "title", required: true }, { property: datum.id, required: true }, { property: status.id, required: false }] },
  };
  await saveSchema(liv, board.id, { ...schema, views: [...schema.views, form] });
  return { board, datum, status };
}

describe("formulieren", () => {
  it("leden van de database vullen in, ook met alleen leesrechten; anderen niet", async () => {
    const { board, datum } = await boardWithForm("members");
    await sharePage(liv, board.id, nikki.id, "read");
    const form = await getForm(nikki, board.id, "vform");
    expect(form.questions.map((q) => q.type)).toEqual(["title", "date", "status"]);

    await expect(submitForm(nikki, board.id, "vform", { title: "Poster" })).rejects.toThrow(/Vul/);
    const { id } = await submitForm(nikki, board.id, "vform", { title: "Poster", [datum.id]: { start: "2026-12-10" } });
    const rows = (await getDatabase(liv, board.id)).rows;
    const row = rows.find((r) => r.id === id)!;
    expect(row.title).toBe("Poster");
    expect(row.createdBy).toBe(nikki.id);
    // Op een bord komt een inzending in de eerste groep.
    expect(Object.values(row.props).length).toBeGreaterThan(1);

    await expect(getForm(sam, board.id, "vform")).rejects.toBeInstanceOf(AccessError);
    await expect(submitForm(sam, board.id, "vform", { title: "x" })).rejects.toBeInstanceOf(AccessError);
  });

  it("voor iedereen in Homebase: alleen met volledige toegang open te zetten, en dicht is dicht", async () => {
    const { board, datum } = await boardWithForm("everyone");
    const { id } = await submitForm(sam, board.id, "vform", { title: "Van Sam", [datum.id]: { start: "2026-12-11" }, onbekend: "genegeerd" });
    expect((await getDatabase(liv, board.id)).rows.some((r) => r.id === id)).toBe(true);
    // Sam ziet het bord zelf nog steeds niet.
    await expect(getDatabase(sam, board.id)).rejects.toBeInstanceOf(AccessError);

    const schema = (await getDatabase(liv, board.id)).schema as DbSchema;
    await saveSchema(liv, board.id, { ...schema, views: schema.views.map((v) => (v.id === "vform" ? { ...v, form: { ...v.form!, closed: true } } : v)) });
    await expect(submitForm(sam, board.id, "vform", { title: "Te laat", [datum.id]: { start: "2026-12-12" } })).rejects.toThrow(/gesloten/);

    // Nikki mag bewerken, maar geen formulier voor iedereen openzetten.
    const other = await boardWithForm("members");
    await sharePage(liv, other.board.id, nikki.id, "edit");
    const s2 = (await getDatabase(nikki, other.board.id)).schema as DbSchema;
    await expect(
      saveSchema(nikki, other.board.id, { ...s2, views: s2.views.map((v) => (v.id === "vform" ? { ...v, form: { ...v.form!, audience: "everyone" } } : v)) }),
    ).rejects.toThrow(/volledige toegang/);
  });
});
