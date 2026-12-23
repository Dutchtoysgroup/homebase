import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, listShares, notifications, pages, users } from "@/db/schema";
import { AccessError, ensurePrivateSpace, getPageAccess, getSidebar, pageAudience, sharePage, trashPage, unsharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { runTool } from "@/lib/api/tools";
import { runViaApi } from "@/lib/api-scope";
import { createRow, deleteRow, getDatabase, getRowContext, itemPanel, restoreRow, saveSchema, updateRow } from "@/lib/databases";
import { noteListProperty, notesViewOf } from "@/lib/db-model";
import { applyDocUpdate, openNote } from "@/lib/docs";
import { duplicatePage } from "@/lib/duplicate";
import { deelLijst, eigenLijstOpNaam, lijstDeling, lijstenMetMij, stopLijstDelen, voegToeAanLijst } from "@/lib/lijst-delen";
import { filterItems, type NoteItem } from "@/lib/notes-model";
import { notitieLijst, notitiesIn, notitieTellers, perCollega } from "@/lib/notities-model";
import { parseNotesPrefs, serializeNotesPrefs } from "@/lib/ui-prefs";
import { gedeeldeLijstKey, metLijst, verschilInLezers } from "@/lib/lijst-delen-model";
import { addNote, listNotes, manageNoteLists, notesDatabaseFor, searchNotes, sharedNotes, updateNote } from "@/lib/notes";
import { notificationHref, notificationLine, notificationText } from "@/lib/notification-text";
import { listNotifications } from "@/lib/notifications";
import { searchPages } from "@/lib/search";
import { setSharedSpaceMember, trashSharedSpace } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";

/**
 * Een hele notitielijst delen (docs/ux-voorstel-lijsten-delen.md). De meeste tests gaan over wat je NIET mag zien of
 * doen: bij rechten is een lek dat niemand opmerkt het ergste wat er kan gebeuren.
 */
const stamp = Date.now();
const mk = async (tag: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: `lijst-${tag}-${stamp}`, email: `lijst-${tag}-${stamp}@test.local`, name: `${tag[0]!.toUpperCase()}${tag.slice(1)} Lijst` });
  return { id: u.id, isAdmin: false, active: true, name: u.name, email: u.email };
};
const niveau = (u: CurrentUser, id: string) => getPageAccess(u, id).then((a) => a.level, () => null);
const inApi = <T>(fn: () => Promise<T>) => runViaApi(fn);

let ann: CurrentUser, liv: CurrentUser, noa: CurrentUser, buiten: CurrentUser;
let notities: string;
let marketing: string, prive: string;
let notitie: string, geheim: string;

const lijstId = async (naam: string) => (await eigenLijstOpNaam(ann, naam)).id;
const schemaVan = async (u: CurrentUser) => (await getDatabase(u, notities)).schema;

// Andere tests gaan uit van een Homebase zonder Labs.
afterAll(async () => void (await db.delete(appSettings).where(eq(appSettings.key, "labs"))));

beforeAll(async () => {
  [ann, liv, noa, buiten] = await Promise.all([mk("ann"), mk("liv"), mk("noa"), mk("buiten")]);
  await db.insert(appSettings).values({ key: "labs", value: { "lijsten-delen": { fase: "iedereen", testers: [], uit: [buiten.id] } } })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: { "lijsten-delen": { fase: "iedereen", testers: [], uit: [buiten.id] } } } });
  notities = await notesDatabaseFor(ann);
  await manageNoteLists(ann, { action: "create_folder", name: "Geheime map" });
  await manageNoteLists(ann, { action: "create_list", name: "Overleg marketing", type: "note", folder: "Geheime map" });
  await manageNoteLists(ann, { action: "create_list", name: "Dagboek", type: "note" });
  await manageNoteLists(ann, { action: "create_list", name: "Klussen", type: "task" });
  marketing = await lijstId("Overleg marketing");
  prive = await lijstId("Dagboek");
  notitie = (await addNote(ann, { title: "Voorjaarsactie", list: "Overleg marketing", markdown: "Trampolines in de etalage", labels: ["campagne"] })).id;
  geheim = (await addNote(ann, { title: "Salarisgesprek", list: "Dagboek", markdown: "Trampolines zijn duur", labels: ["ruzie met baas"] })).id;
});

