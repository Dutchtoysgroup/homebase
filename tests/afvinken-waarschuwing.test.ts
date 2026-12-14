import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, getDatabase } from "@/lib/databases";
import { completionMessage, completionWarnings } from "@/lib/completion";
import { runTool } from "@/lib/api/tools";

/** R38: afvinken in Mijn werk zegt wat het verder doet. */

const stamp = Date.now();
let ricardo: CurrentUser, sven: CurrentUser, bord: string, person: string, status: string, klaar: string;

beforeAll(async () => {
  const p = async (name: string): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `aw-${name}-${stamp}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  };
  ricardo = await p("Ricardo Test");
  sven = await p("Sven Test");
  bord = (await createDatabase(ricardo, { spaceId: (await ensurePrivateSpace(ricardo)).id }, { title: "Campagnes", template: "bord" })).id;
  await sharePage(ricardo, bord, sven.id, "edit");
  const s = (await getDatabase(ricardo, bord)).schema;
  person = s.properties.find((x) => x.type === "person")!.id;
  const st = s.properties.find((x) => x.type === "status")!;
  status = st.id;
  klaar = st.options!.find((o) => o.group === "done")!.id;
});

describe("waarschuwingen bij afvinken", () => {
  it("niets bij een item van jou alleen", async () => {
    const item = await createRow(ricardo, bord, { title: "Alleen", props: { [person]: [ricardo.id] } });
    const w = await completionWarnings(ricardo, item.id);
    expect(w).toMatchObject({ others: [], openSubitems: 0 });
    expect(completionMessage(w)).toBeNull();
  });

  it("meerdere eigenaren en open subitems", async () => {
    const item = await createRow(ricardo, bord, { title: "Samen", props: { [person]: [ricardo.id, sven.id] } });
    await addSubitem(ricardo, item.id, { title: "Een" });
    await addSubitem(ricardo, item.id, { title: "Twee" });
    const klaarSub = await addSubitem(ricardo, item.id, { title: "Drie" });
    const s = (await getDatabase(ricardo, bord)).schema;
    const subStatus = s.properties.filter((x) => x.type === "status").at(-1)!;
    const { updateRow } = await import("@/lib/databases");
    await updateRow(ricardo, klaarSub.id, { props: { [subStatus.id]: subStatus.options!.find((o) => o.group === "done")!.id } });
    const w = await completionWarnings(ricardo, item.id);
    expect(w).toMatchObject({ others: ["Sven"], openSubitems: 2 });
    expect(completionMessage(w)).toBe("Ook Sven staat op dit item; je keuze geldt voor jullie allebei. 2 subitems staan nog open; die blijven open.");
    // Vanuit Sven gezien
    expect((await completionWarnings(sven, item.id)).others).toEqual(["Ricardo"]);
  });

  it("de API zegt het erbij", async () => {
    const item = await createRow(ricardo, bord, { title: "API", props: { [person]: [ricardo.id, sven.id] } });
    const r = (await runTool(ricardo, "complete_task", { rowId: item.id })) as { ok: boolean; note?: string };
    expect(r.note).toBe("Ook Sven staat op dit item; je keuze geldt voor jullie allebei.");
    const row = (await getDatabase(ricardo, bord)).rows.find((x) => x.id === item.id)!;
    expect(row.props[status]).toBe(klaar);
  });

  it("bij twee statussen voor klaar (Live en Volledig afgerond) kies je er een", async () => {
    const st = (await getDatabase(ricardo, bord)).schema.properties.find((x) => x.type === "status")!;
    const done = st.options!.filter((o) => o.group === "done");
    expect(done.map((o) => o.name)).toEqual(["Live", "Volledig afgerond"]);
    const a = await createRow(ricardo, bord, { title: "Kiezen" });
    const w = await completionWarnings(ricardo, a.id);
    expect(w.doneOptions.map((o) => o.name)).toEqual(["Live", "Volledig afgerond"]);
    expect(completionMessage(w)).toBeNull();
    // Via de API op naam (in de app op id); zonder keuze de eerste.
    await runTool(ricardo, "complete_task", { rowId: a.id, status: "volledig afgerond" });
    const b = await createRow(ricardo, bord, { title: "Standaard" });
    await runTool(ricardo, "complete_task", { rowId: b.id });
    const rows = (await getDatabase(ricardo, bord)).rows;
    expect(rows.find((x) => x.id === a.id)!.props[st.id]).toBe(done[1]!.id);
    expect(rows.find((x) => x.id === b.id)!.props[st.id]).toBe(done[0]!.id);
    const c = await createRow(ricardo, bord, { title: "Fout" });
    await expect(runTool(ricardo, "complete_task", { rowId: c.id, status: "In de maak" })).rejects.toThrow(/geen status voor klaar of gesloten.*Kies uit: Live, Volledig afgerond, Geannuleerd/);
  });

  it("de keuzes bij afvinken: klaar, Geannuleerd en archiveren", async () => {
    const item = await createRow(ricardo, bord, { title: "Keuzes", props: { [person]: [ricardo.id] } });
    const w = await completionWarnings(ricardo, item.id);
    expect(w.choices.done.map((o) => o.name)).toEqual(["Live", "Volledig afgerond"]);
    expect(w.choices.closed.map((o) => o.name)).toEqual(["Geannuleerd"]);
    expect(w.choices.archive).toBe(true);
    // Subitems hebben geen eigen groep: niet archiveren.
    const sub = await addSubitem(ricardo, item.id, { title: "Sub" });
    expect((await completionWarnings(ricardo, sub.id)).choices.archive).toBe(false);
  });

  it("annuleren zet een gesloten status en haalt het item uit Mijn werk; ongedaan maken zet hem terug", async () => {
    const { myTasks } = await import("@/lib/databases");
    const { completeNote, undoCompleteNote } = await import("@/lib/notes");
    const st = (await getDatabase(ricardo, bord)).schema.properties.find((x) => x.type === "status")!;
    const geannuleerd = st.options!.find((o) => o.name === "Geannuleerd")!;
    const item = await createRow(ricardo, bord, { title: "Weg ermee", props: { [person]: [ricardo.id] } });
    const before = (await getDatabase(ricardo, bord)).rows.find((x) => x.id === item.id)!.props[st.id] ?? null;
    expect((await myTasks(ricardo)).some((x) => x.id === item.id)).toBe(true);
    const r = await completeNote(ricardo, item.id, { doneOption: geannuleerd.id });
    expect((await getDatabase(ricardo, bord)).rows.find((x) => x.id === item.id)!.props[st.id]).toBe(geannuleerd.id);
    expect((await myTasks(ricardo)).some((x) => x.id === item.id)).toBe(false);
    await undoCompleteNote(ricardo, item.id, r.undo);
    expect((await getDatabase(ricardo, bord)).rows.find((x) => x.id === item.id)!.props[st.id] ?? null).toBe(before);
    // Ook via de API op naam.
    await runTool(ricardo, "complete_task", { rowId: item.id, status: "geannuleerd" });
    expect((await getDatabase(ricardo, bord)).rows.find((x) => x.id === item.id)!.props[st.id]).toBe(geannuleerd.id);
  });

  it("een gearchiveerd item staat niet meer in Mijn werk, en teruggezet weer wel", async () => {
    const { myTasks } = await import("@/lib/databases");
    const { archiveRow, unarchiveRow } = await import("@/lib/archive");
    const item = await createRow(ricardo, bord, { title: "Archiveer mij", props: { [person]: [ricardo.id] } });
    const r = await archiveRow(ricardo, item.id);
    expect((await myTasks(ricardo)).some((x) => x.id === item.id)).toBe(false);
    await unarchiveRow(ricardo, item.id, r.previousGroupId);
    expect((await myTasks(ricardo)).some((x) => x.id === item.id)).toBe(true);
  });
});
