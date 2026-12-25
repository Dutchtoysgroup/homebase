import { beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, files, importJobs, pages } from "@/db/schema";
import { AccessError, getSidebar, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { getDatabase } from "@/lib/databases";
import { loadDoc } from "@/lib/docs";
import { setSharedSpaceMember } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";
import { startNotionImport } from "@/lib/notion/import";
import { parseNotionId } from "@/lib/notion/client";
import { searchPages } from "@/lib/search";
import { extractText, FRAGMENT, fromBase64 } from "@/lib/yjs-text";
import { IDS, makeNotionFixture } from "./notion-fixture";

const stamp = Date.now();
let admin: CurrentUser, fay: CurrentUser, nikita: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  admin = cu(await upsertUserFromLogin({ entraOid: `n-admin-${stamp}`, email: `n-admin-${stamp}@test.local`, name: "Beheerder", isAdmin: true }));
  fay = cu(await upsertUserFromLogin({ entraOid: `n-fay-${stamp}`, email: `n-fay-${stamp}@test.local`, name: "Fay N" }));
  nikita = cu(await upsertUserFromLogin({ entraOid: `n-nikita-${stamp}`, email: `n-nikita-${stamp}@test.local`, name: "Nikita N" }));
});

/** Een teamruimte van de beheerder (volledige toegang) waar Fay in mag bewerken: daar mag de import heen. */
async function sharedWithFay() {
  const space = await createSharedSpace(admin, `Import ${stamp} ${Math.random()}`);
  await setSharedSpaceMember(admin, space.id, fay.id, "edit");
  return space.id;
}

async function text(user: CurrentUser, pageId: string) {
  const state = await loadDoc(user, pageId);
  if (!state) return "";
  const doc = new Y.Doc();
  Y.applyUpdate(doc, fromBase64(state));
  return extractText(doc);
}

describe("parseNotionId", () => {
  it("haalt het id uit verschillende soorten links", () => {
    expect(parseNotionId("https://app.notion.com/p/0a1b2c3d4e5f60718293a4b5c6d7e8f9?pvs=204")).toBe("0a1b2c3d-4e5f-6071-8293-a4b5c6d7e8f9");
    expect(parseNotionId("https://www.notion.so/Mijn-werkplek-0a1b2c3d4e5f60718293a4b5c6d7e8f9")).toBe("0a1b2c3d-4e5f-6071-8293-a4b5c6d7e8f9");
    expect(parseNotionId("geen link")).toBeNull();
  });
});

