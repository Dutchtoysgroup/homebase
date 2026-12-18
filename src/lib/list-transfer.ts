import type { Task } from "./databases";
import type { NoteItem } from "./notes-model";

// Alleen JSON-gegevens na de rechtencontrole, tussen server en scherm. Het API-formaat blijft gelijk.
type Item = Task | NoteItem;
export type ListData<T extends Item> = T[] | string;
type Packed = [keys: string[][], values: [number, ...unknown[]][]];

/** Dezelfde twintig veldnamen komen honderden keren terug. Ook de optionele velden
 * (zoals afhankelijkheden) en de eigen volgorde van elk item blijven behouden. */
export function packList<T extends Item>(items: T[]): ListData<T> {
  if (items.length < 50) return items;
  const keys: string[][] = [];
  const indexes = new Map<string, number>();
  const values: Packed[1] = [];
  for (const item of items) {
    const fields = Object.keys(item);
    const signature = JSON.stringify(fields);
    let index = indexes.get(signature);
    if (index === undefined) {
      index = keys.push(fields) - 1;
      indexes.set(signature, index);
    }
    const row = Object.values(item);
    if (row.includes(undefined)) return items;
    values.push([index, ...row]);
  }
  return JSON.stringify([keys, values] satisfies Packed);
}

export function unpackList<T extends Item>(items: ListData<T>): T[] {
  if (typeof items !== "string") return items;
  const [keys, values]: Packed = JSON.parse(items);
  return values.map(row => Object.fromEntries(keys[row[0]]!.map((key, i) => [key, row[i + 1]])) as unknown as T);
}
