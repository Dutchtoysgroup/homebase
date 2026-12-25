import { beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { files, pages } from "@/db/schema";
import {
  AccessError,
  createPage,
  getSidebar,
  pageMenuInfo,
  sharePage,
  toggleFavorite,
  upsertUserFromLogin,
  type CurrentUser,
} from "@/lib/access";
import { createDatabase, createRow } from "@/lib/databases";
import { applyDocUpdate, loadDoc } from "@/lib/docs";
import { copyTitle, duplicatePage } from "@/lib/duplicate";
import { purgeExpiredTrash, readUpload, saveUpload } from "@/lib/files";
import { remapDoc, remapJson, remapString } from "@/lib/id-remap";
import { FRAGMENT, fromBase64, toBase64 } from "@/lib/yjs-text";

const stamp = Date.now();
let fay: CurrentUser, nikita: CurrentUser, sam: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  fay = cu(await upsertUserFromLogin({ entraOid: `dup-fay-${stamp}`, email: `dup-fay-${stamp}@test.local`, name: "Fay" }));
  nikita = cu(await upsertUserFromLogin({ entraOid: `dup-nikita-${stamp}`, email: `dup-nikita-${stamp}@test.local`, name: "Nikita" }));
  sam = cu(await upsertUserFromLogin({ entraOid: `dup-sam-${stamp}`, email: `dup-sam-${stamp}@test.local`, name: "Sam" }));
});

const privateSpaceId = async (u: CurrentUser) => (await getSidebar(u)).privateSpace!.space.id;

/** Document met een database-blok en een afbeelding, zoals BlockNote ze opslaat. */
function docWithBlocks(databaseId: string, fileUrl: string) {
  const doc = new Y.Doc();
  const group = new Y.XmlElement("blockGroup");
  doc.getXmlFragment(FRAGMENT).insert(0, [group]);
  const block = (name: string, attrs: Record<string, string>) => {
    const container = new Y.XmlElement("blockContainer");
    const el = new Y.XmlElement(name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    container.insert(0, [el]);
    group.insert(group.length, [container]);
  };
  block("database", { databaseId, viewId: "" });
  block("image", { url: fileUrl, name: "foto.png" });
  return doc;
}

function attrsOf(b64: string) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, fromBase64(b64));
  const out: Record<string, string>[] = [];
  const walk = (n: Y.XmlElement | Y.XmlFragment) => {
    if (n instanceof Y.XmlElement && n.nodeName !== "blockGroup" && n.nodeName !== "blockContainer") out.push(n.getAttributes() as Record<string, string>);
    for (const c of n.toArray()) if (c instanceof Y.XmlElement) walk(c);
  };
  walk(doc.getXmlFragment(FRAGMENT));
  return out;
}

describe("id's omzetten (dupliceren)", () => {
  const a = "11111111-1111-4111-8111-111111111111";
  const b = "22222222-2222-4222-8222-222222222222";
  const map = new Map([[a, b]]);

  it("vervangt bekende uuid's in tekst en JSON en laat de rest staan", () => {
    expect(remapString(`/api/files/${a.toUpperCase()}?x`, map)).toBe(`/api/files/${b}?x`);
    const other = "33333333-3333-4333-8333-333333333333";
    expect(remapJson({ relation: { databaseId: a }, rows: [a, other], n: 3 }, map)).toEqual({ relation: { databaseId: b }, rows: [b, other], n: 3 });
    expect(remapJson(null, map)).toBeNull();
  });

  it("past attributen in het document aan, ook van verwijzingen midden in tekst", () => {
    const doc = docWithBlocks(a, `/api/files/${a}`);
    const text = new Y.XmlText("Zie ");
    const mention = new Y.XmlElement("mention");
    mention.setAttribute("targetId", a);
    mention.setAttribute("kind", "page");
    doc.getXmlFragment(FRAGMENT).insert(1, [text]);
    text.insertEmbed(4, mention);
    expect(remapDoc(doc, map)).toBe(3);
    expect(mention.getAttribute("targetId")).toBe(b);
  });

  it("noemt de kopie naar het origineel", () => {
    expect(copyTitle("Plan")).toBe("Plan (kopie)");
    expect(copyTitle("  ")).toBe("");
  });
});

