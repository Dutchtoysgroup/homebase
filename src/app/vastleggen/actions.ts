"use server";

import { z } from "zod";
import { requireUser } from "@/lib/session";
import { capture, captureInput } from "@/lib/capture";
import { AccessError } from "@/lib/access";
import { t } from "@/lib/teksten";

export async function captureAction(form: FormData) {
  const user = await requireUser();
  try {
    const file = form.get("file");
    const letterlijk = form.get("letterlijk");
    const input = captureInput.parse({
      text: form.get("text"), target: form.get("target"), itemId: form.get("itemId") ?? undefined,
      boardId: form.get("boardId") ?? undefined,
      groupId: form.get("groupId") ?? undefined,
      assignees: form.getAll("assignees").length ? form.getAll("assignees") : undefined,
      // Wat je in de regel weer gewone tekst maakte (F5), leest de server ook niet.
      literal: typeof letterlijk === "string" ? JSON.parse(letterlijk) : undefined,
    });
    const result = await capture(user, input, file && typeof file !== "string" ? file : undefined);
    const soort = "kind" in result ? result.kind : ("update" as const);
    let saved = t(soort === "update" ? "vastgelegd.update" : "vastgelegd.notitie");
    if (soort === "item" && "boardTitle" in result) saved = t("eenRegel.gemaakt", { bord: result.boardTitle });
    if (soort === "todo" && "recognized" in result) {
      const { localParts } = await import("@/lib/automation-model");
      const { waarTekst } = await import("@/lib/invoer-tekst");
      const r = result.recognized;
      const deadline = r.day && (("time" in r && r.time) ? `${r.day}T${r.time}` : r.day);
      const waar = waarTekst({ deadline }, localParts(new Date()).day);
      // Zoals overal na toevoegen: waar hij staat, met de prioriteit erbij als je die typte.
      const met = r.priority ? `${waar}, ${t("chips.prioriteit", { prioriteit: r.priority })}` : waar;
      saved = t("vastgelegd.todo", { waar: met.charAt(0).toLowerCase() + met.slice(1) });
    }
    return { ok: true as const, id: result.id, soort, url: result.url, saved, warning: "warning" in result ? String(result.warning) : "" };
  } catch (e) {
    return { ok: false as const, error: e instanceof AccessError ? e.message : t("snel.fout") };
  }
}

/** Net vastgelegd en toch niet (F5): de notitie, to-do of update weer weg. Je mag alleen weghalen wat je mag verwijderen. */
export async function undoCaptureAction(id: string, soort: "note" | "todo" | "update" | "item") {
  const user = await requireUser();
  const wat = z.uuid().parse(id);
  try {
    if (soort === "update") await (await import("@/lib/comments")).deleteComment(user, wat);
    else await (await import("@/lib/databases")).deleteRow(user, wat);
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: e instanceof AccessError ? e.message : t("vastgelegd.nietTerug") };
  }
}