describe("wat je ziet als een lijst met je gedeeld is", () => {
  it("vóór het delen ziet niemand iets", async () => {
    expect(await niveau(liv, notitie)).toBeNull();
    expect(await lijstenMetMij(liv)).toEqual([]);
  });

  it("alles in de lijst is meteen gedeeld, en wat er later bij komt ook", async () => {
    expect(await deelLijst(ann, marketing, { userId: liv.id }, "read")).toEqual({ nieuw: true });
    expect(await niveau(liv, notitie)).toBe("read");
    const later = (await addNote(ann, { title: "Najaarsactie", list: "Overleg marketing" })).id;
    expect(await niveau(liv, later)).toBe("read");
    expect(await lijstenMetMij(liv)).toMatchObject([{ key: gedeeldeLijstKey(notities, marketing), name: "Overleg marketing", owner: { id: ann.id }, level: "read", aantal: 2 }]);
    await trashPage(ann, later);
    expect((await lijstenMetMij(liv))[0]!.aantal).toBe(1);
  });

  it("één melding over de lijst, die hem ook opent", async () => {
    const n = (await listNotifications(liv, 20)).filter((x) => x.kind === "share");
    expect(n).toHaveLength(1);
    expect(notificationHref(n[0]!)).toBe(`/notities?lijst=${encodeURIComponent(gedeeldeLijstKey(notities, marketing))}`);
    expect(notificationLine(n[0]!)).toBe("Ann Lijst deelde de lijst Overleg marketing met je");
    expect(notificationText(n[0]!).body).toBe("Overleg marketing (lezen)");
    await deelLijst(ann, marketing, { userId: liv.id }, "comment");
    await deelLijst(ann, marketing, { userId: liv.id }, "read");
    expect((await listNotifications(liv, 20)).filter((x) => x.kind === "share")).toHaveLength(1);
  });

  it("Notities en zoeken vinden hem, met de lijst erbij; de zijbalk telt hem niet per notitie", async () => {
    const s = await sharedNotes(liv);
    expect(s.items).toMatchObject([{ id: notitie, viaLijst: gedeeldeLijstKey(notities, marketing), editable: false, owner: { id: ann.id } }]);
    expect((await getSidebar(liv)).sharedWithMe).toEqual([]);
    expect(Object.keys(await searchNotes(liv, "etalage"))).toEqual([notitie]);
    expect((await searchPages(liv, "Trampolines")).map((h) => h.id)).toEqual([notitie]);
    const lijst = await listNotes(liv, { list: gedeeldeLijstKey(notities, marketing) });
    expect(lijst.notes).toMatchObject([{ id: notitie, sharedBy: "Ann", viaList: "Overleg marketing" }]);
    expect(lijst.sharedLists).toMatchObject([{ name: "Overleg marketing", owner: "Ann Lijst", level: "read", canAdd: false }]);
  });

  it("de eigenaar ziet bij de lijst en bij de notitie wie meeleest", async () => {
    const n = await listNotes(ann);
    expect(n.lists.find((l) => l.name === "Overleg marketing")).toMatchObject({ sharedWith: [{ name: "Liv Lijst", level: "read" }] });
    expect(n.lists.find((l) => l.name === "Dagboek")).not.toHaveProperty("sharedWith");
    expect(n.notes.find((x) => x.id === notitie)!.sharedWith).toEqual(["Liv Lijst"]);
    expect(n.notes.find((x) => x.id === geheim)!.sharedWith).toBeUndefined();
    const los = (await runTool(ann, "get_page_sharing", { pageId: notitie })) as { grants: unknown[]; viaLijst?: { name: string } };
    expect(los.grants).toEqual([]);
    expect(los.viaLijst).toMatchObject({ name: "Overleg marketing", people: [{ name: "Liv Lijst" }] });
  });
});

