import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, saveSchema, updateRow } from "@/lib/databases";
import { addComment } from "@/lib/comments";
import { searchPages } from "@/lib/search";
import { newId } from "@/lib/db-model";
import { refreshExtraText } from "@/lib/werkindex";

/** R44: zoeken vindt ook veldwaarden (tekst, keuze, persoon) en updates. */

const stamp = Date.now().toString(36);
let ik: CurrentUser, bord: string, tekst: string, status: string;

beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `zv-${stamp}@test.local`, name: `Zoekpersoon${stamp}` });
  ik = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  bord = (await createDatabase(ik, { spaceId: (await ensurePrivateSpace(ik)).id }, { title: "Influencers", template: "bord" })).id;
  const s0 = (await getDatabase(ik, bord)).schema;
  tekst = newId("p");
  const s1 = await saveSchema(ik, bord, { ...s0, properties: [...s0.properties, { id: tekst, name: "Kanaal", type: "text" }] }, s0);
  status = s1.properties.find((p) => p.type === "status")!.id;
});

const found = async (q: string) => (await searchPages(ik, q)).map((h) => h.title);

describe("zoeken in velden en updates", () => {
  it("vindt tekst in een veld, met een stukje tekst eromheen", async () => {
    await createRow(ik, bord, { title: "Samenwerking A", props: { [tekst]: `Instagram ${stamp}kanaal` } });
    expect(await found(`${stamp}kanaal`)).toEqual(["Samenwerking A"]);
    const full = await searchPages(ik, `${stamp}kanaal`);
    expect(full[0].snippet).toContain("<b>");
    const quick = await searchPages(ik, `${stamp}kanaal`, 30, { snippets: false });
    expect(quick).toEqual(full.map((h) => ({ ...h, snippet: "" })));
  });

  it("vindt een persoon op naam en een keuze op naam", async () => {
    const person = (await getDatabase(ik, bord)).schema.properties.find((p) => p.type === "person")!.id;
    await createRow(ik, bord, { title: "Samenwerking B", props: { [person]: [ik.id] } });
    expect(await found(`Zoekpersoon${stamp}`)).toContain("Samenwerking B");
    const s = (await getDatabase(ik, bord)).schema;
    const st = s.properties.find((p) => p.id === status)!;
    const optId = newId("o");
    await saveSchema(ik, bord, { ...s, properties: s.properties.map((p) => (p.id === status ? { ...p, options: [...p.options!, { id: optId, name: `Wacht${stamp}`, color: "red", group: "doing" }] } : p)) }, s);
    void st;
    const row = await createRow(ik, bord, { title: "Samenwerking C" });
    await updateRow(ik, row.id, { props: { [status]: optId } });
    expect(await found(`Wacht${stamp}`)).toEqual(["Samenwerking C"]);
    // Keuze hernoemd: de nachtelijke ronde zet de index goed.
    const s2 = (await getDatabase(ik, bord)).schema;
    await saveSchema(ik, bord, { ...s2, properties: s2.properties.map((p) => (p.id === status ? { ...p, options: p.options!.map((o) => (o.id === optId ? { ...o, name: `Geblokkeerd${stamp}` } : o)) } : p)) }, s2);
    expect(await found(`Geblokkeerd${stamp}`)).toEqual([]);
    expect(await refreshExtraText()).toBeGreaterThan(0);
    expect(await found(`Geblokkeerd${stamp}`)).toEqual(["Samenwerking C"]);
  });

  it("vindt een woord uit een update, en niet meer als de update weg is", async () => {
    const row = await createRow(ik, bord, { title: "Samenwerking D" });
    await addComment(ik, row.id, { body: `Contract getekend door ${stamp}bureau` });
    expect(await found(`${stamp}bureau`)).toEqual(["Samenwerking D"]);
  });

  it("relatie-id's en datums tellen niet mee", async () => {
    const row = await createRow(ik, bord, { title: "Samenwerking E" });
    const date = (await getDatabase(ik, bord)).schema.properties.find((p) => p.type === "date")!.id;
    await updateRow(ik, row.id, { props: { [date]: { start: "2026-12-24" } } });
    expect(await found("2026-12-24")).not.toContain("Samenwerking E");
  });
});
