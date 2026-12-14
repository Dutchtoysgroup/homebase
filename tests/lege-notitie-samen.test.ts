import { beforeAll, describe, expect, it } from "vitest";
import { Fragment, Slice } from "prosemirror-model";
import { initProseMirrorDoc, updateYFragment } from "y-prosemirror";
import * as Y from "yjs";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addNote } from "@/lib/notes";
import { runTool } from "@/lib/api/tools";
import { editor, writeContent } from "@/lib/api/content";
import { applyDocUpdate, openNote } from "@/lib/docs";
import { emptyDocSeed, extractText, FRAGMENT, fromBase64, seedEmptyDoc, seedNewLines, toBase64 } from "@/lib/yjs-text";

/**
 * Bug: openden twee mensen tegelijk een lege gedeelde notitie, dan maakte elke editor zijn eigen eerste regel. Dat
 * gaf twee blokgroepen in één document, en bij het samenvoegen dubbele tekst en teruggekomen weggehaalde tekst.
 * Nu begint elk leeg document met dezelfde vaste beginstand, in elke browser en op de server.
 */

/** Wat een editor doet: leeg document openen, beginstand zetten en in de eerste regel typen. */
function typeInEmpty(state: Uint8Array | null, text: string) {
  const doc = new Y.Doc();
  if (state) Y.applyUpdate(doc, state);
  const before = Y.encodeStateVector(doc);
  seedEmptyDoc(doc);
  const group = doc.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement;
  const paragraph = (group.get(0) as Y.XmlElement).get(0) as Y.XmlElement;
  doc.transact(() => {
    if (!paragraph.length) paragraph.insert(0, [new Y.XmlText()]);
    (paragraph.get(0) as Y.XmlText).insert(0, text);
  });
  return { doc, update: Y.encodeStateAsUpdate(doc, before) };
}

