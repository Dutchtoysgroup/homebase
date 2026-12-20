import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { AccessError, type CurrentUser } from "./access";
import { groupOf, groupPropertyOf } from "./board-model";
import { createRow, getDatabase, updateRow } from "./databases";
import { isSubitemRow, type Props, type Row } from "./db-model";
import { excelFields } from "./excel-fields";
import { copyText, parseCellText } from "./grid-model";
import { t } from "./teksten";
import { excelDate, readXlsx, type Cell } from "./xlsx";

const rows = z.array(z.array(z.union([z.string().max(8000), z.number(), z.null()])).max(100)).min(2).max(2001);
export const compareInput = z.object({
  boardId: z.uuid(), groupId: z.string().max(100), key: z.string().max(100), rows,
  mapping: z.array(z.object({ column: z.number().int().min(0).max(99), field: z.string().max(100) })).min(1).max(100),
});
export const applyInput = compareInput.extend({ choices: z.array(z.string().length(64)).min(1).max(200) });
export type CompareInput = z.infer<typeof compareInput>;

export function readWorkbook(buf: Buffer) {
  const message = t("excel.limiet");
  if (buf.length > 8 * 1024 ** 2) throw new AccessError(message);
  const sheets = readXlsx(buf, { rows: 2001, columns: 100, bytes: 32 * 1024 ** 2, message }).filter(s => s.rows.length > 1);
  if (!sheets.length || JSON.stringify(sheets).length > 4000000 || sheets.some(s => !rows.safeParse(s.rows).success)) throw new AccessError(message);
  return sheets;
}

type Plan = { row?: Row; patch: { title?: string; props: Props } };
export type Difference = {
  line: number; key: string; kind: "new" | "changed" | "skip"; field: string; before: string; after: string; id?: string;
};
const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();