describe("wat je niet ziet", () => {
  it("andere lijsten, de lijst van notities zelf, en anderen", async () => {
    expect(await niveau(liv, geheim)).toBeNull();
    expect(await niveau(liv, notities)).toBeNull();
    expect(await niveau(noa, notitie)).toBeNull();
    await expect(getDatabase(liv, notities)).rejects.toThrow(AccessError);
    expect((await searchPages(liv, "Salarisgesprek")).length).toBe(0);
    expect([...(await pageAudience(notitie))].sort()).toEqual([ann.id, liv.id].sort());
    expect([...(await pageAudience(geheim))]).toEqual([ann.id]);
  });

  it("geen namen van andere lijsten, labels, mappen of weergaven", async () => {
    await updateRow(ann, notitie, { props: {} });
    for (const wat of [await getRowContext(liv, notitie), await itemPanel(liv, notitie), await sharedNotes(liv), await listNotes(liv), await runTool(liv, "get_page", { pageId: notitie })]) {
      const alles = JSON.stringify(wat);
      for (const naam of ["Dagboek", "Klussen", "Geheime map", "ruzie met baas", "Salarisgesprek"]) expect(alles).not.toContain(naam);
    }
    // Wat op de notitie zelf staat, hoort er wel bij, maar aanpassen kan niet.
    const ctx = (await getRowContext(liv, notitie))!;
    const prop = noteListProperty(ctx.schema, notesViewOf(ctx.schema))!;
    expect(prop.options!.map((o) => o.name)).toEqual(["Overleg marketing"]);
    expect(ctx.readOnly).toContain(prop.id);
    expect(ctx.schema.properties.find((p) => p.name === "Labels")!.options!.map((o) => o.name)).toEqual(["campagne"]);
  });

  it("dat geldt ook voor een los gedeelde notitie", async () => {
    await sharePage(ann, geheim, noa.id, "edit");
    const alles = JSON.stringify([await getRowContext(noa, geheim), await itemPanel(noa, geheim)]);
    for (const naam of ["Overleg marketing", "Klussen", "Geheime map", "campagne"]) expect(alles).not.toContain(naam);
    await unsharePage(ann, geheim, noa.id);
  });

  it("de titel van een hoofdtaak die je niet mag zien, blijft weg", async () => {
    const hoofd = (await addNote(ann, { title: "Verborgen hoofdtaak", list: "Klussen" })).id;
    const sub = (await addNote(ann, { title: "Zichtbare subtaak", parentId: hoofd } as never)).id;
    await sharePage(ann, sub, noa.id, "read");
    expect(JSON.stringify([await itemPanel(noa, sub), await getRowContext(noa, sub)])).not.toContain("Verborgen hoofdtaak");
    expect(JSON.stringify(await itemPanel(ann, sub))).toContain("Verborgen hoofdtaak");
  });

  it("alleen lezen is alleen lezen", async () => {
    await expect(updateRow(liv, notitie, { title: "Gekaapt" })).rejects.toThrow(AccessError);
    await expect(applyDocUpdate(liv, notitie, "AAA=")).rejects.toThrow(AccessError);
    expect((await openNote(liv, notitie)).editable).toBe(false);
    await expect(voegToeAanLijst(liv, gedeeldeLijstKey(notities, marketing), { title: "Mag niet" })).rejects.toThrow("Je mag in deze lijst niets toevoegen");
  });
});

