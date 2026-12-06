import { addDays } from "./db-model";
import type { Task } from "./databases";

/**
 * Mijn werk (R17, R38): je to-do's en je items samen, per periode. Pure functies, zodat het scherm, de tests en later
 * de mail dezelfde regels gebruiken.
 *
 * Regels (R38):
 * - Subitems gaan voor: sta je bij een open subitem, dan zie je het subitem (met het hoofditem als context) en niet ook
 *   nog het hoofditem zelf.
 * - Standaard zie je wat binnen 14 dagen speelt of te laat is. Later en Zonder datum zijn ingeklapt.
 */

export type MyWorkKey = "overdue" | "today" | "tomorrow" | "week" | "soon" | "later" | "none";

export interface MyWorkSection {
  key: MyWorkKey;
  label: string;
  /** Standaard ingeklapt (Later en Zonder datum). */
  collapsed: boolean;
  items: Task[];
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
  if (!day) return "none";
  if (day < today) return "overdue";
  if (day === today) return "today";
  if (day === addDays(today, 1)) return "tomorrow";
  if (day <= addDays(today, 7)) return "week";
  if (day <= addDays(today, 14)) return "soon";
  return "later";
}

/** Subitems gaan voor: een hoofditem valt weg als je zelf bij een van zijn open subitems staat. */
export function withoutCoveredParents(tasks: Task[]): Task[] {
  const covered = new Set(tasks.map((t) => t.parentId).filter((x): x is string => Boolean(x)));
  return tasks.filter((t) => !covered.has(t.id));
}

export function myWorkSections(tasks: Task[], today: string): MyWorkSection[] {
  const map = new Map<MyWorkKey, Task[]>(MY_WORK_ORDER.map((k) => [k, []]));
  for (const t of withoutCoveredParents(tasks)) map.get(bucketOf(t.day, today))!.push(t);
  return MY_WORK_ORDER.map((key) => ({ key, label: MY_WORK_LABELS[key], collapsed: key === "later" || key === "none", items: map.get(key)! })).filter((s) => s.items.length > 0);
}

/** De strook bovenaan: hoeveel is er te laat en hoeveel moet vandaag. */
export function myWorkCounts(tasks: Task[], today: string) {
  const list = withoutCoveredParents(tasks);
  return {
    overdue: list.filter((t) => bucketOf(t.day, today) === "overdue").length,
    today: list.filter((t) => bucketOf(t.day, today) === "today").length,
    items: list.filter((t) => t.kind === "item").length,
    todos: list.filter((t) => t.kind === "todo").length,
  };
}
