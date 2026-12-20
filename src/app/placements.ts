"use server";

import { z } from "zod";
import { requireUser } from "@/lib/session";
import { placementRows, placeItem, unplaceItem } from "@/lib/placements";

export async function listPlacementsAction(boardId: string) {
  return placementRows(await requireUser(), z.uuid().parse(boardId));
}

export async function placeItemAction(input: Parameters<typeof placeItem>[1]) {
  return placeItem(await requireUser(), input);
}

export async function unplaceItemAction(boardId: string, rowId: string) {
  return unplaceItem(await requireUser(), z.uuid().parse(boardId), z.uuid().parse(rowId));
}
