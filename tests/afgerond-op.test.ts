import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { createDatabase, createRow, getDatabase, saveSchema, updateRow } from "@/lib/databases";
import { completedPatch, type DbSchema, type Property } from "@/lib/db-model";
import { listActivity } from "@/lib/activity";

/** R55: de slimme kolom Afgerond op. */

const stamp = Date.now();
let ann: CurrentUser, board: string, schema: DbSchema, status: Property;
let s: { bezig: string; klaar: string; gestopt: string };
/** Opgeslagen als tijdstip (ISO); de app en de API maken er een datum van (computeRows). */
const done = (props: Record<string, unknown>, id: string) => (typeof props[id] === "string" ? { start: props[id] as string } : (props[id] as null | undefined));

beforeAll(async () => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `afg-${stamp}@test.local`, name: "Ann" });
  ann = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  board = (await createDatabase(ann, { spaceId: (await ensurePrivateSpace(ann)).id }, { title: "Acties", template: "bord" })).id;
  schema = (await getDatabase(ann, board)).schema;
  status = schema.properties.find((p) => p.type === "status")!;
  const opt = (name: string) => status.options!.find((o) => o.name === name)!.id;
  s = { bezig: opt("In de maak"), klaar: opt("Volledig afgerond"), gestopt: opt("Geannuleerd") };
});

describe("Afgerond op", () => {
  it("puur: zet bij klaar, laat staan bij nog eens klaar, maakt leeg bij terug; gestopt telt niet", () => {
    const f: Property = { id: "afg", name: "Afgerond op", type: "completedTime" };
    const sc = { ...schema, properties: [...schema.properties, f] };
    expect(completedPatch(sc, { [status.id]: s.bezig }, { [status.id]: s.klaar }, "T1")).toEqual({ afg: "T1" });
    expect(completedPatch(sc, { [status.id]: s.klaar, afg: "T1" }, { [status.id]: s.klaar, afg: "T1" }, "T2")).toEqual({});
    expect(completedPatch(sc, { [status.id]: s.klaar, afg: "T1" }, { [status.id]: s.bezig, afg: "T1" }, "T2")).toEqual({ afg: null });
    expect(completedPatch(sc, {}, { [status.id]: s.gestopt }, "T1")).toEqual({});
    expect(completedPatch(schema, {}, { [status.id]: s.klaar }, "T1")).toEqual({});
  });

  it("nieuw veld: items die al klaar waren, krijgen het moment uit het activiteitenlog", async () => {
    const old = await createRow(ann, board, { title: "Oud", props: { [status.id]: s.bezig } });
    await updateRow(ann, old.id, { props: { [status.id]: s.klaar } });
    const at = (await listActivity(ann, { rowId: old.id })).find((e) => e.kind === "updated")!.at;
    const saved = await saveSchema(ann, board, { ...schema, properties: [...schema.properties, { id: "afgerond", name: "Afgerond op", type: "completedTime" }] });
    schema = saved;
    const row = (await getDatabase(ann, board)).rows.find((r) => r.id === old.id)!;
    expect(done(row.props, "afgerond")?.start).toBe(new Date(at).toISOString());
    const { computeRows } = await import("@/lib/db-compute");
    const shown = computeRows([row], schema, { people: {}, related: {}, timeZone: "Europe/Amsterdam" }).rows[0]!.props.afgerond as { start: string };
    expect(shown.start).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
  });

  it("op de server: bij klaar gevuld, bij terug leeg, niet zelf in te vullen", async () => {
    const row = await createRow(ann, board, { title: "Flyer", props: { [status.id]: s.bezig } });
    await updateRow(ann, row.id, { props: { [status.id]: s.klaar } });
    let r = (await getDatabase(ann, board)).rows.find((x) => x.id === row.id)!;
    expect(done(r.props, "afgerond")?.start).toMatch(/^\d{4}-\d\d-\d\dT/);
    await updateRow(ann, row.id, { props: { afgerond: "2020-01-01T00:00:00.000Z" } });
    r = (await getDatabase(ann, board)).rows.find((x) => x.id === row.id)!;
    expect(done(r.props, "afgerond")?.start.startsWith("2020")).toBe(false);
    await updateRow(ann, row.id, { props: { [status.id]: s.bezig } });
    r = (await getDatabase(ann, board)).rows.find((x) => x.id === row.id)!;
    expect(done(r.props, "afgerond")).toBeNull();
    const direct = await createRow(ann, board, { title: "Meteen klaar", props: { [status.id]: s.klaar } });
    r = (await getDatabase(ann, board)).rows.find((x) => x.id === direct.id)!;
    expect(done(r.props, "afgerond")).not.toBeNull();
    // Geen regel in het activiteitenlog voor het veld zelf.
    expect((await listActivity(ann, { rowId: row.id })).some((e) => e.field === "Afgerond op")).toBe(false);
  });
});
