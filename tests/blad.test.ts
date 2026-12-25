import { beforeAll, describe, expect, it, vi } from "vitest";
import { ensurePrivateSpace, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { bladOpties, bladPlekken, bladWaarden, plekNaam, type BladPlek } from "@/lib/blad-model";
import { getDatabase } from "@/lib/databases";
import { notesDatabaseFor } from "@/lib/notes";
import { parseLine } from "@/lib/invoer-model";
import { runTool } from "@/lib/api/tools";

/** "+" op de telefoon (Labs, mobiel-duim): wat je vastlegt, landt op de plek die open staat. */

let ik: CurrentUser;
vi.mock("@/lib/session", () => ({ requireUser: async () => ik, requireRealUser: async () => ik }));
vi.mock("@/auth", () => ({ signIn: vi.fn(), signOut: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

const soorten = (p: BladPlek[]) => p.map((x) => x.soort);
const bord = { id: "b", naam: "Campagnes", dag: "due", persoon: "wie" };
const item = { id: "i", naam: "Banner checken" };

describe("de plek van het scherm als standaard", () => {
  it("Mijn werk en elk ander scherm: een to-do", () => {
    expect(soorten(bladPlekken("/mijn-werk", {}))).toEqual(["todo", "notitie"]);
    expect(soorten(bladPlekken("/inbox", {}))).toEqual(["todo", "notitie"]);
  });
  it("een bord: een item op dat bord", () => {
    const p = bladPlekken("/p/b", { bord });
    expect(soorten(p)).toEqual(["bord", "todo", "notitie"]);
    expect(plekNaam(p[0]!)).toBe("Item op Campagnes");
  });
  it("een open item gaat voor het bord eronder", () => {
    const p = bladPlekken("/p/b", { bord, item });
    expect(soorten(p)).toEqual(["bij-item", "update", "bord", "todo", "notitie"]);
    expect(plekNaam(p[0]!)).toBe("To-do bij Banner checken");
  });
  it("Notities: de lijst die open staat; een takenlijst geeft een to-do", () => {
    expect(soorten(bladPlekken("/notities", {}))).toEqual(["notitie", "todo"]);
    expect(plekNaam(bladPlekken("/notities", { lijst: { naam: "Ideeën", lijst: "o1" } })[0]!)).toBe("Notitie in Ideeën");
    expect(bladPlekken("/notities", { lijst: { naam: "Taken", lijst: "o2", taken: true } })).toEqual([{ soort: "todo", lijst: { id: "o2", naam: "Taken" } }, { soort: "notitie" }]);
    expect(soorten(bladPlekken("/notities", { lijst: { naam: "Vandaag", taken: true } }))).toEqual(["todo", "notitie"]);
  });
});

describe("wat er uit de tekst gelezen wordt", () => {
  const lees = (p: BladPlek, tekst: string) => parseLine(tekst, { vandaag: "2026-12-23" }, bladOpties(p, [{ id: "n", name: "Nikita" }]));
  it("op een bord vullen dag en collega hun kolom", () => {
    const r = lees({ soort: "bord", bord }, "Banner checken morgen @Nikita");
    expect(r.titel).toBe("Banner checken");
    expect(bladWaarden(r, bord)).toEqual({ due: { start: "2026-12-24" }, wie: ["n"] });
  });
  it("zonder die kolommen blijft het tekst", () => {
    const kaal = { id: "b", naam: "Kaal" };
    const r = lees({ soort: "bord", bord: kaal }, "Banner checken morgen @Nikita");
    expect(r.titel).toBe("Banner checken morgen @Nikita");
    expect(bladWaarden(r, kaal)).toEqual({});
  });
  it("een notitie en een update blijven letterlijk", () => {
    expect(lees({ soort: "notitie" }, "Idee voor morgen !hoog #folder").titel).toBe("Idee voor morgen !hoog #folder");
    expect(lees({ soort: "update", item }, "Klaar, morgen meer").titel).toBe("Klaar, morgen meer");
  });
});

describe("een notitie in de lijst die open staat", () => {
  beforeAll(async () => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `blad-${Date.now()}@test.local`, name: "Blad Test" });
    ik = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    await ensurePrivateSpace(ik);
  });
  it("komt in die lijst; bestaat de lijst niet meer, dan staat hij er toch", async () => {
    const { quickAddNoteAction } = await import("@/app/actions");
    await runTool(ik, "manage_note_lists", { action: "create_list", name: "Ideeën" });
    const { schema } = await getDatabase(ik, await notesDatabaseFor(ik));
    const id = schema.properties.flatMap((p) => p.options ?? []).find((o) => o.name === "Ideeën")?.id;
    expect(id).toBeTruthy();
    expect((await quickAddNoteAction("Losse gedachte")).opPlek).toBe(true);
    const in1 = await quickAddNoteAction("Zomerse banner", { lijst: id });
    expect(in1.opPlek).toBe(true);
    const weg = await quickAddNoteAction("Toch bewaard", { lijst: "bestaat-niet" });
    expect(weg.opPlek).toBe(false);
    const { notes } = (await runTool(ik, "list_notes", { list: "Ideeën" })) as { notes: { title: string }[] };
    expect(notes.map((n) => n.title)).toEqual(["Zomerse banner"]);
    expect(JSON.stringify(await runTool(ik, "list_notes", {}))).toContain("Toch bewaard");
  });
});
