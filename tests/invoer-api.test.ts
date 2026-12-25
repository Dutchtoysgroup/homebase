import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pages } from "@/db/schema";
import { boardPeople, ensurePrivateSpace, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { localParts } from "@/lib/automation-model";
import { runTool } from "@/lib/api/tools";
import { bordOpties, invoerKolommen, standaardUitFilter, waardenUit } from "@/lib/bord-invoer";
import { createActionItem } from "@/lib/action-items";
import { createDatabase, getDatabase, myTasks } from "@/lib/databases";
import { addDays, type DbSchema, type View } from "@/lib/db-model";
import { parseLine } from "@/lib/invoer-model";
import { opdrachtVan, waarTekst, wordtTekst } from "@/lib/invoer-tekst";
import { sectionPlace } from "@/lib/my-work-model";
import { subtasksOf } from "@/lib/notes";

/** Bouwsteen F5: dezelfde ontleding in de API en de MCP, en wat een nieuw item uit de plek meekrijgt. */
const stamp = Date.now();
const today = () => localParts(new Date()).day;
const morgen = () => addDays(today(), 1);
const rij = async (id: string) => (await db.select({ title: pages.title, props: pages.props }).from(pages).where(eq(pages.id, id)))[0]!;

describe("API en MCP lezen dezelfde gewone taal", () => {
  let ann: CurrentUser, nikita: CurrentUser, bob: CurrentUser;
  let bord: string;
  const gebruiker = async (naam: string): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `chips-${naam.split(" ")[0]!.toLowerCase()}-${stamp}@test.local`, name: naam });
    const user = { id: u.id, isAdmin: false, active: u.active, name: u.name, email: u.email };
    await ensurePrivateSpace(user);
    return user;
  };
  const taak = async (id: string) => (await myTasks(ann)).find((t) => t.id === id)!;

  beforeAll(async () => {
    ann = await gebruiker("Anneke Test");
    nikita = await gebruiker("Nikita Test");
    bob = await gebruiker("Bobbie Test");
    const space = await ensurePrivateSpace(ann);
    bord = (await createDatabase(ann, { spaceId: space.id }, { title: "Chips", template: "bord" })).id;
    await sharePage(ann, bord, nikita.id, "edit");
  });

  it("quick_capture leest ook een tijd en een herhaling; de tijd en repeat staan er alleen bij als ze er zijn", async () => {
    const r = (await runTool(ann, "quick_capture", { target: "todo", text: "Banner checken morgen 14:00 !hoog" })) as { id: string; recognized: unknown };
    expect(r.recognized).toEqual({ day: morgen(), priority: "hoog", time: "14:00" });
    expect(await taak(r.id)).toMatchObject({ title: "Banner checken", day: morgen(), time: "14:00" });
    const h = (await runTool(ann, "quick_capture", { target: "todo", text: "Standup elke dag" })) as { recognized: unknown };
    expect(h.recognized).toEqual({ day: today(), priority: null, repeat: "FREQ=DAILY;INTERVAL=1" });
  });

  it("quick_capture: een notitie met een losse tijd blijft een notitie; literal laat stukken tekst", async () => {
    const n = (await runTool(ann, "quick_capture", { target: "note", text: "Idee van 14:00" })) as { id: string; kind: string };
    expect(n.kind).toBe("note");
    const l = (await runTool(ann, "quick_capture", { target: "note", text: "Nummer Morgen draaien vrijdag", literal: ["Morgen"] })) as { id: string; kind: string };
    expect(l.kind).toBe("todo");
    expect((await rij(l.id)).title).toBe("Nummer Morgen draaien");
  });

  it("add_task: zonder parse precies de titel, met parse gelezen; day gaat voor", async () => {
    const uit = (await runTool(ann, "add_task", { title: "Bellen morgen" })) as { id: string; recognized?: unknown };
    expect(uit).not.toHaveProperty("recognized");
    expect((await rij(uit.id)).title).toBe("Bellen morgen");
    const aan = (await runTool(ann, "add_task", { title: "Bellen morgen 9:30 !!", parse: true })) as { id: string; recognized: unknown };
    expect(aan.recognized).toEqual({ day: morgen(), priority: "hoog", time: "09:30" });
    expect(await taak(aan.id)).toMatchObject({ title: "Bellen", day: morgen(), time: "09:30" });
    const dag = (await runTool(ann, "add_task", { title: "Bellen morgen", parse: true, day: addDays(today(), 5) })) as { id: string };
    expect((await taak(dag.id)).day).toBe(addDays(today(), 5));
  });

  it("add_note: met parse ook #labels", async () => {
    const r = (await runTool(ann, "add_note", { title: "Offerte over 3 dagen #klant", parse: true })) as { id: string; recognized: unknown };
    expect(r.recognized).toEqual({ day: addDays(today(), 3), priority: null, labels: ["klant"] });
    expect((await rij(r.id)).title).toBe("Offerte");
    const kaal = (await runTool(ann, "add_note", { title: "Offerte morgen #klant" })) as { id: string };
    expect((await rij(kaal.id)).title).toBe("Offerte morgen #klant");
  });

  it("add_row: met parse een dag en @naam van wie bij het bord kan; values gaan voor", async () => {
    const { schema } = await getDatabase(ann, bord);
    const k = invoerKolommen(schema);
    const r = (await runTool(ann, "add_row", { databaseId: bord, title: "Banner checken morgen 14:00 @Nikita", parse: true })) as { id: string; recognized: unknown };
    expect(r.recognized).toEqual({ day: morgen(), time: "14:00", people: [{ id: nikita.id, name: "Nikita Test" }] });
    expect(await rij(r.id)).toMatchObject({ title: "Banner checken", props: { [k.dag!.id]: { start: `${morgen()}T14:00` }, [k.persoon!.id]: [nikita.id] } });
    // Bobbie kan niet bij het bord: dan blijft het tekst.
    const b = (await runTool(ann, "add_row", { databaseId: bord, title: "Banner @Bobbie", parse: true })) as { id: string };
    expect((await rij(b.id)).title).toBe("Banner @Bobbie");
    const zonder = (await runTool(ann, "add_row", { databaseId: bord, title: "Banner morgen" })) as { id: string };
    expect((await rij(zonder.id)).title).toBe("Banner morgen");
    const waarde = (await runTool(ann, "add_row", { databaseId: bord, title: "Banner morgen", parse: true, values: { [k.dag!.name]: "2027-05-05" } })) as { id: string };
    expect((await rij(waarde.id)).props).toMatchObject({ [k.dag!.id]: { start: "2027-05-05" } });
  });

  it("wie niet bij het bord kan, krijgt ook de namen niet", async () => {
    expect((await boardPeople(ann, bord)).map((p) => p.name)).toEqual(["Anneke Test", "Nikita Test"]);
    await expect(boardPeople(bob, bord)).rejects.toThrow();
  });

  it("een actiepunt uit notulen leest een tijd alleen naast een dag", async () => {
    const a = await createActionItem(ann, null, { text: "Box bellen morgen 14:00" });
    expect(await taak(a.id)).toMatchObject({ title: "Box bellen", time: "14:00" });
    expect((await createActionItem(ann, null, { text: "14:00 pauze" })).title).toBe("14:00 pauze");
  });

  it("subtaken bewaren de tijd en de prioriteit", async () => {
    const hoofd = (await runTool(ann, "add_note", { title: "Hoofd", deadline: today() })) as { id: string };
    const sub = (await runTool(ann, "add_note", { title: "Sub morgen 10:00 !laag", parentId: hoofd.id, parse: true })) as { id: string };
    expect((await subtasksOf(ann, hoofd.id))?.items).toMatchObject([{ id: sub.id, title: "Sub", due: `${morgen()}T10:00`, priority: 1 }]);
  });
});

