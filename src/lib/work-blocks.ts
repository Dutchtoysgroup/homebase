import { addDays, isSubitemRow, schemaForLevel, subitemProperty, weekStart, firstOfType, statusGroupOf, type Color, type DbSchema, type Row, type StatusGroup } from "./db-model";
import { isOpenAtLevel } from "./db-compute";
import { statusDueProperty } from "./notes-model";
import { MY_WORK_LABELS, MY_WORK_ORDER, dayBucket, type MyWorkKey } from "./my-work-model";

/**
 * Werkblokken voor dashboardpagina's (plan 4.8 punt 3): het werk van een persoon of team, de workload per persoon, een
 * statusbatterij per bord, de deadlines van deze week en recente updates. Ze rekenen over de borden die je kiest, met
 * de rijen zoals jij ze mag zien. Puur (behalve de updates, die van de server komen), zodat het te testen is.
 */

export const WORK_KINDS = ["person", "workload", "battery", "deadlines", "updates"] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

/** In de personenlijst: "wie de pagina bekijkt". */
export const ME = "@me";

export const MAX_WORK_BOARDS = 10;

export interface WorkSource {
  id: string;
  title: string;
  schema: DbSchema;
  rows: Row[];
}

/** Een item of subitem, zoals de werkblokken het zien. */
export interface WorkItem {
  boardId: string;
  boardTitle: string;
  rowId: string;
  title: string;
  /** Bij een subitem: het hoofditem. */
  parentId: string | null;
  parentTitle: string | null;
  /** De deadline (JJJJ-MM-DD) uit de deadlinekolom van het bord, op het niveau van de rij. */
  due: string | null;
  people: string[];
  status: { label: string; color: Color; group: StatusGroup | null } | null;
  open: boolean;
}

const dayOf = (v: unknown): string | null =>
  v && typeof v === "object" && !Array.isArray(v) && typeof (v as { start?: unknown }).start === "string" && (v as { start: string }).start
    ? (v as { start: string }).start.slice(0, 10)
    : null;

/** Alle items en subitems van de borden, met deadline, personen en status op hun eigen niveau. */
export function workItems(sources: WorkSource[]): WorkItem[] {
  const out: WorkItem[] = [];
  for (const src of sources) {
    const sub = subitemProperty(src.schema, src.id);
    const fields = (schema: DbSchema) => ({
      schema, due: statusDueProperty(schema), status: firstOfType(schema, "status"),
      owners: schema.properties.filter((p) => p.type === "person"),
    });
    const main = fields(schemaForLevel(src.schema, false));
    const child = sub ? fields(schemaForLevel(src.schema, true)) : main;
    const titles = new Map(src.rows.map((r) => [r.id, r.title]));
    for (const row of src.rows) {
      const isSub = isSubitemRow(src.schema, row.props);
      const parentRaw = sub ? row.props[sub.id] : null;
      const parentId = isSub && Array.isArray(parentRaw) && parentRaw[0] && parentRaw[0] !== row.id ? String(parentRaw[0]) : null;
      // Een subitem waarvan het hoofditem er niet (meer) is of dat je niet mag zien, telt niet mee.
      if (isSub && (!parentId || !titles.has(parentId))) continue;
      const { schema, due, status, owners } = isSub ? child : main;
      const option = status ? status.options?.find((o) => o.id === row.props[status.id]) : undefined;
      const people = new Set<string>();
      for (const p of owners) {
        const ids = row.props[p.id];
        if (Array.isArray(ids)) for (const id of ids) people.add(String(id));
      }
      out.push({
        boardId: src.id,
        boardTitle: src.title,
        rowId: row.id,
        title: row.title || "Naamloos",
        parentId,
        parentTitle: parentId ? (titles.get(parentId) ?? null) : null,
        due: due ? dayOf(row.props[due.id]) : null,
        people: [...people],
        status: option ? { label: option.name, color: option.color as Color, group: statusGroupOf(status, option.id) } : null,
        open: isOpenAtLevel(schema, row.props),
      });
    }
  }
  return out;
}

/** Wie bedoeld is: ME wordt wie kijkt. */
export const resolvePeople = (people: string[], me: string) => [...new Set(people.map((p) => (p === ME ? me : p)))];

