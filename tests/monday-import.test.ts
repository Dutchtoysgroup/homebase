import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { files, importJobs } from "@/db/schema";
import { AccessError, getSidebar, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { listComments } from "@/lib/comments";
import { getDatabase } from "@/lib/databases";
import { isSubitemRow } from "@/lib/db-model";
import { isMondayFileUrl, previewMondayImport, startMondayImport } from "@/lib/monday-import";
import { getBoardChecklist } from "@/lib/board-checklist";
import { buildImport, guessType, matchPerson, MondayFormatError, parseMondayDate, parseMondayExport, planColumns } from "@/lib/monday-import-model";
import { readXlsx, readZip, writeXlsx, writeZip } from "@/lib/xlsx";

/** R3 en plan 6.3: import uit een Excel-export van Monday. Het voorbeeldbestand is verzonnen (geen echte namen). */
const fixture = readFileSync(join(__dirname, "fixtures", "monday-voorbeeld.xlsx"));
const people = [
  { id: "u1", name: "Testpersoon Een" },
  { id: "u2", name: "Testpersoon Twee" },
];

describe("xlsx", () => {
  it("zip schrijven en lezen", () => {
    const zip = writeZip([{ name: "a.txt", data: Buffer.from("hallo") }, { name: "map/b.txt", data: Buffer.from("x".repeat(5000)) }]);
    const back = readZip(zip);
    expect(back.get("a.txt")?.toString()).toBe("hallo");
    expect(back.get("map/b.txt")?.length).toBe(5000);
  });

  it("leest een echt Excel-bestand (gedeelde teksten, datums, lege regels)", () => {
    const [sheet, updates] = readXlsx(fixture);
    expect(sheet!.name).toBe("Campagnes test");
    expect(sheet!.rows[0]).toEqual(["Campagnes test"]);
    expect(sheet!.rows[1]).toEqual([]);
    expect(typeof sheet!.rows[4]![4]).toBe("number");
    expect(updates!.rows[1]![4]).toBe("Briefing staat klaar.");
  });

  it("schrijft een bestand dat het zelf weer leest", () => {
    const buf = writeXlsx([{ name: "Bord: test/1", rows: [["Naam", "Getal"], ["A & <b>", 12.5], [], [null, "x"]], bold: [0] }]);
    const [s] = readXlsx(buf);
    expect(s!.name).toBe("Bord  test 1");
    expect(s!.rows).toEqual([["Naam", "Getal"], ["A & <b>", 12.5], [], [null, "x"]]);
  });
});

describe("Monday-export lezen", () => {
  const board = parseMondayExport(readXlsx(fixture));

  it("groepen, items en subitems", () => {
    expect(board.title).toBe("Campagnes test");
    expect(board.groups).toEqual(["Deze maand", "Later"]);
    expect(board.items.map((i) => [i.name, i.group, i.subitems.map((s) => s.name)])).toEqual([
      ["Lentecampagne", "Deze maand", ["Post", "Mail"]],
      ["Zomeractie", "Deze maand", []],
      ["Herfstidee", "Later", []],
    ]);
    expect(board.subHeaders).toEqual(["Name", "Owner", "Status", "Publicatiedatum"]);
    expect(board.updates).toEqual([{ itemName: "Lentecampagne", itemId: "1001", author: "Testpersoon Een", date: "2026-12-01 10:00", text: "Briefing staat klaar." }]);
  });

  it("stelt per kolom een soort voor", () => {
    const { columns, subColumns } = planColumns(board);
    expect(Object.fromEntries(columns.map((c) => [c.name, c.type]))).toEqual({
      Subitems: "skip",
      Person: "person",
      Status: "status",
      Deadline: "date",
      Timeline: "date",
      Kanaal: "multiSelect",
      Budget: "text",
      Files: "files",
      "Item ID": "skip",
    });
    expect(subColumns.map((c) => c.type)).toEqual(["person", "status", "date"]);
  });

  it("geen kopregel: een duidelijke fout", () => {
    expect(() => parseMondayExport([{ name: "x", rows: [["Iets"], ["a", "b"]] }])).toThrow(MondayFormatError);
  });
});

describe("Monday-import omzetten", () => {
  const board = parseMondayExport(readXlsx(fixture));
  const { columns, subColumns } = planColumns(board);
  const budget = columns.find((c) => c.name === "Budget")!;
  const plan = buildImport(board, columns.map((c) => (c === budget ? { ...c, type: "number" } : c)), subColumns, people);
  const prop = (name: string, level?: string) => plan.schema.properties.find((p) => p.name === name && (!level || p.level === level))!;

  it("een bord met groepen, itemkolommen en subitemkolommen", () => {
    expect(plan.schema.board?.groupProperty).toBe(plan.groupProperty);
    expect(prop("Groep").options?.map((o) => o.name)).toEqual(["Deze maand", "Later"]);
    expect(prop("Hoofditem").subitems).toBe(true);
    expect(prop("Status", "item").level).toBe("item");
    expect(prop("Status", "subitem").options?.find((o) => o.name === "Stuck")).toMatchObject({ color: "red" });
    expect(plan.schema.board?.dueProperty).toBe(prop("Deadline").id);
  });

  it("waarden: personen, status, datum, periode, keuzes en bijlagen", () => {
    const [lente, zomer, herfst] = plan.rows;
    expect(lente!.props[prop("Person").id]).toEqual(["u1"]);
    expect(prop("Status", "item").options?.find((o) => o.id === lente!.props[prop("Status", "item").id])?.name).toBe("Working on it");
    expect(lente!.props[prop("Deadline").id]).toEqual({ start: "2026-12-08" });
    expect(lente!.props[prop("Timeline").id]).toEqual({ start: "2026-12-01", end: "2026-12-20" });
    expect((lente!.props[prop("Kanaal").id] as string[]).length).toBe(2);
    expect(lente!.props[prop("Budget").id]).toBe(1250.5);
    expect(lente!.files[prop("Files").id]).toEqual(["https://voorbeeld.monday.com/protected_static/1/resources/11/briefing.pdf"]);
    expect(zomer!.props[prop("Status", "item").id]).toBe(prop("Status", "item").options!.find((o) => o.name === "Done")!.id);
    expect(herfst!.props[plan.groupProperty]).toBe(prop("Groep").options![1]!.id);
    expect(plan.skipped).toEqual({ Budget: 1 });
  });

  it("subitems met hun eigen kolommen; onbekende namen worden gemeld", () => {
    const [post, mail] = plan.rows[0]!.subitems;
    expect(post!.props[prop("Owner").id]).toEqual(["u2"]);
    expect(post!.props[prop("Publicatiedatum").id]).toEqual({ start: "2026-12-09" });
    expect(mail!.props[prop("Owner").id]).toBeUndefined();
    expect(plan.unknownPeople).toEqual(["Onbekend Iemand"]);
  });
});

describe("hulpjes", () => {
  it("datums en periodes uit Monday", () => {
    expect(parseMondayDate("2026-12-01 - 2026-12-05")).toEqual({ start: "2026-12-01", end: "2026-12-05" });
    expect(parseMondayDate(46360)).toEqual({ start: "2026-12-04" });
    expect(parseMondayDate("morgen")).toBeNull();
  });

  it("personen op naam, e-mail of unieke voornaam", () => {
    expect(matchPerson("testpersoon een", people)).toBe("u1");
    expect(matchPerson("Testpersoon", people)).toBeNull();
    expect(matchPerson("Sam", [{ id: "s", name: "Sam de Vries" }])).toBe("s");
  });

  it("soorten op de naam", () => {
    expect(guessType("Creation log", ["x"])).toBe("skip");
    expect(guessType("E-mail", ["a@b.nl"])).toBe("email");
    expect(guessType("Omschrijving", ["Een lange tekst die nergens op lijkt en veel te lang is voor een keuzelijst in Monday, echt waar."])).toBe("text");
  });
});

describe("import uit Monday in de database (R3)", () => {
  const stamp = Date.now();
  let liv: CurrentUser;
  let een: CurrentUser;
  const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

  beforeAll(async () => {
    liv = cu(await upsertUserFromLogin({ entraOid: `m-liv-${stamp}`, email: `m-liv-${stamp}@test.local`, name: "Liv M" }));
    een = cu(await upsertUserFromLogin({ entraOid: `m-een-${stamp}`, email: `m-een-${stamp}@test.local`, name: "Testpersoon Een" }));
  });

  it("weigert een bestand dat geen Monday-export is", async () => {
    const space = (await getSidebar(liv)).privateSpace!.space.id;
    const excel = writeXlsx([{ name: "x", rows: [["Alleen tekst"]] }]);
    await expect(startMondayImport(liv, { excel, targetSpaceId: space })).rejects.toBeInstanceOf(AccessError);
    await expect(startMondayImport(liv, { excel: Buffer.from("geen zip"), targetSpaceId: space })).rejects.toBeInstanceOf(AccessError);
  });

  it("maakt een bord met groepen, items, subitems, bijlagen en updates", async () => {
    const space = (await getSidebar(liv)).privateSpace!.space.id;
    const preview = await previewMondayImport(liv, fixture);
    expect(preview).toMatchObject({ title: "Campagnes test", groups: 2, items: 3, subitems: 2, updates: 1, files: 1 });
    expect(preview.unknownPeople).toContain("Onbekend Iemand");

    const asked: string[] = [];
    const fetchImpl = (async (url: string) => {
      asked.push(url);
      return new Response(Buffer.from("%PDF-1.4 test"), { status: 200, headers: { "content-type": "application/pdf" } });
    }) as unknown as typeof fetch;
    const { jobId, done } = await startMondayImport(liv, { excel: fixture, targetSpaceId: space, title: "Campagnes (import)" }, { fetchImpl });
    await done;
    const job = await db.query.importJobs.findFirst({ where: eq(importJobs.id, jobId) });
    expect(job?.status).toBe("klaar");
    expect(job?.stats).toMatchObject({ items: 3, subitems: 2, bestanden: 1, links: 0, updates: 1 });
    expect(asked).toEqual(["https://voorbeeld.monday.com/protected_static/1/resources/11/briefing.pdf"]);

    const data = await getDatabase(liv, job!.rootPageId!);
    expect(data.title).toBe("Campagnes (import)");
    const lente = data.rows.find((r) => r.title === "Lentecampagne")!;
    const person = data.schema.properties.find((p) => p.name === "Person")!;
    expect(lente.props[person.id]).toEqual([een.id]);
    const filesProp = data.schema.properties.find((p) => p.name === "Files")!;
    expect((lente.props[filesProp.id] as string[])[0]).toMatch(/\/briefing\.pdf$/);
    const stored = await db.select().from(files).where(eq(files.pageId, lente.id));
    expect(stored.map((f) => f.name)).toEqual(["briefing.pdf"]);
    const subs = data.rows.filter((r) => isSubitemRow(data.schema, r.props));
    expect(subs.map((s) => s.title).sort()).toEqual(["Mail", "Post"]);
    expect(subs.every((s) => s.props[data.schema.board!.groupProperty] === lente.props[data.schema.board!.groupProperty])).toBe(true);
    const updates = await listComments(liv, lente.id);
    expect(updates.threads[0]?.body).toContain("Briefing staat klaar.");
  });

  it("een bijlage die om inloggen vraagt, blijft een link en komt in het log", async () => {
    const space = (await getSidebar(liv)).privateSpace!.space.id;
    const fetchImpl = (async () => new Response("<html>login</html>", { status: 200, headers: { "content-type": "text/html" } })) as unknown as typeof fetch;
    const { jobId, done } = await startMondayImport(liv, { excel: fixture, targetSpaceId: space }, { fetchImpl });
    await done;
    const job = await db.query.importJobs.findFirst({ where: eq(importJobs.id, jobId) });
    expect(job?.stats).toMatchObject({ bestanden: 0, links: 1 });
    expect(job?.log.join("\n")).toContain("Lentecampagne: briefing.pdf");
    // Overstapchecklist: met de onbekende persoon en de bijlage die niet mee kon.
    const list = (await getBoardChecklist(liv, job!.rootPageId!))!;
    expect(list.source).toBe("monday");
    expect(list.items.find((i) => i.id === "personen")?.details).toEqual(["Onbekend Iemand"]);
    expect(list.items.find((i) => i.id === "bijlagen")?.details).toEqual(["Lentecampagne: briefing.pdf"]);
    expect(list.items.map((i) => i.id)).toContain("monday");
  });

  it("pakt bijlagen uit een zip als de link niet werkt", async () => {
    const space = (await getSidebar(liv)).privateSpace!.space.id;
    const attachments = writeZip([{ name: "bord/briefing.pdf", data: Buffer.from("%PDF uit zip") }]);
    const fetchImpl = (async () => new Response("", { status: 403 })) as unknown as typeof fetch;
    const { jobId, done } = await startMondayImport(liv, { excel: fixture, attachments, targetSpaceId: space }, { fetchImpl });
    await done;
    const job = await db.query.importJobs.findFirst({ where: eq(importJobs.id, jobId) });
    expect(job?.stats).toMatchObject({ bestanden: 1, links: 0 });
  });

  it("haalt alleen links naar Monday-opslag op", () => {
    expect(isMondayFileUrl("https://exit.monday.com/protected_static/1/x.pdf")).toBe(true);
    expect(isMondayFileUrl("https://files-monday-com.s3.amazonaws.com/x.pdf")).toBe(true);
    expect(isMondayFileUrl("http://exit.monday.com/x.pdf")).toBe(false);
    expect(isMondayFileUrl("https://monday.com.evil.nl/x.pdf")).toBe(false);
    expect(isMondayFileUrl("https://169.254.169.254/latest")).toBe(false);
  });
});
