import "server-only";
import { z } from "zod";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { imageTypeOf } from "./avatar-model";
import { addComment } from "./comments";
import { saveUpload } from "./files";
import { addNote, quickAddTask } from "./notes";
import { can } from "./permissions";
import { localParts } from "./automation-model";
import { parseQuickAdd, recognizedOf } from "./notes-model";
import { t } from "./teksten";

export const captureInput = z.object({
  target: z.enum(["note", "todo", "item"]),
  text: z.string().trim().max(5000).default(""),
  itemId: z.uuid().optional(),
  imageBase64: z.string().max(14_000_000).optional(),
  /** Datums en prioriteit in de eerste regel herkennen ("morgen", "12 dec", "!hoog"). Standaard aan; false zet het uit. */
  parse: z.boolean().default(true),
});

export async function capture(user: CurrentUser, input: z.input<typeof captureInput>, upload?: File) {
  const { target, text, itemId, imageBase64, parse } = captureInput.parse(input);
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
  // Dezelfde ontleding als overal (besluit 4 en 16): "Box bellen morgen !hoog" wordt een to-do voor morgen met hoge
  // prioriteit, ook als je Notitie had gekozen. Een notitie zonder datum blijft zoals je hem typte.
  const parsed = parse && firstLine ? parseQuickAdd(firstLine, localParts(new Date()).day) : null;
  const recognized = parsed && (parsed.day || target === "todo") ? recognizedOf(parsed) : { day: null, priority: null };
  const kind = target === "todo" || recognized.day ? "todo" : "note";
  const title = (recognized.day || recognized.priority ? parsed!.title : firstLine).slice(0, 120) || t("snel.screenshot");
  // De rest van de tekst (en een link) komt in de notitie; alleen een titel die we inkortten of ontleedden niet dubbel.
  const rest = text.split("\n").slice(1).join("\n").trim();
  const markdown = rest ? text : firstLine.length > 120 || /^https?:\/\//i.test(firstLine) ? text : undefined;
  const row = kind === "note"
    ? await addNote(user, { title, markdown })
    : await quickAddTask(user, title, recognized.day, markdown, recognized.priority ?? undefined);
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
