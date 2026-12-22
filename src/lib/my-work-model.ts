import { addDays, weekStart } from "./db-model";
import { shortDay } from "./notes-model";
import { isTeLaat } from "./te-laat";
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

export type MyWorkKey = "plan" | "overdue" | "today" | "tomorrow" | "week" | "soon" | "later" | "none";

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
  plan: "Mijn dag",
  overdue: "Te laat",
  today: "Vandaag",
  tomorrow: "Morgen",
  week: "Deze week",
  soon: "Volgende week",
  later: "Later",
  none: "Zonder datum",
};
export const MY_WORK_ORDER: MyWorkKey[] = ["plan", "overdue", "today", "tomorrow", "week", "soon", "later", "none"];

// Intl.formatRange verschilt per ICU-versie (o.a. smalle spaties). React zou bij
// het starten de hele lijst vervangen en al getypte tekst in het invoerveld wissen.
export function workRangeLabel({ start, end }: { start: string; end: string }): string {
  const firstYear = start.slice(0, 4), lastYear = end.slice(0, 4);
  if (firstYear !== lastYear) return `${shortDay(start)} ${firstYear} – ${shortDay(end)} ${lastYear}`;
  if (start.slice(5, 7) === end.slice(5, 7)) return `${Number(start.slice(8))}–${shortDay(end)}`;
  return `${shortDay(start)} – ${shortDay(end)}`;
}

const FIRST_PERIOD_END = 7;
const SECOND_PERIOD_END = 14;

/** Bepaal de grenzen één keer per lijst. Week loopt tot en met dag 7, soon tot en met dag 14. */
export function dayBucket(today: string) {
  const tomorrow = addDays(today, 1);
  const week = addDays(today, FIRST_PERIOD_END);
  const soon = addDays(today, SECOND_PERIOD_END);
  return (day: string | null): Exclude<MyWorkKey, "plan"> => {
    if (!day) return "none";
    // Eén telregel voor "te laat" (src/lib/te-laat.ts). Wat hier staat, is open.
    if (isTeLaat(day, today)) return "overdue";
    if (day === today) return "today";
    if (day === tomorrow) return "tomorrow";
    if (day <= week) return "week";
    if (day <= soon) return "soon";
    return "later";
  };
}

/** Voor één losse datum, bijvoorbeeld direct na het toevoegen van een taak. */
export function bucketOf(day: string | null, today: string) {
  return dayBucket(today)(day);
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
export function nestTodos(tasks: Task[], planned: ReadonlySet<string> = new Set()): { top: Task[]; under: Map<string, Task[]>; heads: { id: string; title: string }[] } {
  const present = new Set(tasks.filter((t) => t.kind === "item").map((t) => t.id));
  const under = new Map<string, Task[]>();
  const heads = new Map<string, string>();
  const top: Task[] = [];
  for (const t of tasks) {
    // Een to-do die je op Mijn dag hebt gezet, is daar een eigen regel.
    if (t.kind !== "todo" || !t.forItemId || t.day || planned.has(t.id)) {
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

/**
 * De vakken van Mijn werk. Met `planIds` (Mijn dag, 1.60) staan die taken in jouw volgorde in een eigen vak bovenaan
 * en niet ook nog bij hun datum; hun deadline blijft gewoon zoals hij is. Met `planIds` staat Mijn dag er ook leeg (als
 * er iets in Mijn werk staat), zodat je er iets naartoe kunt slepen.
 */
export function myWorkSections(tasks: Task[], today: string, planIds?: string[]): MyWorkSection[] {
  const order = new Map((planIds ?? []).map((id, i) => [id, i]));
  const { top, under, heads } = nestTodos(listed(tasks), new Set(order.keys()));
  const openSubtasks = new Map<string, number>();
  for (const t of tasks) if (t.kind === "todo" && t.parentId) openSubtasks.set(t.parentId, (openSubtasks.get(t.parentId) ?? 0) + 1);
  const map = new Map<MyWorkKey, Task[]>(MY_WORK_ORDER.map((k) => [k, []]));
  const bucket = dayBucket(today);
  const plan: Task[] = [];
  for (const t of top) (order.has(t.id) ? plan : map.get(bucket(t.day))!).push(t);
  plan.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  map.set("plan", plan);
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
  }).filter((s, _i, all) => s.count > 0 || (s.key === "plan" && planIds !== undefined && all.some((x) => x.count > 0)));
}

/**
 * Wat een to-do krijgt die je in een vak toevoegt (MW-12): Mijn dag, of de dag van het vak. Een periode ("24 – 29 dec")
 * geeft de vrijdag erin, of anders de eerste dag; je ziet die dag als chip en haalt hem zo weg. Te laat en Later hebben
 * geen dag om mee te geven (null: geen invoerregel).
 */
export function sectionPlace(section: Pick<MyWorkSection, "key" | "range">, today: string): { vandaag: string; dag?: string; mijnDag?: boolean } | null {
  const { key, range } = section;
  if (key === "plan") return { vandaag: today, mijnDag: true };
  if (key === "today") return { vandaag: today, dag: today };
  if (key === "tomorrow") return { vandaag: today, dag: addDays(today, 1) };
  if (key === "none") return { vandaag: today };
  if (!range) return null;
  const vrijdag = addDays(range.start, (5 - new Date(`${range.start}T12:00:00Z`).getUTCDay() + 7) % 7);
  return { vandaag: today, dag: vrijdag <= range.end ? vrijdag : range.start };
}

/**
 * De strook bovenaan: hoeveel is er te laat, hoeveel moet vandaag en hoeveel nog deze week. Eén telregel met de vakken
 * (MW-15): de strook telt wat je in het vak ziet, dus ook de to-do's onder een item in dat vak, en niet wat je op Mijn
 * dag hebt gezet (dat staat in zijn eigen vak). Zo zeggen "8 te laat" en "Te laat 8" hetzelfde.
 */
export function myWorkCounts(tasks: Task[], today: string, planIds?: string[]) {
  const counts = { overdue: 0, today: 0, restOfWeek: 0, items: 0, todos: 0 };
  for (const task of listed(tasks)) {
    if (task.kind === "item") counts.items++;
    else counts.todos++;
  }
  const sunday = addDays(weekStart(today), 6);
  for (const s of myWorkSections(tasks, today, planIds)) {
    if (s.key === "overdue") counts.overdue = s.count;
    else if (s.key === "today") counts.today = s.count;
    else if (s.key === "tomorrow" || s.key === "week" || s.key === "soon") {
      // Een to-do onder een item hoort bij de dag van dat item.
      for (const t of s.items) if (t.day && t.day <= sunday) counts.restOfWeek += 1 + (s.under[t.id]?.length ?? 0);
    }
  }
  return counts;
}

/** Snel verzetten (1.60): vandaag, morgen en maandag volgende week, voor Mijn werk en het itempaneel. */
export function postponeChoices(today: string): { key: "today" | "tomorrow" | "nextWeek"; day: string }[] {
  return [
    { key: "today", day: today },
    { key: "tomorrow", day: addDays(today, 1) },
    { key: "nextWeek", day: addDays(weekStart(today), 7) },
  ];
}