describe("de lijst bepaalt wie iets ziet", () => {
  it("uit de lijst = niet meer gedeeld, erin = wel; los gedeeld blijft los gedeeld", async () => {
    await updateNote(ann, { id: notitie, list: "Dagboek" });
    expect(await niveau(liv, notitie)).toBeNull();
    await sharePage(ann, notitie, liv.id, "comment");
    expect(await niveau(liv, notitie)).toBe("comment");
    await updateNote(ann, { id: notitie, list: "Overleg marketing" });
    // Het hoogste niveau telt.
    expect(await niveau(liv, notitie)).toBe("comment");
    expect((await sharedNotes(liv)).items.filter((i) => i.id === notitie)).toHaveLength(1);
    await unsharePage(ann, notitie, liv.id);
    expect(await niveau(liv, notitie)).toBe("read");
  });

  it("een collega met bewerken zet een notitie niet in een andere lijst", async () => {
    await deelLijst(ann, marketing, { userId: liv.id }, "edit");
    const prop = noteListProperty(await schemaVan(ann), notesViewOf(await schemaVan(ann)))!;
    await updateRow(liv, notitie, { title: "Voorjaarsactie 2027" });
    for (const waarde of [prive, null]) await expect(updateRow(liv, notitie, { props: { [prop.id]: waarde } })).rejects.toThrow("Alleen de eigenaar");
    await expect(updateNote(liv, { id: notitie, list: "Dagboek" })).rejects.toThrow(AccessError);
    await expect(runTool(liv, "update_row", { rowId: notitie, values: { [prop.name]: null } })).rejects.toThrow();
    // Dezelfde waarde meesturen (een heel formulier opslaan) mag gewoon.
    await updateRow(liv, notitie, { props: { [prop.id]: marketing } });
    // Ook bij een los gedeelde notitie: anders zet je hem in een gedeelde lijst en leest een ander mee.
    await sharePage(ann, geheim, noa.id, "edit");
    await expect(updateRow(noa, geheim, { props: { [prop.id]: marketing } })).rejects.toThrow("Alleen de eigenaar");
    await unsharePage(ann, geheim, noa.id);
    expect(await niveau(liv, geheim)).toBeNull();
  });

  it("verwijderen en verder delen kan een collega niet", async () => {
    await expect(deleteRow(liv, notitie)).rejects.toThrow("Je kunt alleen verwijderen wat je zelf");
    await expect(trashPage(liv, notitie)).rejects.toThrow(AccessError);
    await expect(sharePage(liv, notitie, noa.id, "read")).rejects.toThrow(AccessError);
    await expect(deelLijst(liv, marketing, { userId: noa.id }, "read")).rejects.toThrow(AccessError);
    await expect(stopLijstDelen(liv, marketing, { userId: liv.id })).rejects.toThrow(AccessError);
    await expect(duplicatePage(liv, notities, {} as never)).rejects.toThrow(AccessError);
  });

  it("een verwijderde lijst geeft geen toegang; terugzetten herstelt het delen", async () => {
    const voor = await schemaVan(ann);
    await manageNoteLists(ann, { action: "delete_list", name: "Overleg marketing" });
    expect(await niveau(liv, notitie)).toBeNull();
    expect(await lijstenMetMij(liv)).toEqual([]);
    expect((await sharedNotes(ann)).mijnLijsten).toEqual({});
    await saveSchema(ann, notities, voor);
    expect(await niveau(liv, notitie)).toBe("edit");
  });

  it("een lijst die een takenlijst wordt, is niet meer gedeeld", async () => {
    await manageNoteLists(ann, { action: "update_list", name: "Overleg marketing", type: "task" });
    expect(await niveau(liv, notitie)).toBeNull();
    expect(await lijstenMetMij(liv)).toEqual([]);
    // Stoppen kan dan nog wel, een niveau aanpassen niet.
    await expect(deelLijst(ann, marketing, { userId: liv.id }, "read")).rejects.toThrow("Een takenlijst kun je niet delen");
    await manageNoteLists(ann, { action: "update_list", name: "Overleg marketing", type: "note" });
    expect(await niveau(liv, notitie)).toBe("edit");
  });

  it("stoppen haalt de toegang meteen weg, ook midden in het typen; wat er staat blijft staan", async () => {
    await updateRow(liv, notitie, { title: "Bewaard door Liv" });
    await stopLijstDelen(ann, marketing, { userId: liv.id });
    expect(await niveau(liv, notitie)).toBeNull();
    await expect(updateRow(liv, notitie, { title: "Te laat" })).rejects.toThrow(AccessError);
    await expect(openNote(liv, notitie)).rejects.toThrow(AccessError);
    expect((await getPageAccess(ann, notitie)).page.title).toBe("Bewaard door Liv");
  });
});