async function planExcel(user: CurrentUser, input: CompareInput) {
  const { boardId, groupId, key, rows, mapping } = compareInput.parse(input);
  const { schema, rows: items, board, canEdit, people } = await getDatabase(user, boardId);
  const group = groupPropertyOf(schema);
  const invalid = () => new AccessError(t("excel.koppeling"));
  if (!canEdit || !board || !group || !group.options?.some(o => o.id === groupId && !o.archive) ||
    board.readOnlyGroups.includes(groupId)) throw invalid();
  const fields = excelFields(schema, board.readOnlyColumns);
  const keyColumn = mapping.find(m => m.field === key)?.column;
  if (keyColumn == null || !fields.some(f => f.key && f.id === key) ||
    mapping.some(m => !fields.some(f => f.id === m.field) || m.column >= rows[0].length) ||
    new Set(mapping.map(m => m.field)).size !== mapping.length ||
    new Set(mapping.map(m => m.column)).size !== mapping.length) throw invalid();

  const active = new Set(group.options.filter(o => !o.archive).map(o => o.id));
  const existing = new Map<string, Row | null>();
  for (const row of items) {
    if (isSubitemRow(schema, row.props) || !active.has(groupOf(schema, row.props))) continue;
    const k = norm(key === "title" ? row.title : row.props[key]);
    existing.set(k, existing.has(k) ? null : row);
  }
  const properties = new Map(schema.properties.map(p => [p.id, p]));
  const names = Object.fromEntries(people.map(p => [p.id, p.name]));
  const format = (field: string, value: Props[string]) =>
    field === "title" ? String(value ?? "") : copyText(properties.get(field)!, value, names);
  function parse(field: string, cell: Cell) {
    if (field === "title") return String(cell).trim().length > 300 ? null : String(cell).trim();
    const p = properties.get(field)!;
    if (p.type === "number" && typeof cell === "number") return cell;
    const text = p.type === "date" && typeof cell === "number"
      ? (cell >= 1 && cell < 2958466 ? excelDate(cell) : "") : String(cell);
    const parsed = parseCellText(p, text, people);
    return parsed.ok && !parsed.newOptions?.length ? parsed.value : null;
  }

  const counts = new Map<string, number>();
  const lines = rows.slice(1).map((cells, i) => {
    const raw = cells[keyColumn];
    const k = norm(raw) ? norm(parse(key, raw)) : "";
    counts.set(k, (counts.get(k) ?? 0) + 1);
    return { cells, k, line: i + 2, label: String(raw ?? "").trim() };
  });
  const differences: Difference[] = [];
  const plans = new Map<string, Plan>();
  for (const { cells, k, line, label } of lines) {
    if (!cells.some(c => norm(c))) continue;
    const row = existing.get(k);
    const skip = (field: string) => differences.push({ line, key: label, kind: "skip", field, before: "", after: "" });
    if (!k) { skip(t("excel.leeg")); continue; }
    if (row === null || counts.get(k)! > 1) { skip(t("excel.dubbel")); continue; }
    if (row && board.readOnlyGroups.includes(groupOf(schema, row.props))) { skip(t("excel.lezen")); continue; }
    const add = (field: string, before: string, after: string, patch: Plan["patch"]) => {
      const id = createHash("sha256").update(JSON.stringify([boardId, key, k, line, row?.id, row?.updatedAt, patch])).digest("hex");
      differences.push({ line, key: label, kind: row ? "changed" : "new", field, before, after, id });
      plans.set(id, { row, patch });
    };
    const fresh: Plan["patch"] = { title: label, props: { [group.id]: groupId } };
    const summary: string[] = [];
    let valid = true;
    for (const { field, column } of mapping) {
      if ((row && field === key) || !norm(cells[column])) continue;
      const name = fields.find(f => f.id === field)!.name;
      const value = parse(field, cells[column]);
      if (value == null) { skip(t("excel.ongeldig", { veld: name })); valid = false; continue; }
      const after = format(field, value);
      if (row) {
        const old = field === "title" ? row.title : row.props[field];
        const before = format(field, old);
        if (before !== after) add(name, before, after,
          field === "title" ? { title: String(value), props: {} } : { props: { [field]: value } });
      } else {
        if (field === "title") fresh.title = String(value);
        else fresh.props[field] = value;
        summary.push(`${name} · ${after}`);
      }
    }
    if (!row && valid) add("", "", summary.join(" / "), fresh);
  }
  return { differences, plans };
}

export async function compareExcel(user: CurrentUser, input: CompareInput) {
  return (await planExcel(user, input)).differences;
}

export async function applyExcel(user: CurrentUser, input: z.infer<typeof applyInput>) {
  const { choices, ...spec } = applyInput.parse(input);
  // Gebruik uitsluitend opnieuw berekende verschillen, nooit een waarde uit het voorbeeld.
  const { plans } = await planExcel(user, spec);
  const selected = new Map<string, Plan>();
  for (const id of new Set(choices)) {
    const plan = plans.get(id);
    if (!plan) throw new AccessError(t("excel.gewijzigd"));
    const prior = selected.get(plan.row?.id ?? id);
    if (!prior) selected.set(plan.row?.id ?? id, plan);
    else {
      Object.assign(prior.patch.props, plan.patch.props);
      if (plan.patch.title) prior.patch.title = plan.patch.title;
    }
  }
  const failed: string[] = [];
  // Besluit 13: alle gekozen verschillen samen één bulkactie, in één keer terug te draaien (revert_activity, batchId).
  const { withActivityBatch } = await import("./activity-batch");
  return withActivityBatch(async (batchId) => {
    for (const [id, { row, patch }] of selected) {
      try {
        if (row) await updateRow(user, row.id, patch, { expectedUpdatedAt: row.updatedAt });
        else await createRow(user, spec.boardId, patch);
      } catch { failed.push(id); }
    }
    return { applied: selected.size - failed.length, failed, batchId };
  });
}
