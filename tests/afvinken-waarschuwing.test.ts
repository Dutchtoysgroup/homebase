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
    expect(w).toEqual({ others: [], openSubitems: 0 });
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
    expect(w).toEqual({ others: ["Sven"], openSubitems: 2 });
    expect(completionMessage(w)).toBe("Dit zet het item op Klaar voor jou en Sven. 2 subitems staan nog open; die blijven open.");
    // Vanuit Sven gezien
    expect((await completionWarnings(sven, item.id)).others).toEqual(["Ricardo"]);
  });

  it("de API zegt het erbij", async () => {
    const item = await createRow(ricardo, bord, { title: "API", props: { [person]: [ricardo.id, sven.id] } });
    const r = (await runTool(ricardo, "complete_task", { rowId: item.id })) as { ok: boolean; note?: string };
    expect(r.note).toBe("Dit zet het item op Klaar voor jou en Sven.");
    const row = (await getDatabase(ricardo, bord)).rows.find((x) => x.id === item.id)!;
    expect(row.props[status]).toBe(klaar);
  });
});