describe("import uit Notion (R84)", () => {
  it("weigert uitgezette accounts", async () => {
    const space = (await getSidebar(fay)).privateSpace!.space.id;
    await expect(startNotionImport({ ...fay, active: false }, { token: "x", source: IDS.root, targetSpaceId: space })).rejects.toBeInstanceOf(AccessError);
  });

  it("laat ook gewone gebruikers importeren in hun eigen privé-ruimte", async () => {
    const fixture = makeNotionFixture({ fayEmail: fay.email, nikitaEmail: nikita.email });
    const space = (await getSidebar(fay)).privateSpace!.space.id;
    const { jobId, done } = await startNotionImport(
      fay,
      { token: "secret_test", source: IDS.root, targetSpaceId: space },
      { fetchImpl: fixture.fetchImpl, minIntervalMs: 0 },
    );
    await done;
    const [job] = await db.select().from(importJobs).where(eq(importJobs.id, jobId));
    expect(job.status, job.log.join("\n")).toBe("klaar");
  });

  it("weigert een import in de privé-ruimte van een ander of een ruimte waar je geen lid van bent", async () => {
    const fayPrivate = (await getSidebar(fay)).privateSpace!.space.id;
    await expect(startNotionImport(admin, { token: "x", source: IDS.root, targetSpaceId: fayPrivate })).rejects.toBeInstanceOf(AccessError);
    const dicht = await createSharedSpace(fay, `Dicht ${stamp}`);
    await expect(startNotionImport(admin, { token: "x", source: IDS.root, targetSpaceId: dicht.id })).rejects.toBeInstanceOf(AccessError);
  });

  it("zet een werkplek met subpagina's, databases, kolommen, tabellen en bestanden over", async () => {
    const fixture = makeNotionFixture({ fayEmail: fay.email, nikitaEmail: nikita.email });
    const space = await sharedWithFay();
    const { jobId, done } = await startNotionImport(
      admin,
      { token: "secret_test", source: `https://www.notion.so/Fay-${IDS.root.replace(/-/g, "")}`, targetSpaceId: space },
      { fetchImpl: fixture.fetchImpl, minIntervalMs: 0 },
    );
    await done;
    const [job] = await db.select().from(importJobs).where(eq(importJobs.id, jobId));
    expect(job.error).toBeNull();
    expect(job.status).toBe("klaar");
    expect(job.stats, job.log.join("\n")).toMatchObject({ paginas: 2, databases: 2, rijen: 3, bestanden: 1 });
    expect(job.log.join("\n")).toContain("gekoppelde databases");
    expect(job.log.join("\n")).toContain("table_of_contents");

    // Structuur
    const root = job.rootPageId!;
    // Alleen wat de import (als beheerder) heeft aangemaakt; Fay's eigen werkplek heeft ook een "Kalender en taken".
    const all = await db
      .select({ id: pages.id, title: pages.title, kind: pages.kind, parentId: pages.parentId, icon: pages.icon })
      .from(pages)
      .where(and(eq(pages.spaceId, space), eq(pages.createdBy, admin.id)));
    const byTitle = (t: string) => all.find((p) => p.title === t)!;
    expect(byTitle("Fay - Stage Workspace")).toMatchObject({ id: root, kind: "page", icon: "📸" });
    expect(byTitle("Planning (Opdrachten)").parentId).toBe(root);
    expect(byTitle("Kalender en taken")).toMatchObject({ kind: "database", parentId: root });
    expect(byTitle("Weekafsluiting")).toMatchObject({ kind: "row", parentId: byTitle("Kalender en taken").id });

    // Inhoud van de startpagina
    const rootText = await text(fay, root);
    for (const t of ["To Do", "Vul elke dag even je taken in", "Notities", "Planning (Opdrachten)", "Nikita", "Ruben", "Teamlead Marketing", "Link naar ExitToys"]) {
      expect(rootText).toContain(t);
    }

    // De inline kalender staat als database-blok op de pagina, de niet-inline Notities als verwijzing.
    const state = await loadDoc(fay, root);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, fromBase64(state!));
    // Yjs schrijft namen in toString() soms in kleine letters; daarom hoofdletterongevoelig vergelijken.
    const xml = doc.getXmlFragment(FRAGMENT).toString().toLowerCase();
    expect(xml).toContain(`databaseid="${byTitle("Kalender en taken").id}"`);
    expect(xml).toContain("columnlist");
    expect(xml).toContain('checked="true"');
    expect(xml).toContain(`targetid="${nikita.id}"`); // @Nikita is een verwijzing naar de echte collega
    expect(rootText).toContain("Wie Functie Emailadres");

    // Database: velden, statusgroepen, waarden, personen op e-mail
    const kal = await getDatabase(fay, byTitle("Kalender en taken").id);
    const names = kal.schema.properties.map((p) => `${p.name}:${p.type}`);
    expect(names).toEqual(["Datum:date", "Status:status", "Tags:multiSelect", "Wie:person", "Tekst:text"]);
    const status = kal.schema.properties.find((p) => p.type === "status")!;
    expect(status.options!.map((o) => `${o.name}:${o.group}:${o.color}`)).toEqual(["Niet gestart:todo:gray", "Vastgelopen:doing:orange", "Completed:done:green"]);
    expect(kal.schema.views.map((v) => v.type)).toEqual(["table", "board", "calendar"]);
    const week = kal.rows.find((r) => r.title === "Weekafsluiting")!;
    const byName = (n: string) => kal.schema.properties.find((p) => p.name === n)!.id;
    expect(week.props[byName("Datum")]).toEqual({ start: "2026-08-28T16:00" });
    expect(week.props[byName("Status")]).toBe(status.options![1].id);
    expect(week.props[byName("Wie")]).toEqual([fay.id, nikita.id]);
    expect(week.props[byName("Tekst")]).toBe("Wie: Team. Doel: vrijmibo.");
    const shoot = kal.rows.find((r) => r.title === "DZC shoot")!;
    expect(shoot.props[byName("Datum")]).toEqual({ start: "2026-10-12", end: "2026-10-13" });
    expect(await text(fay, week.id)).toContain("Taart regelen");

    // Subpagina met lijsten en een callout
    const planText = await text(fay, byTitle("Planning (Opdrachten)").id);
    expect(planText).toContain("challenges bij lokale clubs?");
    expect(planText).toContain("💡 Onderdelen het hele jaar door");

    // Afbeelding is gedownload en hoort bij de pagina
    const [img] = await db.select().from(files).where(eq(files.pageId, root));
    expect(img).toMatchObject({ contentType: "image/png", size: 7 });

    // Vindbaar met zoeken, en vastgelegd in het inzagelog
    expect((await searchPages(fay, "Teamlead")).map((h) => h.id)).toContain(root);
    const logs = await db.select().from(auditLog).where(and(eq(auditLog.action, "notion.import"), eq(auditLog.actorId, admin.id)));
    expect(logs.length).toBeGreaterThan(0);
  });

  it("meldt een verkeerd token meteen, nog voordat er een taak start (issue #6)", async () => {
    const fixture = makeNotionFixture({ fayEmail: fay.email, nikitaEmail: nikita.email });
    const space = await sharedWithFay();
    const before = (await db.select().from(importJobs)).length;
    await expect(
      startNotionImport(admin, { token: "fout", source: IDS.root, targetSpaceId: space }, { fetchImpl: fixture.fetchImpl, minIntervalMs: 0 }),
    ).rejects.toThrow(/token/);
    expect((await db.select().from(importJobs)).length).toBe(before);
  });
});

describe("Notion-database omzetten", () => {
  it("neemt de getalnotatie euro en procent over", async () => {
    const { mapDatabase } = await import("@/lib/notion/convert");
    const m = mapDatabase(
      { properties: { Naam: { type: "title" }, Kosten: { type: "number", number: { format: "euro" } }, Kans: { type: "number", number: { format: "percent" } }, Bereik: { type: "number", number: { format: "number_with_commas" } } } },
      { skip: () => {} },
    );
    const fmt = Object.fromEntries(m.schema.properties.map((p) => [p.name, p.numberFormat]));
    expect(fmt).toEqual({ Kosten: "euro", Kans: "percent", Bereik: undefined });
  });
});