describe("pagina dupliceren", () => {
  it("kopieert subpagina's, databases met rijen, inhoud en bestanden, en laat het origineel staan", async () => {
    const spaceId = await privateSpaceId(fay);
    const plan = await createPage(fay, { spaceId, title: "Campagne" });
    const after = await createPage(fay, { spaceId, title: "Daarna" });
    const sub = await createPage(fay, { parentId: plan.id, title: "Draaiboek" });
    const database = await createDatabase(fay, { parentId: plan.id }, { title: "Shots" });
    const row = await createRow(fay, database.id, { title: "Openingsshot" });
    // Relatie van de database naar zichzelf: in de kopie moet hij naar de gekopieerde database en rij wijzen.
    await db.update(pages).set({ props: { rel: [row.id] } }).where(eq(pages.id, row.id));
    const upload = await saveUpload(fay, plan.id, new File([Buffer.from("png")], "foto.png", { type: "image/png" }));
    await applyDocUpdate(fay, plan.id, toBase64(Y.encodeStateAsUpdate(docWithBlocks(database.id, upload.url))));
    await toggleFavorite(fay, plan.id);

    const copy = await duplicatePage(fay, plan.id);
    expect(copy.title).toBe("Campagne (kopie)");
    expect(copy.count).toBe(4);
    expect(copy.parentId).toBeNull();
    expect(copy.inPrivateSpace).toBe(false);

    // Direct onder het origineel, vóór de volgende pagina.
    const [orig, cp, next] = await Promise.all(
      [plan.id, copy.id, after.id].map(async (id) => (await db.select().from(pages).where(eq(pages.id, id)))[0]),
    );
    expect(cp.spaceId).toBe(orig.spaceId);
    expect(cp.position).toBeGreaterThan(orig.position);
    expect(cp.position).toBeLessThan(next.position);
    expect(cp.createdBy).toBe(fay.id);

    const kids = await db.select().from(pages).where(and(eq(pages.parentId, copy.id), isNull(pages.deletedAt)));
    expect(kids.map((k) => k.title).sort()).toEqual(["Draaiboek", "Shots"]);
    expect(kids.some((k) => k.id === sub.id || k.id === database.id)).toBe(false);
    const dbCopy = kids.find((k) => k.kind === "database")!;
    const [rowCopy] = await db.select().from(pages).where(eq(pages.parentId, dbCopy.id));
    expect(rowCopy.title).toBe("Openingsshot");
    expect(rowCopy.props).toEqual({ rel: [rowCopy.id] });

    // Het document wijst naar de gekopieerde database en een eigen bestandsregel.
    const attrs = attrsOf((await loadDoc(fay, copy.id))!);
    expect(attrs[0].databaseId).toBe(dbCopy.id);
    const fileId = attrs[1].url.split("/").pop()!;
    expect(fileId).not.toBe(upload.id);
    const [fileCopy] = await db.select().from(files).where(eq(files.id, fileId));
    expect(fileCopy.pageId).toBe(copy.id);
    expect((await readUpload(fay, fileId)).data.toString()).toBe("png");

    // Origineel onveranderd; favoriet gaat niet mee.
    expect(attrsOf((await loadDoc(fay, plan.id))!)[0].databaseId).toBe(database.id);
    expect((await pageMenuInfo(fay, copy.id)).isFavorite).toBe(false);

    // Wordt het origineel na 30 dagen definitief opgeruimd, dan blijft het bestand van de kopie bestaan.
    await db.update(pages).set({ deletedAt: new Date(Date.now() - 31 * 86_400_000), deletedBy: fay.id }).where(eq(pages.id, plan.id));
    await db.update(pages).set({ deletedAt: new Date(Date.now() - 31 * 86_400_000), deletedBy: fay.id }).where(eq(pages.parentId, plan.id));
    await db.update(pages).set({ deletedAt: new Date(Date.now() - 31 * 86_400_000), deletedBy: fay.id }).where(eq(pages.parentId, database.id));
    await purgeExpiredTrash();
    expect(await db.select().from(pages).where(eq(pages.id, plan.id))).toHaveLength(0);
    expect((await readUpload(fay, fileId)).data.toString()).toBe("png");
  });

  it("zet de kopie in je privé-ruimte als je bij het origineel niets mag maken", async () => {
    const plan = await createPage(fay, { spaceId: await privateSpaceId(fay), title: "Handboek" });
    await createPage(fay, { parentId: plan.id, title: "Hoofdstuk 1" });
    await sharePage(fay, plan.id, nikita.id, "read");

    const copy = await duplicatePage(nikita, plan.id);
    expect(copy.spaceId).toBe(await privateSpaceId(nikita));
    expect(copy.inPrivateSpace).toBe(true);
    expect(copy.parentId).toBeNull();
    const kids = await db.select({ title: pages.title, spaceId: pages.spaceId }).from(pages).where(eq(pages.parentId, copy.id));
    expect(kids).toEqual([{ title: "Hoofdstuk 1", spaceId: copy.spaceId }]);
  });

  it("weigert zonder leesrecht, voor losse rijen en voor pagina's in de prullenbak", async () => {
    const spaceId = await privateSpaceId(fay);
    const plan = await createPage(fay, { spaceId, title: "Geheim" });
    await expect(duplicatePage(sam, plan.id)).rejects.toBeInstanceOf(AccessError);

    const database = await createDatabase(fay, { spaceId }, { title: "Lijst" });
    const row = await createRow(fay, database.id, { title: "Rij" });
    await expect(duplicatePage(fay, row.id)).rejects.toThrow(/item/i);

    await db.update(pages).set({ deletedAt: new Date(), deletedBy: fay.id }).where(eq(pages.id, plan.id));
    await expect(duplicatePage(fay, plan.id)).rejects.toThrow(/prullenbak/);
  });
});

describe("paginamenu", () => {
  it("toont alleen wat je mag, met wie het laatst bewerkte", async () => {
    const plan = await createPage(fay, { spaceId: await privateSpaceId(fay), title: "Menu" });
    const own = await pageMenuInfo(fay, plan.id);
    expect(own).toMatchObject({ canEdit: true, canManage: true, canDuplicate: true, isFavorite: false, updatedBy: "Fay" });

    await sharePage(fay, plan.id, nikita.id, "read");
    expect(await pageMenuInfo(nikita, plan.id)).toMatchObject({ level: "read", canEdit: false, canManage: false, canDuplicate: true });

    await sharePage(fay, plan.id, nikita.id, "edit");
    expect(await pageMenuInfo(nikita, plan.id)).toMatchObject({ canEdit: true, canManage: false });

    await expect(pageMenuInfo(sam, plan.id)).rejects.toBeInstanceOf(AccessError);
  });
});
