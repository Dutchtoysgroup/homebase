"use server";

import { z } from "zod";
import { requireUser } from "@/lib/session";
import { cancelShot, createShot, finishShot, listShots } from "@/lib/photo-shots";

export async function listShotsAction(boardId: string) {
  return listShots(await requireUser(), z.uuid().parse(boardId));
}

export async function createShotAction(input: Parameters<typeof createShot>[1]) {
  return createShot(await requireUser(), input);
}

export async function cancelShotAction(boardId: string, shotId: string) {
  return cancelShot(await requireUser(), { boardId, shotId });
}

export async function finishShotAction(boardId: string, shotId: string, data: FormData) {
  const file = data.get("image");
  const sourceUrl = String(data.get("url") || "").trim() || undefined;
  return finishShot(await requireUser(), { boardId, shotId, sourceUrl }, file instanceof File && file.size ? file : undefined);
}
