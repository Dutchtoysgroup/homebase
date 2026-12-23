import "server-only";
import { z } from "zod";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { imageTypeOf } from "./avatar-model";
import { addComment } from "./comments";
import { saveUpload } from "./files";
import { addNote, quickAddTask } from "./notes";
import { can } from "./permissions";
import { localParts } from "./automation-model";
import { parseLine } from "./invoer-model";
import { herkendVan } from "./invoer-tekst";
import { captureOpties } from "./capture-model";
import { t } from "./teksten";

export const captureInput = z.object({
  target: z.enum(["note", "todo", "item"]),
  text: z.string().trim().max(5000).default(""),
  itemId: z.uuid().optional(),
  imageBase64: z.string().max(14_000_000).optional(),
  boardId: z.uuid().optional().describe("Zet het als nieuw item op dit bord, in plaats van een notitie of to-do. Alleen een datum wordt dan uit de eerste regel gelezen."),
  groupId: z.string().max(100).optional().describe("Alleen met boardId: het id van de groep. Zonder: de eerste groep waar je items in mag zetten"),
  assignees: z.array(z.uuid()).max(20).optional().describe("Alleen met boardId: gebruikers-id's die het item krijgen (ze moeten bij het bord kunnen)"),
  /** Datums, tijden, herhaling en prioriteit in de eerste regel herkennen ("morgen 14:00", "12 dec", "!hoog"). Standaard aan. */
  parse: z.boolean().default(true),
  /** Stukken van de eerste regel die gewoon tekst zijn, zoals "morgen" in "Het nummer Morgen". */
  literal: z.array(z.string().max(300)).max(40).optional()
    .describe("Stukken van de eerste regel die gewoon tekst blijven, precies zoals ze er staan (bv. [\"morgen\"])"),
});

export async function capture(user: CurrentUser, input: z.input<typeof captureInput>, upload?: File) {
  const { target, text, itemId, imageBase64, parse, literal, boardId, groupId, assignees } = captureInput.parse(input);
  const bytes = upload ? new Uint8Array(await upload.arrayBuffer()) : imageBase64 ? Buffer.from(imageBase64, "base64") : undefined;
  const type = bytes && imageTypeOf(bytes);
  if (bytes && (!type || bytes.length > 10 * 1024 * 1024)) throw new AccessError(t("snel.beeldFout"));
  if (!text && !bytes) throw new AccessError(t("snel.leeg"));
  const file = bytes && type ? new File([new Uint8Array(bytes)], "screenshot." + type.split("/")[1], { type }) : null;
  if (target === "item") {
    if (!itemId) throw new AccessError(t("snel.kies"));
    const { page, level } = await getPageAccess(user, itemId);
    if (page.kind !== "row" || page.deletedAt || !can.comment(level)) throw new AccessError(t("snel.geenRecht"));
    const saved = file ? await saveUpload(user, itemId, file, { forComment: true }) : null;
    const comment = await addComment(user, itemId, { body: text, attachments: saved && file ? [saved.id + "/" + file.name] : [] });
    return { id: comment.id, pageId: itemId, url: "/p/" + itemId + "#reactie-" + comment.id };
  }
  const firstLine = text.split("\n")[0]!.trim();
  if (assignees?.length && !boardId) throw new AccessError(t("eenRegel.eerstBord"));
  if (boardId) return captureOnBoard(user, { boardId, groupId, assignees, firstLine, text, parse, literal, file });
  // Dezelfde ontleding als overal (besluit 4 en 16): "Box bellen morgen !hoog" wordt een to-do voor morgen met hoge
  // prioriteit, ook als je Notitie had gekozen. Een notitie zonder datum blijft zoals je hem typte.
  const nu = localParts(new Date());
  const parsed = parse && firstLine ? parseLine(firstLine, { vandaag: nu.day, nu: nu.time }, captureOpties(target, literal)) : null;
  const recognized = parsed && (parsed.dag || target === "todo") ? herkendVan(parsed) : { day: null, priority: null };
  const kind: "note" | "todo" = target === "todo" || recognized.day ? "todo" : "note";
  const title = (recognized.day || recognized.priority ? parsed!.titel : firstLine).slice(0, 120) || t("snel.screenshot");
  // De rest van de tekst (en een link) komt in de notitie; alleen een titel die we inkortten of ontleedden niet dubbel.
  const rest = text.split("\n").slice(1).join("\n").trim();
  const markdown = rest ? text : firstLine.length > 120 || /^https?:\/\//i.test(firstLine) ? text : undefined;
  const row = kind === "note"
    ? await addNote(user, { title, markdown })
    : await quickAddTask(user, title, parsed?.deadline ?? null, markdown, recognized.priority ?? undefined, "repeat" in recognized ? recognized.repeat : null);
  if (file) {
    try {
      const photo = await saveUpload(user, row.id, file);
      const { writeContent } = await import("./api/content");
      await writeContent(user, row.id, { mode: "append", markdown: "![" + t("snel.screenshot") + "](" + photo.url + ")" });
    } catch {
      // De notitie bestaat al. Voorkom dubbel aanmaken bij een mislukte upload.
      return { ...row, kind, recognized, warning: t("snel.deels") };
    }
  }
  return { ...row, kind, recognized };
}

/** Eén regel (vlaggenschip 3): het bord staat vast, dus de eerste regel wordt een item en de rest de tekst van dat item. */
async function captureOnBoard(user: CurrentUser, i: { boardId: string; groupId?: string; assignees?: string[]; firstLine: string; text: string; parse: boolean; literal?: string[]; file: File | null }) {
  const { maakRegelItem, regelKolommen } = await import("./een-regel");
  const { bordOpties } = await import("./bord-invoer");
  const kolommen = await regelKolommen(user, i.boardId);
  const nu = localParts(new Date());
  const regel = i.parse && i.firstLine
    ? parseLine(i.firstLine, { vandaag: nu.day, nu: nu.time }, { ...bordOpties(kolommen, []), weg: (i.literal ?? []).map((tekst) => ({ tekst })) })
    : null;
  const vol = regel?.titel || i.firstLine;
  const title = vol.slice(0, 300) || t("snel.screenshot");
  const row = await maakRegelItem(user, { boardId: i.boardId, title, deadline: regel?.deadline ?? null, people: i.assignees, groupId: i.groupId });
  const { writeContent } = await import("./api/content");
  const rest = i.text.split("\n").slice(1).join("\n").trim();
  const uit = { id: row.id, url: row.url, title, boardTitle: row.boardTitle, kind: "item" as const, recognized: { day: regel?.dag ?? null, priority: null, ...(regel?.tijd ? { time: regel.tijd } : {}) } };
  try {
    if (rest || vol.length > 300) await writeContent(user, row.id, { mode: "replace", markdown: vol.length > 300 ? i.text : rest });
    if (i.file) {
      const photo = await saveUpload(user, row.id, i.file);
      await writeContent(user, row.id, { mode: "append", markdown: "![" + t("snel.screenshot") + "](" + photo.url + ")" });
    }
  } catch {
    // Het item bestaat al: niet nog eens maken.
    return { ...uit, warning: t("snel.deels") };
  }
  return uit;
}