describe("met een team", () => {
  let team: string;
  beforeAll(async () => {
    team = (await createSharedSpace(ann, `Lijstteam ${stamp}`)).id;
    await setSharedSpaceMember(ann, team, liv.id, "read");
  });

  it("alle leden, ook wie later komt; wie weggaat is het kwijt", async () => {
    await deelLijst(ann, marketing, { spaceId: team }, "edit");
    // Het niveau van de lijst telt, niet dat van het team.
    expect(await niveau(liv, notitie)).toBe("edit");
    expect(await niveau(noa, notitie)).toBeNull();
    await setSharedSpaceMember(ann, team, noa.id, "edit");
    expect(await niveau(noa, notitie)).toBe("edit");
    expect((await lijstenMetMij(noa)).map((l) => l.name)).toEqual(["Overleg marketing"]);
    await setSharedSpaceMember(ann, team, noa.id, null);
    expect(await niveau(noa, notitie)).toBeNull();
    // De eigenaar ziet zijn eigen lijst niet als gedeeld met mij.
    expect(await lijstenMetMij(ann)).toEqual([]);
    expect((await sharedNotes(ann)).items).toEqual([]);
    expect((await lijstDeling(ann, marketing)).teamGrants).toMatchObject([{ spaceId: team, level: "edit" }]);
  });

  it("alleen met een team waar je zelf in zit, en niet met een team in de prullenbak", async () => {
    const ander = (await createSharedSpace(buiten, `Ander team ${stamp}`)).id;
    await expect(deelLijst(ann, marketing, { spaceId: ander }, "read")).rejects.toThrow("waar je zelf lid van bent");
    await trashSharedSpace(ann, team);
    expect(await niveau(liv, notitie)).toBeNull();
    expect(await lijstenMetMij(liv)).toEqual([]);
    expect((await lijstDeling(ann, marketing)).teamGrants).toEqual([]);
  });
});

describe("zelf een notitie toevoegen (besluit 1 en 2)", () => {
  let key: string, eigen: string;
  beforeAll(async () => {
    key = gedeeldeLijstKey(notities, marketing);
    await deelLijst(ann, marketing, { userId: liv.id }, "edit");
    await deelLijst(ann, marketing, { userId: noa.id }, "edit");
  });

  it("de notitie staat bij de eigenaar, in die lijst, met de naam van de maker", async () => {
    eigen = (await voegToeAanLijst(liv, key, { title: "Idee van Liv", markdown: "Een **zwembad** op het dak" })).id;
    const [rij] = await db.select().from(pages).where(eq(pages.id, eigen));
    expect(rij).toMatchObject({ parentId: notities, createdBy: liv.id, spaceId: (await ensurePrivateSpace(ann)).id });
    expect((await sharedNotes(ann)).makers[eigen]).toEqual({ id: liv.id, name: "Liv Lijst" });
    expect((await listNotes(ann)).notes.find((n) => n.id === eigen)).toMatchObject({ list: "Overleg marketing", createdBy: "Liv Lijst" });
    const bijNoa = (await sharedNotes(noa)).items.find((i) => i.id === eigen)!;
    expect(bijNoa).toMatchObject({ maker: { name: "Liv Lijst" }, owner: { name: "Ann Lijst" }, editable: true });
    expect(bijNoa.zelfToegevoegd).toBeUndefined();
    expect((await sharedNotes(liv)).items.find((i) => i.id === eigen)!.zelfToegevoegd).toBe(true);
  });

  it("alleen de maker en de eigenaar halen hem weg; terugzetten kan de maker zelf", async () => {
    await expect(deleteRow(noa, eigen)).rejects.toThrow("Je kunt alleen verwijderen wat je zelf");
    await deleteRow(liv, eigen);
    expect((await db.select({ d: pages.deletedAt }).from(pages).where(eq(pages.id, eigen)))[0]!.d).not.toBeNull();
    await expect(restoreRow(noa, eigen)).rejects.toThrow(AccessError);
    await restoreRow(liv, eigen);
    expect(await niveau(noa, eigen)).toBe("edit");
    // Wat de eigenaar weghaalt, zet de maker niet terug.
    await deleteRow(ann, eigen);
    await expect(restoreRow(liv, eigen)).rejects.toThrow(AccessError);
    await restoreRow(ann, eigen);
  });

  it("niet rechtstreeks in de Notities van een ander, en niet in een lijst die niet gedeeld is", async () => {
    await expect(createRow(liv, notities, { title: "Achterom" })).rejects.toThrow(AccessError);
    await expect(voegToeAanLijst(liv, gedeeldeLijstKey(notities, prive), { title: "Achterom" })).rejects.toThrow("niet meer met je gedeeld");
    await expect(voegToeAanLijst(buiten, key, { title: "Achterom" })).rejects.toThrow(AccessError);
    await expect(runTool(liv, "add_note", { title: "Met label", sharedList: key, labels: ["x"] })).rejects.toThrow("niet: labels");
    expect(await runTool(liv, "add_note", { title: "Via de API", sharedList: key })).toMatchObject({ lijst: { name: "Overleg marketing" } });
  });
});

