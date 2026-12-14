import { addDays, weekStart } from "./db-model";
import type { Task } from "./databases";

/**
 * Mijn werk (R17, R38): je to-do's en je items samen, per periode. Pure functies, zodat het scherm, de tests en later
 * de mail dezelfde regels gebruiken.
 *
 * Regels (R38):
 * - Subitems gaan voor: sta je bij een open subitem, dan zie je het subitem (met het hoofditem als context) en niet ook
 *   nog het hoofditem zelf.
 * - Standaard zie je wat binnen 14 dagen speelt of te laat is. Later en Zonder datum zijn ingeklapt.
 * - To-do's bij een item (1.50): een to-do zonder eigen datum staat onder zijn item. Staat het item zelf niet in de
 *   lijst (niet aan jou toegewezen, of weggefilterd), dan krijgt het onder Zonder datum een kopje met de to-do's eronder.
 *   Een to-do met een eigen datum staat bij die dag, met de naam van het item erbij.
 * - Subtaken van een to-do (melding 41): net als in Notities staan ze onder hun hoofdtaak en niet los in de lijst, ook
 *   als de hoofdtaak al is afgevinkt. De hoofdtaak toont hoeveel er nog open staan. Alleen een subtaak met een eigen
 *   datum is een eigen regel: een deadline moet je zien.
 */

export type MyWorkKey = "overdue" | "today" | "tomorrow" | "week" | "soon" | "later" | "none";

export interface MyWorkSection {
  key: MyWorkKey;
  label: string;
  /** Werkelijke datums van de twee schuivende periodes na morgen. */
  range?: { start: string; end: string };
  /** Standaard ingeklapt (Later en Zonder datum). */
  collapsed: boolean;
  items: Task[];
  /** To-do's zonder eigen datum onder hun item, per item-id (1.50). */
  under: Record<string, Task[]>;
  /** Items die zelf niet in de lijst staan maar waar wel to-do's onder hangen: alleen een kopje (alleen Zonder datum). */
  heads: { id: string; title: string }[];
  /** Hoeveel open subtaken een to-do in dit vak heeft, per to-do-id. */
  subtasks: Record<string, number>;
  /** Hoeveel taken er in dit vak staan, de to-do's onder een item meegeteld. */
  count: number;
}

export const MY_WORK_LABELS: Record<MyWorkKey, string> = {
  overdue: "Te laat",
  today: "Vandaag",
  tomorrow: "Morgen",
  week: "Deze week",
  soon: "Volgende week",
  later: "Later",
  none: "Zonder datum",
};
export const MY_WORK_ORDER: MyWorkKey[] = ["overdue", "today", "tomorrow", "week", "soon", "later", "none"];

/** In welk vak hoort een taak? `week` = tot en met 7 dagen vooruit, `soon` = tot en met 14 dagen. */
export function bucketOf(day: string | null, today: string): MyWorkKey {
  return dayBucket(today)(day);
}

const FIRST_PERIOD_END = 7;
const SECOND_PERIOD_END = 14;

// Bereken de datumgrenzen één keer voor de hele lijst.
function dayBucket(today: string) {
  const tomorrow = addDays(today, 1);
  const week = addDays(today, FIRST_PERIOD_END);
  const soon = addDays(today, SECOND_PERIOD_END);
  return (day: string | null): MyWorkKey => {
    if (!day) return "none";
    if (day < today) return "overdue";
    if (day === today) return "today";
    if (day === tomorrow) return "tomorrow";
    if (day <= week) return "week";
    if (day <= soon) return "soon";
    return "later";
  };
}

/**
 * Subitems gaan voor: een hoofditem op een bord valt weg als je zelf bij een van zijn open subitems staat. Voor to-do's
 * geldt dat niet: daar is de hoofdtaak juist de regel die je ziet.
 */
export function withoutCoveredParents(tasks: Task[]): Task[] {
  const covered = new Set(tasks.flatMap((t) => (t.kind === "item" && t.parentId ? [t.parentId] : [])));
  return tasks.filter((t) => !covered.has(t.id));
}