/** Subitems gaan voor (zoals in Mijn werk): een hoofditem valt weg als dezelfde persoon bij een open subitem staat. */
function withoutCovered(items: WorkItem[]): WorkItem[] {
  const covered = new Set<string>();
  for (const i of items) if (i.parentId) covered.add(i.parentId);
  return items.filter((i) => !covered.has(i.rowId));
}

const byDue = (a: WorkItem, b: WorkItem) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.title.localeCompare(b.title, "nl");

export interface WorkSection {
  key: MyWorkKey;
  label: string;
  items: WorkItem[];
}

/** Het open werk van een persoon of team, per periode, zoals Mijn werk. */
export function personWork(items: WorkItem[], people: string[], today: string): WorkSection[] {
  const selected = new Set(people);
  const mine = withoutCovered(items.filter((i) => i.open && i.people.some((p) => selected.has(p))));
  const bucket = dayBucket(today);
  const map = new Map<MyWorkKey, WorkItem[]>(MY_WORK_ORDER.map((k) => [k, []]));
  for (const i of mine) map.get(bucket(i.due))!.push(i);
  return MY_WORK_ORDER.map((key) => ({ key, label: MY_WORK_LABELS[key], items: map.get(key)!.sort(byDue) })).filter((s) => s.items.length > 0);
}

export interface WorkloadRow {
  person: string;
  open: number;
  overdue: number;
  /** Vandaag tot en met 7 dagen vooruit. */
  week: number;
}

/** Workload per persoon: open, te laat en deze week, met de regel "subitems gaan voor" per persoon. */
export function workload(items: WorkItem[], today: string, only: string[] = []): WorkloadRow[] {
  const byPerson = new Map<string, WorkItem[]>();
  const selected = only.length ? new Set(only) : null;
  for (const item of items) {
    if (!item.open) continue;
    for (const person of item.people) {
      if (selected && !selected.has(person)) continue;
      const list = byPerson.get(person);
      if (list) list.push(item);
      else byPerson.set(person, [item]);
    }
  }
  const bucket = dayBucket(today);
  const people = only.length ? only : [...byPerson.keys()];
  return people
    .map((person) => {
      const mine = withoutCovered(byPerson.get(person) ?? []);
      let overdue = 0, week = 0;
      for (const item of mine) {
        const b = bucket(item.due);
        if (b === "overdue") overdue++;
        if (b === "today" || b === "tomorrow" || b === "week") week++;
      }
      return { person, open: mine.length, overdue, week };
    })
    .sort((a, b) => b.open - a.open || b.overdue - a.overdue);
}

export interface BatteryRow {
  boardId: string;
  title: string;
  total: number;
  /** Aantal per statusgroep; `none` = zonder status. */
  counts: Record<StatusGroup | "none", number>;
  /** Percentage klaar (klaar en gesloten), afgerond. */
  done: number;
}

/** Statusbatterij per bord: hoeveel items te doen, bezig en klaar zijn (alleen items, geen subitems). */
export function battery(sources: WorkSource[], items: WorkItem[]): BatteryRow[] {
  return sources.map((src) => {
    const mine = items.filter((i) => i.boardId === src.id && !i.parentId);
    const counts: BatteryRow["counts"] = { todo: 0, doing: 0, done: 0, closed: 0, none: 0 };
    for (const i of mine) counts[i.status?.group ?? "none"]++;
    const total = mine.length;
    return { boardId: src.id, title: src.title, total, counts, done: total ? Math.round(((counts.done + counts.closed) / total) * 100) : 0 };
  });
}

/** Open werk met een deadline deze week (maandag tot en met zondag), en wat te laat is als je dat wilt. */
export function deadlinesThisWeek(items: WorkItem[], today: string, withOverdue: boolean): { overdue: WorkItem[]; week: WorkItem[] } {
  const from = weekStart(today);
  const to = addDays(from, 6);
  const open = items.filter((i) => i.open && i.due);
  return {
    overdue: withOverdue ? open.filter((i) => i.due! < today).sort(byDue) : [],
    week: open.filter((i) => i.due! >= (withOverdue ? today : from) && i.due! <= to).sort(byDue),
  };
}
