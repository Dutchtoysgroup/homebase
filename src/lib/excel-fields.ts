import type { DbSchema } from "./db-model";
import { groupPropertyOf } from "./board-model";
import { isPastable } from "./grid-model";
import { t } from "./teksten";

export function excelFields(schema: DbSchema, locked: string[]) {
  const group = groupPropertyOf(schema);
  return [
    { id: "title", name: t("excel.naam"), key: true },
    ...schema.properties.filter(p => p !== group && isPastable(p) && !locked.includes(p.id))
      .map(p => ({ id: p.id, name: p.name, key: ["text", "number", "email", "url"].includes(p.type) })),
  ];
}
