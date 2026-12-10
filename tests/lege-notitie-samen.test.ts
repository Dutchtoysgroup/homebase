import { beforeAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addNote } from "@/lib/notes";
import { runTool } from "@/lib/api/tools";
import { writeContent } from "@/lib/api/content";
import { applyDocUpdate, openNote } from "@/lib/docs";
import { emptyDocSeed, extractText, FRAGMENT, seedEmptyDoc, toBase64 } from "@/lib/yjs-text";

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
