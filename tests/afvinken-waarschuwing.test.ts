import { beforeAll, describe, expect, it } from "vitest";
import { ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addSubitem, createDatabase, createRow, getDatabase } from "@/lib/databases";
import { completionMessage, completionWarnings } from "@/lib/completion";
import { runTool } from "@/lib/api/tools";

/** R38: afvinken in Mijn werk zegt wat het verder doet. */

const stamp = Date.now();
let ruben: CurrentUser, stef: CurrentUser, bord: string, person: string, status: string, klaar: string;

beforeAll(async () => {
  const p = async (name: string): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `aw-${name}-${stamp}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  };
  ruben = await p("Ruben Test");
  stef = await p("Stef Test");
  bord = (await createDatabase(ruben, { spaceId: (await ensurePrivateSpace(ruben)).id }, { title: "Campagnes", template: "bord" })).id;
  await sharePage(ruben, bord, stef.id, "edit");
  const s = (await getDatabase(ruben, bord)).schema;
  person = s.properties.find((x) => x.type === "person")!.id;
  const st = s.properties.find((x) => x.type === "status")!;
  status = st.id;
  klaar = st.options!.find((o) => o.group === "done")!.id;
});

describe("waarschuwingen bij afvinken", () => {
  it("niets bij een item van jou alleen", async () => {
    const item = await createRow(ruben, bord, { title: "Alleen", props: { [person]: [ruben.id] } });
    const w = await completionWarnings(ruben, item.id);
    expect(w).toMatchObject({ others: [], openSubitems: 0 });
    expect(completionMessage(w)).toBeNull();
  });

  it("meerdere eigenaren en open subitems", async () => {
    const item = await createRow(ruben, bord, { title: "Samen", props: { [person]: [ruben.id, stef.id] } });
    await addSubitem(ruben, item.id, { title: "Een" });
    await addSubitem(ruben, item.id, { title: "Twee" });
    const klaarSub = await addSubitem(ruben, item.id, { title: "Drie" });
    const s = (await getDatabase(ruben, bord)).schema;
    const subStatus = s.properties.filter((x) => x.type === "status").at(-1)!;
    const { updateRow } = await import("@/lib/databases");
    await updateRow(ruben, klaarSub.id, { props: { [subStatus.id]: subStatus.options!.find((o) => o.group === "done")!.id } });
    const w = await completionWarnings(ruben, item.id);
    expect(w).toMatchObject({ others: ["Stef"], openSubitems: 2 });
    expect(completionMessage(w)).toBe("Ook Stef staat op dit item; je keuze geldt voor jullie allebei. 2 subitems staan nog open; die blijven open.");
    // Vanuit Stef gezien
    expect((await completionWarnings(stef, item.id)).others).toEqual(["Ruben"]);
  });

  it("de API zegt het erbij", async () => {
    const item = await createRow(ruben, bord, { title: "API", props: { [person]: [ruben.id, stef.id] } });
    const r = (await runTool(ruben, "complete_task", { rowId: item.id })) as { ok: boolean; note?: string };
    expect(r.note).toBe("Ook Stef staat op dit item; je keuze geldt voor jullie allebei.");
    const row = (await getDatabase(ruben, bord)).rows.find((x) => x.id === item.id)!;
    expect(row.props[status]).toBe(klaar);
  });

  it("bij twee statussen voor klaar (Live en Volledig afgerond) kies je er een", async () => {
    const st = (await getDatabase(ruben, bord)).schema.properties.find((x) => x.type === "status")!;
    const done = st.options!.filter((o) => o.group === "done");
    expect(done.map((o) => o.name)).toEqual(["Live", "Volledig afgerond"]);
    const a = await createRow(ruben, bord, { title: "Kiezen" });
    const w = await completionWarnings(ruben, a.id);
    expect(w.doneOptions.map((o) => o.name)).toEqual(["Live", "Volledig afgerond"]);
    expect(completionMessage(w)).toBeNull();
    // Via de API op naam (in de app op id); zonder keuze de eerste.
    await runTool(ruben, "complete_task", { rowId: a.id, status: "volledig afgerond" });
    const b = await createRow(ruben, bord, { title: "Standaard" });
    await runTool(ruben, "complete_task", { rowId: b.id });
    const rows = (await getDatabase(ruben, bord)).rows;
    expect(rows.find((x) => x.id === a.id)!.props[st.id]).toBe(done[1]!.id);
    expect(rows.find((x) => x.id === b.id)!.props[st.id]).toBe(done[0]!.id);
    const c = await createRow(ruben, bord, { title: "Fout" });
    await expect(runTool(ruben, "complete_task", { rowId: c.id, status: "In de maak" })).rejects.toThrow(/geen status voor klaar of gesloten.*Kies uit: Live, Volledig afgerond, Geannuleerd/);
  });

  it("de keuzes bij afvinken: klaar, Geannuleerd en archiveren", async () => {
    const item = await createRow(ruben, bord, { title: "Keuzes", props: { [person]: [ruben.id] } });
    const w = await completionWarnings(ruben, item.id);
    expect(w.choices.done.map((o) => o.name)).toEqual(["Live", "Volledig afgerond"]);
    expect(w.choices.closed.map((o) => o.name)).toEqual(["Geannuleerd"]);
    expect(w.choices.archive).toBe(true);
    // Subitems hebben geen eigen groep: niet archiveren.
    const sub = await addSubitem(ruben, item.id, { title: "Sub" });
    expect((await completionWarnings(ruben, sub.id)).choices.archive).toBe(false);
  });

  it("annuleren zet een gesloten status en haalt het item uit Mijn werk; ongedaan maken zet hem terug", async () => {
    const { myTasks } = await import("@/lib/databases");
    const { completeNote, undoCompleteNote } = await import("@/lib/notes");
    const st = (await getDatabase(ruben, bord)).schema.properties.find((x) => x.type === "status")!;
    const geannuleerd = st.options!.find((o) => o.name === "Geannuleerd")!;
    const item = await createRow(ruben, bord, { title: "Weg ermee", props: { [person]: [ruben.id] } });
    const before = (await getDatabase(ruben, bord)).rows.find((x) => x.id === item.id)!.props[st.id] ?? null;
    expect((await myTasks(ruben)).some((x) => x.id === item.id)).toBe(true);
    const r = await completeNote(ruben, item.id, { doneOption: geannuleerd.id });
    expect((await getDatabase(ruben, bord)).rows.find((x) => x.id === item.id)!.props[st.id]).toBe(geannuleerd.id);
    expect((await myTasks(ruben)).some((x) => x.id === item.id)).toBe(false);
    await undoCompleteNote(ruben, item.id, r.undo);
    expect((await getDatabase(ruben, bord)).rows.find((x) => x.id === item.id)!.props[st.id] ?? null).toBe(before);
    // Ook via de API op naam.
    await runTool(ruben, "complete_task", { rowId: item.id, status: "geannuleerd" });
    expect((await getDatabase(ruben, bord)).rows.find((x) => x.id === item.id)!.props[st.id]).toBe(geannuleerd.id);
  });

  it("een gearchiveerd item staat niet meer in Mijn werk, en teruggezet weer wel", async () => {
    const { myTasks } = await import("@/lib/databases");
    const { archiveRow, unarchiveRow } = await import("@/lib/archive");
    const item = await createRow(ruben, bord, { title: "Archiveer mij", props: { [person]: [ruben.id] } });
    const r = await archiveRow(ruben, item.id);
    expect((await myTasks(ruben)).some((x) => x.id === item.id)).toBe(false);
    await unarchiveRow(ruben, item.id, r.previousGroupId);
    expect((await myTasks(ruben)).some((x) => x.id === item.id)).toBe(true);
  });
});
