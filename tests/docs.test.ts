import { beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { pagePresence, pages } from "@/db/schema";
import { AccessError, createPage, getSidebar, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { applyDocUpdate, loadDoc, pullDoc } from "@/lib/docs";
import { saveUpload, readUpload } from "@/lib/files";
import { searchPages, toPrefixQuery } from "@/lib/search";
import { extractText, FRAGMENT, fromBase64, toBase64 } from "@/lib/yjs-text";

/** Bouwt een document zoals BlockNote dat doet: blockGroup > blockContainer > paragraph > tekst. */
function docWith(...paragraphs: string[]) {
  const doc = new Y.Doc();
  const group = new Y.XmlElement("blockGroup");
  doc.getXmlFragment(FRAGMENT).insert(0, [group]);
  for (const text of paragraphs) addParagraph(group, text);
  return doc;
}
function addParagraph(group: Y.XmlElement, text: string) {
  const container = new Y.XmlElement("blockContainer");
  const para = new Y.XmlElement("paragraph");
  para.insert(0, [new Y.XmlText(text)]);
  container.insert(0, [para]);
  group.insert(group.length, [container]);
}

const stamp = Date.now();
let fay: CurrentUser, nikita: CurrentUser;
const cu = (u: CurrentUser) => ({ id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email });

beforeAll(async () => {
  fay = cu(await upsertUserFromLogin({ entraOid: `d-fay-${stamp}`, email: `d-fay-${stamp}@test.local`, name: "Fay" }));
  nikita = cu(await upsertUserFromLogin({ entraOid: `d-nikita-${stamp}`, email: `d-nikita-${stamp}@test.local`, name: "Nikita" }));
});

async function newPrivatePage(user: CurrentUser, title: string) {
  const spaceId = (await getSidebar(user)).privateSpace!.space.id;
  return createPage(user, { spaceId, title });
}

describe("extractText", () => {
  it("zet elk blok op een eigen regel", () => {
    expect(extractText(docWith("Draaidag 17 september", "Trampoline-onderhoud"))).toBe("Draaidag 17 september\nTrampoline-onderhoud");
  });

  it("neemt het label van een @-verwijzing mee", () => {
    const doc = docWith("Zie");
    const para = (doc.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement).get(0) as Y.XmlElement;
    const text = (para.get(0) as Y.XmlElement).get(0) as Y.XmlText;
    const mention = new Y.XmlElement("mention");
    mention.setAttribute("label", "Social Media Hub");
    text.insertEmbed(text.length, mention);
    expect(extractText(doc)).toContain("Social Media Hub");
  });
});

describe("toPrefixQuery", () => {
  it("maakt veilige voorvoegsel-zoekvragen", () => {
    expect(toPrefixQuery("draai dag")).toBe("draai:* & dag:*");
    expect(toPrefixQuery("  ':*&|!() ")).toBeNull();
  });
});

describe("opslaan en samenvoegen", () => {
  it("voegt wijzigingen van twee mensen samen in plaats van te overschrijven", async () => {
    const page = await newPrivatePage(fay, "Samen schrijven");
    await sharePage(fay, page.id, nikita.id, "edit");

    // Beide beginnen met hetzelfde (lege) document en schrijven tegelijk iets.
    const a = docWith("Tekst van Fay");
    const b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    await applyDocUpdate(fay, page.id, toBase64(Y.encodeStateAsUpdate(a)));

    const group = b.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement;
    addParagraph(group, "Tekst van Nikita");
    await applyDocUpdate(nikita, page.id, toBase64(Y.encodeStateAsUpdate(b)));

    const stored = new Y.Doc();
    Y.applyUpdate(stored, fromBase64((await loadDoc(fay, page.id))!));
    expect(extractText(stored)).toBe("Tekst van Fay\nTekst van Nikita");

    const [row] = await db.select({ searchText: pages.searchText }).from(pages).where(eq(pages.id, page.id));
    expect(row.searchText).toContain("Tekst van Nikita");
  });

  it("weigert opslaan met alleen leesrechten", async () => {
    const page = await newPrivatePage(fay, "Alleen lezen");
    await sharePage(fay, page.id, nikita.id, "read");
    await expect(applyDocUpdate(nikita, page.id, toBase64(Y.encodeStateAsUpdate(docWith("Hack"))))).rejects.toBeInstanceOf(AccessError);
  });

  it("geeft bij ophalen alleen wat nieuw is, en meldt wie er nog meer is", async () => {
    const page = await newPrivatePage(fay, "Ophalen");
    await sharePage(fay, page.id, nikita.id, "edit");
    const a = docWith("Eerste regel");
    await applyDocUpdate(fay, page.id, toBase64(Y.encodeStateAsUpdate(a)));

    await pullDoc(fay, page.id, toBase64(Y.encodeStateVector(a)), true);
    const nothingNew = await pullDoc(fay, page.id, toBase64(Y.encodeStateVector(a)), true);
    expect(nothingNew.update).toBeNull();

    const forNikita = await pullDoc(nikita, page.id, null, false);
    expect(forNikita.update).not.toBeNull();
    expect(forNikita.others).toEqual([{ name: "Fay", editing: true }]);
    // Ook zonder documentwijziging moeten de aanwezigheid en de bewerkstatus kloppen.
    const vector = toBase64(Y.encodeStateVector(a));
    const fayZiet = await pullDoc(fay, page.id, vector, false, forNikita.updatedAt);
    expect(fayZiet).toEqual({ update: null, others: [{ name: "Nikita", editing: false }], updatedAt: forNikita.updatedAt });
    expect((await pullDoc(nikita, page.id, vector, false, fayZiet.updatedAt)).others).toEqual([{ name: "Fay", editing: false }]);
    await db.update(pagePresence).set({ seenAt: sql`now() - interval '30 seconds'` }).where(eq(pagePresence.pageId, page.id));
    expect((await pullDoc(nikita, page.id, vector, false, fayZiet.updatedAt)).others).toEqual([]);
    expect((await pullDoc(fay, page.id, vector, false, fayZiet.updatedAt)).others).toEqual([{ name: "Nikita", editing: false }]);
  });

  it("geeft ook door wat een ander alleen weghaalde", async () => {
    // Weghalen maakt geen nieuwe tekens, dus de statusvector blijft gelijk; toch moet het bij de ander aankomen.
    const page = await newPrivatePage(fay, "Weghalen");
    await sharePage(fay, page.id, nikita.id, "edit");
    const a = docWith("Blijft staan", "Gaat weg");
    await applyDocUpdate(fay, page.id, toBase64(Y.encodeStateAsUpdate(a)));

    const b = new Y.Doc();
    const first = await pullDoc(nikita, page.id, null, true);
    Y.applyUpdate(b, fromBase64(first.update!));
    const seen = (await pullDoc(nikita, page.id, toBase64(Y.encodeStateVector(b)), true, first.updatedAt)).updatedAt;

    const before = Y.encodeStateVector(a);
    const group = a.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement;
    group.delete(1, 1);
    await applyDocUpdate(fay, page.id, toBase64(Y.encodeStateAsUpdate(a, before)));

    // Bewaard, ook al kwam er niets bij (#34).
    const stored = new Y.Doc();
    Y.applyUpdate(stored, fromBase64((await loadDoc(fay, page.id))!));
    expect(extractText(stored)).toBe("Blijft staan");

    const res = await pullDoc(nikita, page.id, toBase64(Y.encodeStateVector(b)), true, seen);
    expect(res.update).not.toBeNull();
    Y.applyUpdate(b, fromBase64(res.update!));
    expect(extractText(b)).toBe("Blijft staan");
  });

  it("haalt gewiste tekst ook weg uit een eerder opgehaalde notitie zonder bekende versie", async () => {
    const page = await newPrivatePage(fay, "Eerder geopend");
    await sharePage(fay, page.id, nikita.id, "edit");
    const a = docWith("Actueel", "Oud");
    await applyDocUpdate(fay, page.id, toBase64(Y.encodeStateAsUpdate(a)));
    const b = new Y.Doc();
    Y.applyUpdate(b, fromBase64((await loadDoc(nikita, page.id))!));
    const sv = toBase64(Y.encodeStateVector(b));
    (a.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement).delete(1, 1);
    await applyDocUpdate(fay, page.id, toBase64(Y.encodeStateAsUpdate(a)));
    expect(toBase64(Y.encodeStateVector(a))).toBe(sv);

    const fromCache = await pullDoc(nikita, page.id, sv, false, null);
    expect(fromCache.update).not.toBeNull();

    // Ook na een eigen opslag kan de browser alle toevoegingen hebben en toch een verwijdering missen.
    const c = new Y.Doc();
    Y.applyUpdate(c, Y.encodeStateAsUpdate(b));
    addParagraph(c.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement, "Nieuw");
    await applyDocUpdate(nikita, page.id, toBase64(Y.encodeStateAsUpdate(c)));
    const res = await pullDoc(nikita, page.id, toBase64(Y.encodeStateVector(c)), true, null);
    expect(res.update).not.toBeNull();
    Y.applyUpdate(c, fromBase64(res.update!));
    expect(extractText(c)).toBe("Actueel\nNieuw");
    expect((await pullDoc(nikita, page.id, toBase64(Y.encodeStateVector(c)), true, res.updatedAt)).update).toBeNull();
  });

  it.each(["toevoegen", "wissen"])("bewaart %s als na heropenen de eerdere opslag later aankomt", async (actie) => {
    const page = await newPrivatePage(fay, "Vertraagd");
    const a = docWith("abc");
    await applyDocUpdate(fay, page.id, toBase64(Y.encodeStateAsUpdate(a)));
    const lineOf = (d: Y.Doc) => {
      const group = d.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement;
      const container = group.get(0) as Y.XmlElement;
      const paragraph = container.get(0) as Y.XmlElement;
      return paragraph.get(0) as Y.XmlText;
    };
    const before = Y.encodeStateVector(a);
    lineOf(a).insert(3, "d");
    const first = Y.encodeStateAsUpdate(a, before);
    const b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const line = lineOf(b);
    if (actie === "toevoegen") line.insert(4, "e");
    else line.delete(3, 1);
    const second = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
    await applyDocUpdate(fay, page.id, toBase64(second));
    await applyDocUpdate(fay, page.id, toBase64(first));
    const stored = new Y.Doc();
    Y.applyUpdate(stored, fromBase64((await loadDoc(fay, page.id))!));
    expect(extractText(stored)).toBe(actie === "toevoegen" ? "abcde" : "abc");
  });
});

describe("zoeken (R70)", () => {
  it("vindt pagina's op inhoud en op een deel van een woord", async () => {
    const page = await newPrivatePage(fay, "Planning");
    await applyDocUpdate(fay, page.id, toBase64(Y.encodeStateAsUpdate(docWith(`Halloween-campagne met pompoenen ${stamp}`))));
    const hits = await searchPages(fay, "pompoen");
    expect(hits.map((h) => h.id)).toContain(page.id);
    expect(hits.find((h) => h.id === page.id)?.snippet).toContain("<b>");
  });

  it("toont geen privé-pagina's van een ander, wel wat gedeeld is", async () => {
    const geheim = await newPrivatePage(fay, `Geheimplan${stamp}`);
    expect((await searchPages(nikita, `Geheimplan${stamp}`)).map((h) => h.id)).not.toContain(geheim.id);
    await sharePage(fay, geheim.id, nikita.id, "read");
    const sub = await createPage(fay, { parentId: geheim.id, title: `Subplan${stamp}` });
    expect((await searchPages(nikita, `Subplan${stamp}`)).map((h) => h.id)).toContain(sub.id);
  });

  it("escapet tekst uit pagina's in het fragment", async () => {
    const page = await newPrivatePage(fay, "Escape");
    await applyDocUpdate(fay, page.id, toBase64(Y.encodeStateAsUpdate(docWith(`<script>alert(1)</script> zoekwoord${stamp}`))));
    const [hit] = await searchPages(fay, `zoekwoord${stamp}`);
    expect(hit.snippet).not.toContain("<script>");
  });
});

describe("bestanden (R25)", () => {
  it("laat alleen wie de pagina mag zien het bestand downloaden", async () => {
    const page = await newPrivatePage(fay, "Moodboard");
    const file = new File([new Uint8Array([137, 80, 78, 71])], "foto.png", { type: "image/png" });
    const { id } = await saveUpload(fay, page.id, file);

    const ok = await readUpload(fay, id);
    expect(ok.inline).toBe(true);
    expect(ok.data.byteLength).toBe(4);
    await expect(readUpload(nikita, id)).rejects.toBeInstanceOf(AccessError);
  });

  it("biedt SVG en HTML alleen als download aan", async () => {
    const page = await newPrivatePage(fay, "Bestanden");
    const svg = new File(["<svg onload='alert(1)'/>"], "x.svg", { type: "image/svg+xml" });
    const { id } = await saveUpload(fay, page.id, svg);
    expect((await readUpload(fay, id)).inline).toBe(false);
  });
});
