import { beforeAll, describe, expect, it } from "vitest";
import { AccessError, sharePage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addNote } from "@/lib/notes";
import { openNote } from "@/lib/docs";
import { readContent, writeContent } from "@/lib/api/content";
import { getPageLinks, linkPages, unlinkPages } from "@/lib/page-links";

/** #37: notities, taken en pagina's aan elkaar koppelen. */
describe("koppelingen", () => {
  let noa: CurrentUser;
  let sam: CurrentUser;
  beforeAll(async () => {
    const stamp = Date.now();
    const u = await upsertUserFromLogin({ entraOid: null, email: `kop-noa-${stamp}@test.local`, name: "Noa" });
    const s = await upsertUserFromLogin({ entraOid: null, email: `kop-sam-${stamp}@test.local`, name: "Sam" });
    noa = { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
    sam = { id: s.id, isAdmin: s.isAdmin, active: s.active, name: s.name, email: s.email };
  });

  it("koppelt in beide richtingen en ontkoppelt weer", async () => {
    const a = await addNote(noa, { title: "Briefing campagne", markdown: "Eerste regel" });
    const b = await addNote(noa, { title: "Moodboard maken", deadline: "2030-05-01" });

    expect(await linkPages(noa, a.id, b.id)).toMatchObject({ ok: true, already: false });
    expect(await linkPages(noa, a.id, b.id)).toMatchObject({ already: true });

    expect(await getPageLinks(noa, a.id)).toEqual([expect.objectContaining({ id: b.id, title: "Moodboard maken", direction: "uit", kind: "row" })]);
    expect(await getPageLinks(noa, b.id)).toEqual([expect.objectContaining({ id: a.id, direction: "in" })]);

    // De bestaande tekst blijft staan; de verwijzing komt eronder, als live chip (een taak).
    const blocks = (await readContent(noa, a.id, "blocks")).blocks as { content?: { type: string; props?: Record<string, string> }[] }[];
    expect(JSON.stringify(blocks)).toContain("Eerste regel");
    expect(blocks.flatMap((x) => x.content ?? []).find((c) => c.type === "mention")?.props).toMatchObject({ kind: "task", targetId: b.id });

    // Ook terugverwijzen: dan zijn ze "beide".
    await linkPages(noa, b.id, a.id);
    expect((await getPageLinks(noa, a.id))[0].direction).toBe("beide");

    const r = await unlinkPages(noa, a.id, b.id);
    expect(r.removed).toBe(2);
    expect(await getPageLinks(noa, a.id)).toEqual([]);
    expect(await getPageLinks(noa, b.id)).toEqual([]);
    const after = await readContent(noa, a.id, "markdown");
    expect(after.markdown).toContain("Eerste regel");
  });

  it("een verwijzing die je zelf typt telt ook", async () => {
    const a = await addNote(noa, { title: "Notulen" });
    const b = await addNote(noa, { title: "Actiepunt" });
    await writeContent(noa, a.id, { blocks: [{ type: "paragraph", content: ["Zie ", { type: "mention", props: { kind: "page", targetId: b.id, label: "Actiepunt" } }] }], mode: "append" });
    expect((await getPageLinks(noa, b.id)).map((l) => l.id)).toEqual([a.id]);
  });

  it("laat niets zien of koppelen wat je niet kunt openen", async () => {
    const mine = await addNote(noa, { title: "Privé" });
    const theirs = await addNote(sam, { title: "Van Sam" });
    await expect(linkPages(sam, theirs.id, mine.id)).rejects.toThrow();
    await expect(getPageLinks(sam, mine.id)).rejects.toThrow();
    await expect(linkPages(noa, mine.id, mine.id)).rejects.toThrow();
  });

  it("stuurt alleen bij openen de actuele, toegankelijke koppelingen mee", async () => {
    const a = await addNote(noa, { title: "Gedeelde notulen" });
    const b = await addNote(noa, { title: "Eigen planning" });
    await linkPages(noa, b.id, a.id);
    expect(await openNote(noa, a.id)).not.toHaveProperty("links");
    const note = await openNote(noa, a.id, true);
    expect(note.links).toEqual([expect.objectContaining({ id: b.id, direction: "in" })]);
    await expect(openNote(sam, a.id, true)).rejects.toBeInstanceOf(AccessError);
    await sharePage(noa, a.id, sam.id, "read");
    expect(await openNote(sam, a.id, true)).toMatchObject({ editable: false, links: [] });
    await sharePage(noa, b.id, sam.id, "read");
    expect((await openNote(sam, a.id, true)).links).toEqual(note.links);
    await unlinkPages(noa, b.id, a.id);
    expect((await openNote(sam, a.id, true)).links).toEqual([]);
  });
});
