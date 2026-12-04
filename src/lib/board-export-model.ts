import { valueText } from "./automation-model";
import type { RelatedDb } from "./db-compute";
import { describeFileValue, isSubitemRow, type DateValue, type DbSchema, type Property, type PropValue, type Row } from "./db-model";
import type { Cell, OutSheet } from "./xlsx";

/**
 * Een bord of database als Excel (R2: "elk bord is altijd volledig te exporteren naar Excel, dan zit niemand vaster
 * dan nu in Monday"). Eén blad met alle items en subitems (subitems direct onder hun item, met het hoofditem erbij),
 * en een blad met alle updates. Datums als JJJJ-MM-DD (een periode als "begin - eind"), getallen als getal.
 * Puur: de route haalt de gegevens op met de rechten van wie exporteert.
 */

export interface ExportUpdate {
  pageId: string;
  author: string;
  createdAt: string;
  body: string;
  reply: boolean;
}

export interface ExportInput {
  title: string;
  schema: DbSchema;
  /** Rijen na het rekenen (formules en samentellingen ingevuld). */
  rows: Row[];
  people: Record<string, string>;
  related: Record<string, RelatedDb>;
  updates: ExportUpdate[];
  /** Begin van een link naar een bestand (https://…), voor geüploade bestanden. */
  appUrl: string;
}

const SKIP = new Set<Property["type"]>(["timeTracking"]);

function dateText(v: PropValue | undefined): string {
  const d = v as DateValue | null | undefined;
  if (!d?.start) return "";
  const s = d.start.replace("T", " ");
  return d.end && d.end !== d.start ? `${s} - ${d.end.replace("T", " ")}` : s;
}

/** Een waarde als cel: getallen blijven getallen, de rest wordt leesbare tekst. */
export function exportCell(p: Property, value: PropValue | undefined, ctx: Pick<ExportInput, "people" | "related" | "appUrl">): Cell {
  if (value === null || value === undefined || value === "") return null;
  switch (p.type) {
    case "number":
    case "id":
      return typeof value === "number" ? value : null;
    case "date":
    case "createdTime":
    case "lastEditedTime":
    case "completedTime":
      return typeof value === "string" ? value.replace("T", " ").slice(0, 16) : dateText(value) || null;
    case "relation": {
      const db = p.relation ? ctx.related[p.relation.databaseId] : undefined;
      return ((value as string[]) ?? []).map((id) => db?.rows.find((r) => r.id === id)?.title || "Naamloos").join(", ") || null;
    }
    case "files":
      return (
        ((value as string[]) ?? [])
          .map((ref) => {
            const f = describeFileValue(ref);
            return f.kind === "upload" ? `${f.name} (${ctx.appUrl}${f.href})` : f.href;
          })
          .join(", ") || null
      );
    case "createdBy":
    case "lastEditedBy":
      return typeof value === "string" ? (ctx.people[value] ?? "Onbekend") : null;
    case "rollup":
    case "formula": {
      if (typeof value === "number") return value;
      if (value && typeof value === "object" && "start" in (value as object)) return dateText(value);
      if (typeof value === "boolean") return value ? "ja" : "nee";
      return Array.isArray(value) ? value.join(", ") : String(value);
    }
    default: {
      const s = valueText(p, value, ctx.people);
      return s || null;
    }
  }
}

export function boardSheets(input: ExportInput): OutSheet[] {
  const { schema } = input;
  const groupProp = schema.board ? schema.properties.find((p) => p.id === schema.board!.groupProperty) : undefined;
  const subProp = schema.properties.find((p) => p.type === "relation" && p.subitems);
  const columns = schema.properties.filter((p) => p !== groupProp && p !== subProp && !SKIP.has(p.type));
  const hasSubs = !!subProp && input.rows.some((r) => isSubitemRow(schema, r.props));

  // Items op volgorde van hun groep, subitems direct onder hun item.
  const items = input.rows.filter((r) => !isSubitemRow(schema, r.props));
  const order = new Map((groupProp?.options ?? []).map((o, i) => [o.id, i]));
  const groupIndex = (r: Row) => order.get(r.props[groupProp?.id ?? ""] as string) ?? order.size;
  items.sort((a, b) => groupIndex(a) - groupIndex(b) || (a.position ?? 0) - (b.position ?? 0));
  const subsOf = new Map<string, Row[]>();
  if (subProp) {
    for (const r of input.rows) {
      const parent = isSubitemRow(schema, r.props) ? (r.props[subProp.id] as string[])[0] : undefined;
      if (parent) subsOf.set(parent, [...(subsOf.get(parent) ?? []), r]);
    }
  }
  const byId = new Map(input.rows.map((r) => [r.id, r]));
  const groupName = (r: Row) => groupProp?.options?.find((o) => o.id === r.props[groupProp.id])?.name ?? "";

  const header: Cell[] = [...(groupProp ? ["Groep"] : []), "Item", ...(hasSubs ? ["Soort", "Hoofditem"] : []), ...columns.map((c) => c.name), "Aangemaakt", "Bijgewerkt"];
  const line = (r: Row, sub: boolean): Cell[] => {
    const parent = sub && subProp ? byId.get((r.props[subProp.id] as string[])[0] ?? "") : undefined;
    return [
      ...(groupProp ? [groupName(parent ?? r) || null] : []),
      r.title || "Naamloos",
      ...(hasSubs ? [sub ? "Subitem" : "Item", parent?.title ?? null] : []),
      ...columns.map((c) => (sub ? c.level !== "item" : c.level !== "subitem") ? exportCell(c, r.props[c.id], input) : null),
      r.createdAt ? r.createdAt.replace("T", " ").slice(0, 16) : null,
      r.updatedAt ? r.updatedAt.replace("T", " ").slice(0, 16) : null,
    ];
  };
  const rows: Cell[][] = [header];
  for (const item of items) {
    rows.push(line(item, false));
    for (const s of (subsOf.get(item.id) ?? []).sort((a, b) => (a.position ?? 0) - (b.position ?? 0))) rows.push(line(s, true));
  }
  const widths = header.map((h, i) => Math.min(50, Math.max(String(h ?? "").length + 2, ...rows.slice(1, 200).map((r) => String(r[i] ?? "").length + 1))));

  const sheets: OutSheet[] = [{ name: input.title || "Bord", rows, bold: [0], widths }];
  if (input.updates.length) {
    const title = new Map(input.rows.map((r) => [r.id, r.title || "Naamloos"]));
    const upd: Cell[][] = [["Item", "Auteur", "Datum", "Antwoord", "Update"]];
    for (const u of [...input.updates].sort((a, b) => (title.get(a.pageId) ?? "").localeCompare(title.get(b.pageId) ?? "", "nl") || a.createdAt.localeCompare(b.createdAt))) {
      if (!title.has(u.pageId)) continue;
      upd.push([title.get(u.pageId)!, u.author, u.createdAt.replace("T", " ").slice(0, 16), u.reply ? "ja" : null, u.body]);
    }
    sheets.push({ name: "Updates", rows: upd, bold: [0], widths: [30, 20, 17, 9, 80] });
  }
  return sheets;
}