describe("lege notitie samen bewerken", () => {
  const stamp = Date.now();
  let ann: CurrentUser, liv: CurrentUser;
  const cu = async (name: string): Promise<CurrentUser> => {
    const u = await upsertUserFromLogin({ entraOid: null, email: `leeg-${name}-${stamp}@test.local`, name });
    return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
  };
  beforeAll(async () => {
    [ann, liv] = await Promise.all([cu("Ann"), cu("Liv")]);
  });

  it("de beginstand is overal precies dezelfde wijziging", () => {
    expect(toBase64(emptyDocSeed())).toBe(toBase64(emptyDocSeed()));
    const a = typeInEmpty(null, "Van A");
    const b = typeInEmpty(null, "Van B");
    Y.applyUpdate(a.doc, b.update);
    Y.applyUpdate(b.doc, a.update);
    for (const d of [a.doc, b.doc]) {
      expect(d.getXmlFragment(FRAGMENT).length).toBe(1);
      const text = extractText(d);
      expect(text.match(/Van A/g)?.length).toBe(1);
      expect(text.match(/Van B/g)?.length).toBe(1);
    }
    expect(extractText(a.doc)).toBe(extractText(b.doc));
    // Een document met inhoud blijft onaangeroerd.
    expect(seedEmptyDoc(a.doc)).toBe(false);
  });

  it.each(["eerste", "volgende"])("verdubbelt geen tekst bij verder typen op dezelfde %s lege regel", async (regel) => {
    const schema = (await editor()).editor.pmSchema;
    const open = (id: number) => {
      const doc = new Y.Doc();
      doc.clientID = id; // Maak de volgorde van de gelijktijdige invoer voorspelbaar.
      seedEmptyDoc(doc);
      seedNewLines(doc);
      return doc;
    };
    const type = (doc: Y.Doc, value: string) => {
      const fragment = doc.getXmlFragment(FRAGMENT);
      const { doc: pm, meta } = initProseMirrorDoc(fragment, schema);
      const end = pm.content.size - 3; // einde van de laatste alinea binnen blockGroup en blockContainer
      const next = pm.replace(end, end, new Slice(Fragment.from(schema.text(value)), 0, 0));
      updateYFragment(doc, fragment, next, meta);
    };
    const a = open(1), b = open(2);
    const sync = () => {
      const [left, right] = [Y.encodeStateAsUpdate(a), Y.encodeStateAsUpdate(b)];
      Y.applyUpdate(a, right);
      Y.applyUpdate(b, left);
    };
    if (regel === "volgende") {
      const group = a.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement;
      const block = new Y.XmlElement("blockContainer");
      block.setAttribute("id", "regel2");
      block.push([new Y.XmlElement("paragraph")]);
      group.push([block]);
      sync();
      // Alleen de maker voegt de gedeelde tekstknoop toe.
      expect(Y.encodeStateVector(a)).toEqual(Y.encodeStateVector(b));
    }
    type(a, "AAA");
    type(b, "BBB");
    sync();
    // Yjs zelf laat nu nog de juiste tekst zien. Pas bij terugschrijven vanuit ProseMirror ging het mis.
    expect(extractText(a)).toBe("AAABBB");
    type(a, "x");
    type(b, "y");
    sync();
    for (const doc of [a, b]) expect(extractText(doc)).toBe("AAABBBxy");
  });

  it("geeft twee bewerkers dezelfde tekstknoop op een oude lege regel, ook als ze tegelijk openen", async () => {
    const { id } = await addNote(ann, { title: "Oude gedeelde notitie" });
    const old = typeInEmpty(null, "Blijft staan").doc;
    const group = old.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement;
    const block = new Y.XmlElement("blockContainer");
    block.setAttribute("id", "oude-regel");
    block.push([new Y.XmlElement("paragraph")]);
    group.push([block]); // lege alinea zoals die zonder seedNewLines werd opgeslagen
    await applyDocUpdate(ann, id, toBase64(Y.encodeStateAsUpdate(old)));
    const before = await openNote(ann, id);
    await runTool(ann, "share_page", { pageId: id, person: liv.id, level: "read" });
    expect((await openNote(liv, id, false, true)).state).toBe(before.state);
    await runTool(ann, "share_page", { pageId: id, person: liv.id, level: "edit" });
    const [a, b] = await Promise.all([openNote(ann, id, false, true), openNote(liv, id, false, true)]);
    expect(a.state).not.toBe(before.state);
    expect(b.state).toBe(a.state);
    expect((await openNote(ann, id, false, true)).state).toBe(a.state);
    expect(a.updatedAt).toBe(before.updatedAt);
    const stored = new Y.Doc();
    Y.applyUpdate(stored, fromBase64(a.state!));
    expect(extractText(stored)).toBe("Blijft staan");
    const second = (stored.getXmlFragment(FRAGMENT).get(0) as Y.XmlElement).get(1) as Y.XmlElement;
    expect((second.get(0) as Y.XmlElement).get(0)).toBeInstanceOf(Y.XmlText);
  });

  it("twee mensen typen tegelijk in een lege gedeelde notitie: één blokgroep, geen dubbele tekst", async () => {
    const noteId = (await addNote(ann, { title: `Samen ${stamp}` })).id;
    await runTool(ann, "share_page", { pageId: noteId, person: liv.id, level: "edit" });
    // Allebei openen ze hem terwijl hij nog leeg is.
    const [sa, sl] = await Promise.all([openNote(ann, noteId), openNote(liv, noteId)]);
    expect(sa.state).toBeNull();
    expect(sl.state).toBeNull();
    const a = typeInEmpty(null, "Van Ann");
    const l = typeInEmpty(null, "Van Liv");
    // De editor stuurt de beginstand mee met de eerste keer opslaan.
    await applyDocUpdate(ann, noteId, toBase64(Y.mergeUpdates([emptyDocSeed(), a.update])));
    await applyDocUpdate(liv, noteId, toBase64(Y.mergeUpdates([emptyDocSeed(), l.update])));

    const stored = new Y.Doc();
    Y.applyUpdate(stored, Uint8Array.from(Buffer.from((await openNote(ann, noteId)).state!, "base64")));
    expect(stored.getXmlFragment(FRAGMENT).length).toBe(1);
    const text = extractText(stored);
    expect(text.match(/Van Ann/g)?.length).toBe(1);
    expect(text.match(/Van Liv/g)?.length).toBe(1);
  });

  it("de server vult een lege notitie terwijl iemand hem open heeft: geen tweede blokgroep", async () => {
    const noteId = (await addNote(ann, { title: `Server ${stamp}` })).id;
    await runTool(ann, "share_page", { pageId: noteId, person: liv.id, level: "edit" });
    // Liv heeft hem leeg open; intussen zet Ann er via de MCP tekst in.
    await writeContent(ann, noteId, { markdown: "Van de server", mode: "replace" });
    const l = typeInEmpty(null, "Van Liv");
    await applyDocUpdate(liv, noteId, toBase64(Y.mergeUpdates([emptyDocSeed(), l.update])));

    const stored = new Y.Doc();
    Y.applyUpdate(stored, Uint8Array.from(Buffer.from((await openNote(liv, noteId)).state!, "base64")));
    expect(stored.getXmlFragment(FRAGMENT).length).toBe(1);
    expect(extractText(stored).match(/Van de server/g)?.length).toBe(1);
  });
});