describe("een nieuw item op een bord krijgt mee wat je ziet (besluit 29, 30)", () => {
  const schema = {
    properties: [
      { id: "groep", name: "Groep", type: "select", options: [{ id: "g1", name: "Deze week", color: "blue" }] },
      { id: "wie", name: "Eigenaar", type: "person" },
      { id: "sub", name: "Maker", type: "person", level: "subitem" },
      { id: "wanneer", name: "Deadline", type: "date" },
      { id: "status", name: "Status", type: "status", options: [{ id: "s1", name: "Mee bezig", color: "yellow", group: "doing" }] },
    ],
    views: [],
    board: { groupProperty: "groep" },
  } as unknown as DbSchema;
  const view = (v: Partial<View>) => ({ id: "v", name: "", type: "table", filters: [], sorts: [], ...v }) as View;
  const ctx = { today: "2026-12-22", me: "ik", people: {} };

  it("Mijn items en het Persoon-filter vullen de eigenaar; een filter op status de status", () => {
    expect(standaardUitFilter(view({}), schema, ctx)).toEqual({});
    expect(standaardUitFilter(view({ mine: true }), schema, ctx)).toEqual({ wie: ["ik"] });
    // Staan ze allebei aan, dan past het item alleen met allebei in wat je ziet.
    expect(standaardUitFilter(view({ mine: true }), schema, ctx, { persoon: "nikita" })).toEqual({ wie: ["ik", "nikita"] });
    expect(standaardUitFilter(view({ filters: [{ property: "status", op: "is", value: "s1" }] }), schema, ctx, { persoon: "nikita" })).toEqual({ status: "s1", wie: ["nikita"] });
  });
  it("een kolom op slot blijft leeg", () => {
    expect(standaardUitFilter(view({ mine: true }), schema, ctx, { alleenLezen: new Set(["wie"]) })).toEqual({});
    expect(invoerKolommen(schema, new Set(["wanneer"]))).toMatchObject({ dag: undefined, persoon: { id: "wie" } });
  });
  it("alleen dag en persoon worden gelezen; !hoog en een losse tijd blijven tekst", () => {
    const k = invoerKolommen(schema);
    const lees = (s: string) => parseLine(s, { vandaag: ctx.today }, bordOpties(k, [{ id: "n", name: "Nikita Jansen" }]));
    const r = lees("Banner checken morgen 14:00 @Nikita");
    expect([r.titel, waardenUit(r, k)]).toEqual(["Banner checken", { wanneer: { start: "2026-12-23T14:00" }, wie: ["n"] }]);
    const kaal = lees("Banner !hoog 14:00 elke dag");
    expect([kaal.titel, kaal.stukken]).toEqual(["Banner !hoog 14:00 elke dag", []]);
    // Zonder kolom om te vullen verdwijnt het woord niet.
    expect(parseLine("Banner morgen", { vandaag: ctx.today }, bordOpties({}, [])).titel).toBe("Banner morgen");
  });
});