/** Een subtaak die onder zijn hoofdtaak blijft: geen eigen datum, en niet zelf bij een item gezet. */
const staysUnderParent = (t: Task) => t.kind === "todo" && Boolean(t.parentId) && !t.day && !t.forItemId;

/** Wat in Mijn werk telt als een eigen regel (of als to-do onder een item). */
const listed = (tasks: Task[]) => withoutCoveredParents(tasks).filter((t) => !staysUnderParent(t));

/**
 * To-do's bij een item (1.50): welke to-do's onder hun item komen te staan (geen eigen datum), en bij welk item. De rest
 * blijft gewoon een eigen regel.
 */
export function nestTodos(tasks: Task[]): { top: Task[]; under: Map<string, Task[]>; heads: { id: string; title: string }[] } {
  const present = new Set(tasks.filter((t) => t.kind === "item").map((t) => t.id));
  const under = new Map<string, Task[]>();
  const heads = new Map<string, string>();
  const top: Task[] = [];
  for (const t of tasks) {
    if (t.kind !== "todo" || !t.forItemId || t.day) {
      top.push(t);
      continue;
    }
    if (!present.has(t.forItemId)) heads.set(t.forItemId, t.forItemTitle || "Naamloos");
    const list = under.get(t.forItemId) ?? [];
    list.push(t);
    under.set(t.forItemId, list);
  }
  return { top, under, heads: [...heads].map(([id, title]) => ({ id, title })) };
}

export function myWorkSections(tasks: Task[], today: string): MyWorkSection[] {
  const { top, under, heads } = nestTodos(listed(tasks));
  const openSubtasks = new Map<string, number>();
  for (const t of tasks) if (t.kind === "todo" && t.parentId) openSubtasks.set(t.parentId, (openSubtasks.get(t.parentId) ?? 0) + 1);
  const map = new Map<MyWorkKey, Task[]>(MY_WORK_ORDER.map((k) => [k, []]));
  const bucket = dayBucket(today);
  for (const t of top) map.get(bucket(t.day))!.push(t);
  return MY_WORK_ORDER.map((key) => {
    const items = map.get(key)!;
    const sectionHeads = key === "none" ? heads : [];
    const ids = [...items.filter((t) => t.kind === "item").map((t) => t.id), ...sectionHeads.map((h) => h.id)];
    const sectionUnder = Object.fromEntries(ids.flatMap((id) => (under.has(id) ? [[id, under.get(id)!]] : [])));
    const count = items.length + Object.values(sectionUnder).reduce((n, l) => n + l.length, 0);
    const subtasks = Object.fromEntries(items.flatMap((t) => (openSubtasks.has(t.id) ? [[t.id, openSubtasks.get(t.id)!]] : [])));
    const range = key === "week"
      ? { start: addDays(today, 2), end: addDays(today, FIRST_PERIOD_END) }
      : key === "soon" ? { start: addDays(today, FIRST_PERIOD_END + 1), end: addDays(today, SECOND_PERIOD_END) } : undefined;
    return { key, label: MY_WORK_LABELS[key], range, collapsed: key === "later" || key === "none", items, under: sectionUnder, heads: sectionHeads, subtasks, count };
  }).filter((s) => s.count > 0);
}

/** De strook bovenaan: hoeveel is er te laat en hoeveel moet vandaag. */
export function myWorkCounts(tasks: Task[], today: string) {
  const counts = { overdue: 0, today: 0, restOfWeek: 0, items: 0, todos: 0 };
  const sunday = addDays(weekStart(today), 6);
  for (const task of listed(tasks)) {
    if (task.kind === "item") counts.items++;
    else counts.todos++;
    if (!task.day) continue;
    if (task.day < today) counts.overdue++;
    else if (task.day === today) counts.today++;
    else if (task.day <= sunday) counts.restOfWeek++;
  }
  return counts;
}
