import { transferFields } from "./transfer-fields";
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
  const { keys, indexFor } = transferFields();
  const values: Packed[1] = [];
  for (const item of items) {
    const fields = Object.keys(item);
    const row = new Array<unknown>(fields.length + 1) as Packed[1][number];
    row[0] = indexFor(fields);
    const record = item as unknown as Record<string, unknown>;
    for (let i = 0; i < fields.length; i++) {
      const value = record[fields[i]!];
      if (value === undefined) return items;
      row[i + 1] = value;
    }
    values.push(row);
  }
  return JSON.stringify([keys, values] satisfies Packed);
}

export function unpackList<T extends Item>(items: ListData<T>): T[] {
  if (typeof items !== "string") return items;
  const [keys, values]: Packed = JSON.parse(items);
  return values.map(row => {
    const fields = keys[row[0]]!;
    const record: Record<string, unknown> = {};
    // Vermijd een tijdelijke lijst en een paar per veld in de browser.
    for (let i = 0; i < fields.length; i++) {
      const key = fields[i]!;
      const value = row[i + 1];
      if (key === "__proto__") {
        Object.defineProperty(record, key, { value, enumerable: true, writable: true, configurable: true });
      } else {
        record[key] = value;
      }
    }
    return record as unknown as T;
  });
}