describe("wat het scherm zegt", () => {
  const lees = (s: string, plek = {}) => parseLine(s, { vandaag: "2026-12-22", ...plek });
  it("Wordt: één zin", () => {
    expect(wordtTekst(lees("Banner checken morgen 14:00 !hoog"), "2026-12-22")).toBe("Wordt: Banner checken, morgen 14:00, prioriteit hoog");
    expect(wordtTekst(lees("Banner checken"), "2026-12-22")).toBe("");
  });
  it("waar hij staat", () => {
    expect(waarTekst(lees("X", { mijnDag: true }), "2026-12-22")).toBe("Op Mijn dag");
    expect(waarTekst(lees("X morgen"), "2026-12-22")).toBe("Op morgen");
    expect(waarTekst(lees("X"), "2026-12-22")).toBe("Bij Zonder datum");
  });
  it("wat naar de server gaat", () => {
    expect(opdrachtVan(lees("X elke maandag 9:30 !!"))).toEqual({ titel: "X", deadline: "2026-12-28T09:30", prioriteit: "hoog", herhaling: "FREQ=WEEKLY;INTERVAL=1;BYDAY=MO" });
  });
  it("een vak van Mijn werk geeft zijn dag mee (MW-12)", () => {
    const d = "2026-12-22";
    expect(sectionPlace({ key: "plan" }, d)).toEqual({ vandaag: d, mijnDag: true });
    expect(sectionPlace({ key: "tomorrow" }, d)?.dag).toBe("2026-12-23");
    expect(sectionPlace({ key: "week", range: { start: "2026-12-24", end: "2026-12-29" } }, d)?.dag).toBe("2026-12-25");
    expect(sectionPlace({ key: "none" }, d)).toEqual({ vandaag: d });
    expect(sectionPlace({ key: "overdue" }, d)).toBeNull();
    expect(sectionPlace({ key: "later" }, d)).toBeNull();
  });
});
