"use server";

import { requireUser } from "@/lib/session";
import { capture, captureInput } from "@/lib/capture";
import { AccessError } from "@/lib/access";
import { t } from "@/lib/teksten";

export async function captureAction(form: FormData) {
  const user = await requireUser();
  try {
    const file = form.get("file");
    const input = captureInput.parse({ text: form.get("text"), target: form.get("target"), itemId: form.get("itemId") ?? undefined });
    const result = await capture(user, input, file && typeof file !== "string" ? file : undefined);
    const r = "recognized" in result ? result.recognized : null;
    const { dayLabel } = await import("@/lib/notes-model");
    const { localParts } = await import("@/lib/automation-model");
    const dag = r?.day ? dayLabel(r.day, localParts(new Date()).day).toLowerCase() : "";
    // Wat de ontleding herkende, zodat je ziet wat er gebeurde: "Opgeslagen als to-do voor morgen, prioriteit hoog".
    const saved = r?.day && r.priority ? t("invoer.vastgelegdBeide", { dag, prioriteit: r.priority })
      : r?.day ? t("invoer.vastgelegdTodo", { dag })
        : r?.priority ? t("invoer.vastgelegdPrio", { prioriteit: r.priority }) : "";
    return { ok: true as const, url: result.url, saved, warning: "warning" in result ? String(result.warning) : "" };
  } catch (e) {
    return { ok: false as const, error: e instanceof AccessError ? e.message : t("snel.fout") };
  }
}
