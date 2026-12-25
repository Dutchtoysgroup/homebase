import { beforeAll, describe, expect, it } from "vitest";
import { sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { runTool } from "@/lib/api/tools";
import { COMMANDOS, metLabs } from "@/lib/commandos";
import type { Option } from "@/lib/db-model";
import { addNote, listNotes, manageNoteLists, noteFromTemplate, notesDatabaseFor, searchNotes } from "@/lib/notes";
import type { NoteItem } from "@/lib/notes-model";
import {
  gevondenZin, komtVoor, markeer, notitieKolommen, notitieLijst, notitieLijsten, notitieTellers, notitieUitSjabloon, notitiesIn,
  oudeLijstIngang, perCollega, recentSamen, staatInNotities, zoekResultaten,
} from "@/lib/notities-model";

// Labs-flag alleen-notities: het scherm Notities zonder to-do's (docs/ux-visie.md 2.5, NT-1 t/m NT-16).
const n = (id: string, over: Partial<NoteItem> = {}): NoteItem => ({
  id, title: id, source: "notes", listId: null, kind: "note", due: null, done: false, preview: "", updatedAt: "2026-12-01", createdAt: "2026-12-01", ...over,
} as NoteItem);
const nikita = { id: "u-nikita", name: "Nikita" };
const stef = { id: "u-stef", name: "Stef" };
const opties = [
  { id: "idee", name: "Ideeën", color: "gray", kind: "note" },
  { id: "werk", name: "Werk", color: "blue", kind: "task", folder: "m1" },
  { id: "school", name: "School", color: "blue", kind: "note", folder: "m2" },
] as Option[];

describe("de indeling", () => {
  const items = [
    n("los"), n("vast", { pinned: true, listId: "idee", labels: ["l1"] }), n("map", { listId: "school" }),
    n("van-nikita", { source: "shared", owner: nikita, updatedAt: "2026-12-05" }),
    n("van-stef", { source: "shared", owner: stef, updatedAt: "2026-12-06" }),
    n("todo-van-stef", { source: "shared", owner: stef, kind: "task", updatedAt: "2026-12-02" }),
    n("klaar-van-stef", { source: "shared", owner: stef, kind: "task", done: true }),
  ];
  const ids = (key: string) => notitiesIn(items, key, (f) => (f === "m2" ? ["school"] : [])).map((i) => i.id);

  it("eigen to-do's horen er niet bij, een gedeelde to-do wel", () => {
    expect(staatInNotities(n("a"))).toBe(true);
    expect(staatInNotities(n("a", { kind: "task" }))).toBe(false);
    expect(staatInNotities(n("a", { kind: "task", source: "shared" }))).toBe(true);
    expect(staatInNotities(n("a", { kind: "task", source: "assigned" }))).toBe(false);
  });

  it("per lijst, map, label en collega", () => {
    expect(ids("recent")).toEqual(["los", "vast", "map", "van-nikita", "van-stef"]);
    expect(ids("inbox")).toEqual(["los"]);
    expect(ids("pinned")).toEqual(["vast"]);
    expect(ids("list:idee")).toEqual(["vast"]);
    expect(ids("folder:m2")).toEqual(["map"]);
    expect(ids("label:l1")).toEqual(["vast"]);
    expect(ids("person:u-stef")).toEqual(["van-stef", "todo-van-stef", "klaar-van-stef"]);
    expect(ids("shared-with-me")).toHaveLength(4);
  });

  it("collega's: wie het laatst iets deelde bovenaan, afgevinkt telt niet mee", () => {
    expect(perCollega(items).map((c) => [c.name, c.aantal])).toEqual([["Stef", 2], ["Nikita", 1]]);
    expect(notitieTellers(items, opties)).toEqual({ "shared-with-me": 3, pinned: 1, "label:l1": 1, inbox: 1, "list:idee": 1, "list:school": 1, "folder:m2": 1 });
  });

  it("alleen notitielijsten en mappen met notitielijsten; een lege map blijft zichtbaar", () => {
    const r = notitieLijsten(opties, [{ id: "m1" }, { id: "m2" }, { id: "leeg" }]);
    expect(r.los.map((o) => o.id)).toEqual(["idee"]);
    expect(r.mappen.map((m) => m.map.id)).toEqual(["m2", "leeg"]);
  });

  it("het bord: in één lijst per label, anders per lijst", () => {
    const labels = [{ id: "l1", name: "social", color: "blue" }] as Option[];
    expect(notitieKolommen([items[1]!], "list:idee", opties, labels).map((k) => [k.key, k.items.length])).toEqual([["label:l1", 1], ["geen-label", 0]]);
    expect(notitieKolommen(items.slice(0, 4), "recent", opties, labels).map((k) => [k.key, k.items.length]))
      .toEqual([["list:idee", 1], ["list:school", 1], ["inbox", 1], ["shared-with-me", 1]]);
  });
});

describe("Recent, kort", () => {
  const rijen = (items: NoteItem[], max?: number) => recentSamen(items, max).map((r) => (r.soort === "lijst" ? r.key : r.item.id));
  it("notities en lijsten samen, vijf in totaal, elke lijst één keer", () => {
    const items = [n("a", { listId: "idee" }), n("b", { listId: "idee" }), n("c"), n("d", { source: "shared", viaLijst: "gedeeld:db:x" }), n("e"), n("f")];
    expect(rijen(items)).toEqual(["a", "list:idee", "b", "c", "d"]);
    expect(rijen(items, 6)).toEqual(["a", "list:idee", "b", "c", "d", "gedeeld:db:x"]);
  });
  it("weinig notities: alles, met hun lijsten; een losse gedeelde notitie geeft geen lijst", () => {
    expect(rijen([n("a", { listId: "school" }), n("b", { source: "shared", listId: "shared" })])).toEqual(["a", "list:school", "b"]);
    expect(rijen([])).toEqual([]);
  });
  it("wie alleen een pagina deelt, staat ook bij Gedeeld met mij", () => {
    expect(perCollega([n("a", { source: "shared", owner: nikita, updatedAt: "2026-12-01" })], [], [{ owner: stef, updatedAt: "2026-12-05" }, { owner: nikita, updatedAt: "2026-12-02" }]).map((c) => [c.name, c.aantal]))
      .toEqual([["Stef", 1], ["Nikita", 2]]);
  });
});

describe("oude ingangen blijven werken", () => {
  it("lijsten van to-do's gaan naar Mijn werk, notitielijsten blijven", () => {
    for (const l of ["today", "week", "assigned", "done", "todo", "calendar"]) expect(oudeLijstIngang(l, opties)).toBe("/mijn-werk");
    expect(oudeLijstIngang("list:werk", opties)).toBe("/mijn-werk?lijst=werk");
    for (const l of ["list:idee", "list:weg", "pinned", "all", undefined]) expect(oudeLijstIngang(l, opties)).toBeNull();
  });
  it("onbekende lijsten vallen terug op Recent", () => {
    expect([notitieLijst("shared"), notitieLijst("none"), notitieLijst("all"), notitieLijst(null)]).toEqual(["shared-with-me", "inbox", "recent", "recent"]);
  });
  it("Vandaag heet met de flag Mijn werk, zonder flag blijft alles gelijk", () => {
    const naam = (labs: string[], id: string) => metLabs(COMMANDOS, new Set(labs) as never).find((c) => c.id === id)!.label;
    const oud = COMMANDOS.find((c) => c.id === "ga.notities")!.label;
    expect(naam([], "ga.notities")).toBe(oud);
    expect(naam(["alleen-notities"], "ga.notities")).not.toBe(oud);
    expect(naam(["alleen-notities"], "ga.vandaag")).not.toBe(naam([], "ga.vandaag"));
  });
});

describe("terugvinden", () => {
  it("markeert de woorden, los van hoofdletters en met dezelfde stam", () => {
    expect(markeer("De Offerte voor mei", "offertes")).toEqual([{ t: "De ", raak: false }, { t: "Offerte", raak: true }, { t: " voor mei", raak: false }]);
    expect(markeer("niets", "xyz")).toEqual([{ t: "niets", raak: false }]);
    expect(komtVoor("Notulen van mei", "mei NOTULEN")).toBe(true);
    expect(komtVoor("Notulen van mei", "")).toBe(false);
  });
  it("de gevonden zin begint bij de zin waar het in staat", () => {
    const tekst = `${"Iets anders over de webshop. ".repeat(8)}We bellen de drukker op maandag. Daarna verder.`;
    expect(gevondenZin(tekst, "drukker")).toMatch(/^We bellen de drukker/);
    expect(gevondenZin(tekst, "zebra")).toBe("");
  });
  it("titels eerst, dan wat de server vond; filteren op label en collega", () => {
    const items = [n("a", { title: "Tekst", updatedAt: "2026-12-09" }), n("b", { title: "Drukker bellen", labels: ["l1"] }), n("c", { title: "Van Nikita", source: "shared", owner: nikita }), n("d")];
    const zoek = (label: string | null, collega: string | null) => zoekResultaten(items, "drukker", () => "", { a: "…drukker…", c: "…drukker…" }, { label, collega }).map((i) => i.id);
    expect(zoek(null, null)).toEqual(["b", "a", "c"]);
    expect(zoek("l1", null)).toEqual(["b"]);
    expect(zoek(null, "u-nikita")).toEqual(["c"]);
  });
});

describe("server en API", () => {
  let mia: CurrentUser, tim: CurrentUser;
  beforeAll(async () => {
    [mia, tim] = (await Promise.all(["mia", "tim"].map((x) => upsertUserFromLogin({ email: `${x}@notities.test`, name: `${x === "mia" ? "Mia" : "Tim"} Test`, entraOid: null })))) as unknown as [CurrentUser, CurrentUser];
  });

  it("zoekt in de hele tekst van eigen en gedeelde notities, en nooit in die van een ander", async () => {
    const lang = "Een lange aanloop zonder iets bijzonders. ".repeat(12);
    const eigen = await addNote(tim, { title: "Overleg", markdown: `${lang}De ooievaar staat op het dak.` });
    const gedeeld = await addNote(mia, { title: "Van Mia", markdown: `${lang}Ook hier een ooievaar.` });
    const prive = await addNote(mia, { title: "Privé", markdown: "Een geheime ooievaar." });
    await sharePage(mia, gedeeld.id, tim.id, "read");
    const hits = await searchNotes(tim, "ooievaar");
    expect(Object.keys(hits).sort()).toEqual([eigen.id, gedeeld.id].sort());
    expect(hits[eigen.id]).toContain("ooievaar");
    expect(hits[prive.id]).toBeUndefined();
    const lijst = await listNotes(tim, { query: "ooievaar" });
    expect(lijst.notes.map((x) => x.id).sort()).toEqual([eigen.id, gedeeld.id].sort());
    expect(lijst.notes.every((x) => x.fragment?.includes("ooievaar"))).toBe(true);
  });

  it("list_notes: recent, per collega gedeeld, door mij gedeeld en kind", async () => {
    const r = (await runTool(tim, "list_notes", {})) as Awaited<ReturnType<typeof listNotes>>;
    expect(r.recent!.length).toBeGreaterThan(0);
    expect(r.sharedWithMe).toEqual([expect.objectContaining({ sharedBy: expect.stringContaining("Mia"), count: 1 })]);
    const mijn = await listNotes(mia, {});
    expect(mijn.sharedByMe!.map((x) => x.title)).toEqual(["Van Mia"]);
    await runTool(tim, "add_note", { title: "Bellen", type: "task" }).catch(() => undefined);
    const alleen = await listNotes(tim, { kind: "note" });
    expect(alleen.notes.every((x) => x.type === "note")).toBe(true);
    expect((await listNotes(tim, { kind: "task" })).notes.every((x) => x.type === "task")).toBe(true);
  });

  it("een nieuwe notitie uit een sjabloon: koppen in de tekst, notulen met de datum", async () => {
    expect(notitieUitSjabloon("notulen", "22 dec").title).toContain("22 dec");
    const made = (await runTool(tim, "add_note", { template: "briefing" })) as { id: string };
    expect(JSON.stringify(await runTool(tim, "get_page", { pageId: made.id }))).toContain("Voor wie is het");
    const db = await notesDatabaseFor(tim);
    const id = await noteFromTemplate(tim, db!, "notulen", {});
    expect(id).toBeTruthy();
    await expect(noteFromTemplate(mia, db!, "notulen", {})).rejects.toThrow();
  });

  it("een actiepunt zonder takenlijst wordt toch een to-do in Mijn werk, met een verwijzing naar de notitie", async () => {
    const nieuw = (await upsertUserFromLogin({ email: "pam@notities.test", name: "Pam Test", entraOid: null })) as unknown as CurrentUser;
    const notitie = await addNote(nieuw, { title: "Overleg", markdown: "- [ ] Banner maken" });
    const r = (await runTool(nieuw, "convert_action_items", { pageId: notitie.id })) as { created: { id: string; kind: string }[] };
    expect(r.created).toHaveLength(1);
    expect((await listNotes(nieuw, { kind: "task" })).notes.map((x) => x.id)).toEqual([r.created[0]!.id]);
    expect(JSON.stringify(await runTool(nieuw, "my_tasks", {}))).toContain(r.created[0]!.id);
    expect(JSON.stringify(await runTool(nieuw, "get_backlinks", { pageId: r.created[0]!.id }))).toContain(notitie.id);
  });

  it("manage_note_lists kent beide soorten nog", async () => {
    await manageNoteLists(tim, { action: "create_list", name: "Boodschappen", type: "task" });
    await manageNoteLists(tim, { action: "create_list", name: "Ideeën", type: "note" });
    expect((await listNotes(tim, {})).lists.map((l) => l.type)).toEqual(expect.arrayContaining(["task", "note"]));
  });
});
