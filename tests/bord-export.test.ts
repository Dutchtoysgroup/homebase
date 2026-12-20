import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { importJobs } from "@/db/schema";
import { AccessError, getSidebar, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { boardWorkbook } from "@/lib/board-export";
import { exportCell } from "@/lib/board-export-model";
import { addComment } from "@/lib/comments";
import { getDatabase } from "@/lib/databases";
import { startMondayImport } from "@/lib/monday-import";
import { readXlsx } from "@/lib/xlsx";

/** R2: elk bord is volledig naar Excel te exporteren. */
const fixture = readFileSync(join(__dirname, "fixtures", "monday-voorbeeld.xlsx"));
const stamp = Date.now();
let ann: CurrentUser;
let bob: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  ann = cu(await upsertUserFromLogin({ entraOid: `x-ann-${stamp}`, email: `x-ann-${stamp}@test.local`, name: "Ann X" }));
  bob = cu(await upsertUserFromLogin({ entraOid: `x-bob-${stamp}`, email: `x-bob-${stamp}@test.local`, name: "Bob X" }));
});

describe("bord naar Excel", () => {
  it("alle items, subitems onder hun item, en de updates", async () => {
    const space = (await getSidebar(ann)).privateSpace!.space.id;
    const fetchImpl = (async () => new Response("", { status: 403 })) as unknown as typeof fetch;
    const { jobId, done } = await startMondayImport(ann, { excel: fixture, targetSpaceId: space, title: "Export test" }, { fetchImpl });
    await done;
    const job = await db.query.importJobs.findFirst({ where: eq(importJobs.id, jobId) });
    const dbId = job!.rootPageId!;
    const data = await getDatabase(ann, dbId);
    await addComment(ann, data.rows.find((r) => r.title === "Zomeractie")!.id, { body: "Gaat goed." }, { notify: false });

    const book = await boardWorkbook(ann, dbId);
    expect(book.title).toBe("Export test");
    const [items, updates] = readXlsx(book.data);
    const [head, ...rows] = items!.rows;
    expect(head!.slice(0, 4)).toEqual(["Groep", "Item", "Soort", "Hoofditem"]);
    expect(rows.map((r) => [r[0], r[1], r[2], r[3] ?? null])).toEqual([
      ["Deze maand", "Lentecampagne", "Item", null],
      ["Deze maand", "Post", "Subitem", "Lentecampagne"],
      ["Deze maand", "Mail", "Subitem", "Lentecampagne"],
      ["Deze maand", "Zomeractie", "Item", null],
      ["Later", "Herfstidee", "Item", null],
    ]);
    const col = (name: string) => head!.indexOf(name);
    expect(rows[0]![col("Timeline")]).toBe("2026-12-01 - 2026-12-20");
    expect(rows[0]![col("Status")]).toBe("Working on it");
    expect(rows[0]![col("Files")]).toMatch(/^https:\/\/voorbeeld\.monday\.com/);
    expect(updates!.rows.slice(1).map((r) => [r[0], r[4]])).toEqual([
      ["Lentecampagne", "Uit Monday (Testpersoon Een, 2026-12-01 10:00):\nBriefing staat klaar."],
      ["Zomeractie", "Gaat goed."],
    ]);
  });

  it("niet voor wie het bord niet mag zien", async () => {
    const space = (await getSidebar(ann)).privateSpace!.space.id;
    const fetchImpl = (async () => new Response("", { status: 403 })) as unknown as typeof fetch;
    const { jobId, done } = await startMondayImport(ann, { excel: fixture, targetSpaceId: space }, { fetchImpl });
    await done;
    const job = await db.query.importJobs.findFirst({ where: eq(importJobs.id, jobId) });
    await expect(boardWorkbook(bob, job!.rootPageId!)).rejects.toBeInstanceOf(AccessError);
  });

  it("exporteert gekoppelde titels op volgorde zonder afgeschermde titels te tonen", () => {
    const column = { id: "r", name: "R", type: "relation" as const, relation: { databaseId: "taken" } };
    const rows = ["a", "b"].map(id => ({ id, title: id.toUpperCase(), createdAt: "", updatedAt: "", props: {} }));
    const board = { id: "taken", title: "Taken", rows, schema: { properties: [], views: [] } };
    const ctx = { people: {}, related: { taken: board }, appUrl: "https://x" };
    expect(exportCell(column, ["b", "weg", "a"], ctx)).toBe("B, Naamloos, A");
    expect(exportCell(column, ["a"], { ...ctx, related: {} })).toBe("Naamloos");
    expect(exportCell(column, [], ctx)).toBeNull();
  });

  it("getallen blijven getallen", () => {
    const ctx = { people: {}, related: {}, appUrl: "https://x" };
    expect(exportCell({ id: "n", name: "N", type: "number" }, 12.5, ctx)).toBe(12.5);
    expect(exportCell({ id: "d", name: "D", type: "date" }, { start: "2026-12-01T09:30" }, ctx)).toBe("2026-12-01 09:30");
    expect(exportCell({ id: "c", name: "C", type: "checkbox" }, true, ctx)).toBe("ja");
  });
});
