import "server-only";
import { createHash } from "node:crypto";
import { packList, type ListData } from "./list-transfer";
import type { Task } from "./databases";
import type { NoteItem } from "./notes-model";

type Item = Task | NoteItem;
export type ListSnapshot<T extends Item> = { version: string; items: ListData<T> };

/** Alleen de al gefilterde lijst vergelijken. De server leest gegevens en rechten
 * bij iedere aanvraag opnieuw en bewaart geen resultaten tussen gebruikers. */
export function listSnapshot<T extends Item>(items: T[]): ListSnapshot<T> {
  const data = packList(items);
  const version = createHash("sha256").update(typeof data === "string" ? data : JSON.stringify(data)).digest("base64url");
  return { version, items: data };
}

export function changedList<T extends Item>(items: T[], previous?: string) {
  const next = listSnapshot(items);
  return next.version === previous ? undefined : next;
}
