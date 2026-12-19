"use server";

import { requireUser } from "@/lib/session";
import { readWorkbook, compareExcel, applyExcel, type CompareInput } from "@/lib/excel-compare";

export async function readWorkbookAction(data: FormData) {
  await requireUser();
  const file = data.get("file");
  if (!(file instanceof File) || file.size > 8 * 1024 ** 2) return [];
  return readWorkbook(Buffer.from(await file.arrayBuffer()));
}

export async function compareExcelAction(input: CompareInput) {
  return compareExcel(await requireUser(), input);
}

export async function applyExcelAction(input: CompareInput & { choices: string[] }) {
  return applyExcel(await requireUser(), input);
}