describe("Labs, de API en de grenzen", () => {
  it("nieuw delen vraagt de Labs-functie; aanpassen en stoppen kan altijd", async () => {
    const eigen = await notesDatabaseFor(buiten);
    await manageNoteLists(buiten, { action: "create_list", name: "Van buiten", type: "note" });
    const id = (await eigenLijstOpNaam(buiten, "Van buiten")).id;
    await expect(deelLijst(buiten, id, { userId: liv.id }, "read")).rejects.toThrow(AccessError);
    const prop = noteListProperty((await getDatabase(buiten, eigen)).schema, notesViewOf((await getDatabase(buiten, eigen)).schema))!;
    await db.insert(listShares).values({ databaseId: eigen, propertyId: prop.id, optionId: id, userId: liv.id, level: "read", grantedBy: buiten.id });
    await deelLijst(buiten, id, { userId: liv.id }, "comment");
    await stopLijstDelen(buiten, id, { userId: liv.id });
    expect(await db.select().from(listShares).where(eq(listShares.databaseId, eigen))).toEqual([]);
  });

  it("geen volledige toegang, niet met jezelf, geen takenlijst, niet met iemand die weg is", async () => {
    await expect(deelLijst(ann, marketing, { userId: buiten.id }, "full")).rejects.toThrow("Volledige toegang kan niet");
    await expect(deelLijst(ann, marketing, { userId: ann.id }, "read")).rejects.toThrow("je eigen lijst");
    await expect(deelLijst(ann, await lijstId("Klussen"), { userId: liv.id }, "read")).rejects.toThrow("Een takenlijst kun je niet delen");
    const weg = await mk("weg");
    await db.update(users).set({ active: false }).where(eq(users.id, weg.id));
    await expect(deelLijst(ann, marketing, { userId: weg.id }, "read")).rejects.toThrow("niet actief");
    // Ook de database zelf weigert het, als iemand ooit een andere weg vindt.
    await expect(db.insert(listShares).values({ databaseId: notities, propertyId: "p", optionId: "o", userId: liv.id, level: "full", grantedBy: ann.id })).rejects.toThrow();
  });

  it("delen, bekijken en stoppen via de API, met dezelfde controle", async () => {
    expect(await runTool(ann, "share_note_list", { list: "Dagboek", person: noa.email, level: "read" })).toMatchObject({ new: true });
    expect(await niveau(noa, geheim)).toBe("read");
    expect(await runTool(ann, "get_note_list_sharing", { list: "dagboek" })).toMatchObject({ grants: [{ userId: noa.id, level: "read" }] });
    await expect(runTool(noa, "share_note_list", { list: "Dagboek", person: liv.email, level: "read" })).rejects.toThrow("bestaat niet in je Notities");
    await expect(runTool(ann, "share_note_list", { list: "Dagboek", person: liv.email, level: "full" })).rejects.toThrow();
    await runTool(ann, "unshare_note_list", { list: "Dagboek", person: noa.email });
    expect(await niveau(noa, geheim)).toBeNull();
  });

  it("afgeschermd voor de API: de lijst is er dan ook niet", async () => {
    await db.update(pages).set({ apiBlocked: true }).where(eq(pages.id, notities));
    expect(await inApi(() => lijstenMetMij(liv))).toEqual([]);
    await expect(inApi(() => voegToeAanLijst(liv, gedeeldeLijstKey(notities, marketing), { title: "x" }))).rejects.toThrow(AccessError);
    await expect(inApi(() => getPageAccess(liv, notitie))).rejects.toThrow();
    expect((await lijstenMetMij(liv)).length).toBe(1);
    await db.update(pages).set({ apiBlocked: false }).where(eq(pages.id, notities));
  });

  it("er staat per notitie niets: één regel per lijst en ontvanger", async () => {
    expect(await db.select().from(listShares).where(and(eq(listShares.databaseId, notities), eq(listShares.optionId, marketing), isNull(listShares.spaceId)))).toHaveLength(2);
    expect(await db.select().from(notifications).where(and(eq(notifications.userId, noa.id), eq(notifications.kind, "share"), isNull(notifications.pageId)))).toHaveLength(2);
  });
});

