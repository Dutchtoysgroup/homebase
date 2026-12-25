import { beforeAll, describe, expect, it } from "vitest";
import { createPage, upsertUserFromLogin, type CurrentUser } from "@/lib/access";
import { addComment, editComment, listComments } from "@/lib/comments";
import { setSharedSpaceMember } from "@/lib/spaces";
import { createSharedSpace } from "./team-maken";
import { saveUpload } from "@/lib/files";
import { listNotifications } from "@/lib/notifications";
import { runTool } from "@/lib/api/tools";
import { pastedFiles, commentExcerpt, commentPlain, parseComment, toggleList, wrapSelection } from "@/lib/comment-format";

/** 4.5: opmaak en bijlagen in updates. */

describe("opmaak", () => {
  it("vet, cursief, code, links en lijsten", () => {
    const blocks = parseComment("**Let op**: *snel* `code` ~~weg~~ [Box](https://app.box.com/x)\n\n- een\n- twee\n1. eerst\n2. dan", ["Ann"]);
    expect(blocks.map((b) => b.t)).toEqual(["p", "ul", "ol"]);
    const p = blocks[0]!;
    expect(p.t === "p" && p.lines[0]!.map((n) => n.t)).toEqual(["b", "text", "i", "text", "code", "text", "s", "text", "link"]);
    expect(blocks[1]!.t === "ul" && blocks[1]!.items).toHaveLength(2);
    expect(blocks[2]!.t === "ol" && blocks[2]!.start).toBe(1);
  });

  it("geen gevaarlijke links, en losse links zonder leesteken aan het eind", () => {
    const [p] = parseComment("[klik](javascript:alert(1)) en https://exit.nl/a.");
    const nodes = p!.t === "p" ? p!.lines[0]! : [];
    expect(nodes.filter((n) => n.t === "link").map((n) => n.t === "link" && n.href)).toEqual(["https://exit.nl/a"]);
    expect(nodes.some((n) => n.t === "text" && n.v.includes("javascript:"))).toBe(true);
  });

  it("@namen, en geen cursief midden in een woord", () => {
    const [p] = parseComment("Hoi @Ann van Dijk, zie bestand_naam_v2", ["Ann van Dijk"]);
    const nodes = p!.t === "p" ? p!.lines[0]! : [];
    expect(nodes.find((n) => n.t === "mention")).toEqual({ t: "mention", name: "Ann van Dijk" });
    expect(nodes.some((n) => n.t === "i")).toBe(false);
  });

  it("platte tekst voor meldingen", () => {
    expect(commentPlain("**Klaar** met *alles*\n- a\n- b")).toBe("Klaar met alles\n• a\n• b");
    expect(commentExcerpt("", ["foto.png"])).toBe("📎 foto.png");
  });

  it("knoppen: vet aan en uit, opsomming aan en uit", () => {
    expect(wrapSelection("hallo wereld", 0, 5, "**")).toEqual({ value: "**hallo** wereld", start: 2, end: 7 });
    expect(wrapSelection("**hallo** wereld", 2, 7, "**").value).toBe("hallo wereld");
    expect(toggleList("a\nb", 0, 3).value).toBe("- a\n- b");
    expect(toggleList("- a\n- b", 0, 7).value).toBe("a\nb");
  });
});

const stamp = Date.now();
const cu = async (name: string): Promise<CurrentUser> => {
  const u = await upsertUserFromLogin({ entraOid: null, email: `opm-${name}-${stamp}@test.local`, name });
  return { id: u.id, isAdmin: u.isAdmin, active: u.active, name: u.name, email: u.email };
};
let ann: CurrentUser, cas: CurrentUser, page: string, other: string;
const png = () => new File([Buffer.from("png")], "screenshot.png", { type: "image/png" });

beforeAll(async () => {
  [ann, cas] = await Promise.all([cu("Ann"), cu("Cas")]);
  const team = (await createSharedSpace(ann, `Opmaak ${stamp}`)).id;
  await setSharedSpaceMember(ann, team, cas.id, "comment");
  page = (await createPage(ann, { spaceId: team, title: "Campagne" })).id;
  other = (await createPage(ann, { spaceId: team, title: "Anders" })).id;
});

