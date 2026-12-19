"use server";

import { requireUser } from "@/lib/session";
import { compareDocuments, reviewProduct } from "@/lib/product-check";

export async function compareDocumentsAction(input: Parameters<typeof compareDocuments>[1]) {
  return compareDocuments(await requireUser(), input);
}

export async function reviewProductAction(input: Parameters<typeof reviewProduct>[1]) {
  return reviewProduct(await requireUser(), input);
}