describe("het teken in de browser", () => {
  const item = { id: "a", source: "notes", listId: "l1", title: "", kind: "note" } as never as Parameters<typeof metLijst>[0];
  const lijsten = { l1: [{ id: "u1", name: "Lotte", level: "edit" as const }, { id: null, name: "Team Zomer", level: "read" as const }] };
  it("los en via de lijst samen, zonder dubbele namen", () => {
    expect(metLijst(item, lijsten).sharedWith).toEqual(["Lotte", "Team Zomer"]);
    expect(metLijst({ ...item, sharedWith: ["Lotte"], sharedPeople: [{ id: "u1", name: "Lotte" }] }, lijsten).sharedWith).toEqual(["Lotte", "Team Zomer"]);
    expect(metLijst({ ...item, listId: null }, lijsten)).toEqual({ ...item, listId: null });
    expect(metLijst({ ...item, source: "shared" }, lijsten).sharedWith).toBeUndefined();
  });
  it("zegt bij verplaatsen wie hem erbij krijgt en wie hem kwijtraakt", () => {
    expect(verschilInLezers(lijsten, null, "l1")).toEqual({ erbij: ["Lotte", "Team Zomer"], eraf: [] });
    expect(verschilInLezers(lijsten, "l1", null, [{ id: "u1", name: "Lotte" }])).toEqual({ erbij: [], eraf: ["Team Zomer"] });
    expect(verschilInLezers(lijsten, "l1", "l1")).toEqual({ erbij: [], eraf: [] });
  });
});

describe("op het scherm Notities", () => {
  const item = (o: Partial<NoteItem>): NoteItem => ({ id: "x", title: "", kind: "note", source: "shared", listId: "shared", done: false, updatedAt: "2026-01-01", createdAt: "2026-01-01", owner: { id: "a", name: "Anna" }, ...o }) as NoteItem;
  const key = gedeeldeLijstKey("11111111-1111-1111-1111-111111111111", "o_1");
  const items = [item({ id: "1", viaLijst: key }), item({ id: "2" }), item({ id: "3", source: "notes", listId: null, owner: undefined })];

  it("toont in een gedeelde lijst alleen wat erin staat, ook op het oude scherm", () => {
    expect(notitiesIn(items, key).map((i) => i.id)).toEqual(["1"]);
    expect(filterItems(items, key, "2026-01-01").map((i) => i.id)).toEqual(["1"]);
    expect(notitieTellers(items, [])[key]).toBe(1);
    expect(notitieLijst(key)).toBe(key);
  });

  it("noemt ook een collega van wie de gedeelde lijst nog leeg is", () => {
    expect(perCollega([], [{ owner: { id: "b", name: "Bas" } }])).toEqual([{ id: "b", name: "Bas", aantal: 0, laatst: "" }]);
    expect(perCollega(items, [{ owner: { id: "a", name: "Anna" } }]).map((c) => [c.name, c.aantal])).toEqual([["Anna", 2]]);
  });

  it("onthoudt een gedeelde lijst in de voorkeuren", () => {
    const db = "22222222-2222-2222-2222-222222222222";
    expect(parseNotesPrefs(serializeNotesPrefs({ db, nieuw: { list: key } }), db)?.nieuw?.list).toBe(key);
  });
});
