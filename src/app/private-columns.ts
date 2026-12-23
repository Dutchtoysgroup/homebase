"use server";

import { z } from "zod";
import { requireUser } from "@/lib/session";
import { deletePrivateColumn, listPrivateColumns, restorePrivateColumn, savePrivateColumn, setPrivateCell } from "@/lib/personal-columns";

export async function privateColumnsAction(boardId: string) {
  return listPrivateColumns(await requireUser(), z.uuid().parse(boardId));
}

export async function savePrivateColumnAction(input: Parameters<typeof savePrivateColumn>[1]) {
  return savePrivateColumn(await requireUser(), input);
}

export async function deletePrivateColumnAction(boardId: string, columnId: string) {
  return deletePrivateColumn(await requireUser(), z.uuid().parse(boardId), z.uuid().parse(columnId));
}

export async function restorePrivateColumnAction(boardId: string, input: Parameters<typeof restorePrivateColumn>[2]) {
  return restorePrivateColumn(await requireUser(), z.uuid().parse(boardId), input);
}

export async function setPrivateCellAction(input: Parameters<typeof setPrivateCell>[1]) {
  return setPrivateCell(await requireUser(), input);
}