describe("bijlagen", () => {
  it("met 'Kan reageren' mag je een bijlage bij een update uploaden, niet in de pagina", async () => {
    await expect(saveUpload(cas, page, png())).rejects.toThrow();
    const up = await saveUpload(cas, page, png(), { forComment: true });
    const c = await addComment(cas, page, { body: "", attachments: [`${up.id}/screenshot.png`, "https://app.box.com/s/abc"] });
    const { threads } = await listComments(ann, page);
    const mine = threads.find((x) => x.id === c.id)!;
    expect(mine.attachments).toEqual([`${up.id}/screenshot.png`, "https://app.box.com/s/abc"]);
    // Ann antwoordt met alleen een bijlage: Cas (die het gesprek begon) krijgt een melding met de bestandsnaam.
    await addComment(ann, page, { body: "", attachments: [`${up.id}/screenshot.png`], parentId: c.id });
    const [n] = await listNotifications(cas, 1);
    expect(n!.details?.excerpt).toBe("📎 screenshot.png");
  });

  it("een bestand van een andere pagina, of een gewone tekst, mag geen bijlage zijn", async () => {
    const up = await saveUpload(ann, other, png());
    await expect(addComment(ann, page, { body: "Kijk", attachments: [`${up.id}/x.png`] })).rejects.toThrow(/andere pagina|deze pagina/);
    await expect(addComment(ann, page, { body: "Kijk", attachments: ["geen link"] })).rejects.toThrow();
    await expect(addComment(ann, page, { body: "  " })).rejects.toThrow(/Schrijf eerst iets/);
  });

  it("aanpassen houdt de bijlagen, tenzij je ze vervangt", async () => {
    const c = await addComment(ann, page, { body: "Eerste versie", attachments: ["https://app.box.com/s/def"] });
    await editComment(ann, c.id, { body: "**Tweede** versie" });
    let item = (await listComments(ann, page)).threads.find((x) => x.id === c.id)!;
    expect(item.attachments).toEqual(["https://app.box.com/s/def"]);
    await editComment(ann, c.id, { body: "Derde", attachments: [] });
    item = (await listComments(ann, page)).threads.find((x) => x.id === c.id)!;
    expect(item.attachments).toEqual([]);
  });

  it("de melding toont platte tekst, en via de API kan het ook", async () => {
    await addComment(ann, page, { body: "**Graag** even kijken @Cas", mentions: [cas.id] });
    const [n] = await listNotifications(cas, 1, { tab: "mentions" });
    expect(n!.details?.excerpt).toBe("Graag even kijken @Cas");
    const r = (await runTool(ann, "add_comment", { pageId: page, attachments: ["https://voorbeeld.sharepoint.com/sites/x/brief.docx"] })) as { id: string };
    const listed = (await runTool(ann, "list_comments", { pageId: page })) as { threads: { id: string; attachments: string[] }[] };
    expect(listed.threads.find((x) => x.id === r.id)!.attachments).toHaveLength(1);
  });
});

it("leest een geplakte screenshot ook via items en voegt hem maar één keer toe (#53)", () => {
  const file = new File(["test"], "foto.png", { type: "image/png" });
  const clipboard = { files: [], items: [{ kind: "file", getAsFile: () => file }] } as unknown as DataTransfer;
  expect(pastedFiles(clipboard)).toEqual([file]);
  expect(pastedFiles({ ...clipboard, files: [file] as unknown as FileList })).toEqual([file]);
});

it("deelt alleen gekozen bijlagen en geen toegang tot de bronnotitie (#61)", async () => {
  const { addNote } = await import("@/lib/notes");
  const { readUpload } = await import("@/lib/files");
  const note = await addNote(ann, { title: "Notitie bij de campagne" });
  const a = await saveUpload(ann, note.id, png());
  const b = await saveUpload(ann, note.id, png());
  const { writeContent } = await import("@/lib/api/content");
  await writeContent(ann, note.id, { mode: "replace", markdown: "Voorbeeld\n\n![foto](" + a.url + ")" });
  const before = await runTool(ann, "preview_note_update", { noteId: note.id }) as { body: string; files: { id: string }[] };
  expect(before.body).toContain("Voorbeeld");
  expect(before.files.map(f => f.id)).toEqual([a.id]);
  const copyFromNote = { noteId: note.id, fileIds: [a.id] };
  await expect(addComment(cas, page, { body: "", copyFromNote })).rejects.toThrow();
  const c = await addComment(ann, page, { body: before.body, copyFromNote });
  const copy = (await listComments(cas, page)).threads.find(x => x.id === c.id)!;
  expect(copy.attachments).toHaveLength(1);
  expect((await readUpload(cas, copy.attachments[0]!.split("/")[0]!)).data.toString()).toBe("png");
  for (const file of [a, b]) await expect(readUpload(cas, file.id)).rejects.toThrow();
});

it("bewaart een screenshot privé en plaatst alleen op uitdrukkelijk verzoek een update", async () => {
  const { readContent } = await import("@/lib/api/content");
  const imageBase64 = Buffer.from([137,80,78,71,13,10,26,10]).toString("base64");
  const save = (target: string, itemId?: string) => runTool(ann, "quick_capture", { target, itemId, text: "Nieuwe foto", imageBase64 }) as Promise<{ id: string }>;
  const note = await save("note");
  expect((await readContent(ann, note.id)).markdown).toContain("/api/files/");
  await expect(readContent(cas, note.id)).rejects.toThrow();
  const todo = await save("todo");
  expect((await readContent(ann, todo.id)).markdown).toContain("/api/files/");
  await expect(save("item")).rejects.toThrow();
  await expect(save("item", page)).rejects.toThrow();
  await expect(runTool(cas, "quick_capture", { target: "item", itemId: note.id, text: "Test" })).rejects.toThrow();
  const update = await save("item", todo.id);
  expect((await listComments(ann, todo.id)).threads.find(c => c.id === update.id)?.attachments).toHaveLength(1);
});
