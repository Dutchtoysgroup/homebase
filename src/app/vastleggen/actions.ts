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
    return { ok: true as const, url: result.url, warning: "warning" in result ? String(result.warning) : "" };
  } catch (e) {
    return { ok: false as const, error: e instanceof AccessError ? e.message : t("snel.fout") };
  }
}
