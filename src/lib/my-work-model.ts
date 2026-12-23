import { addDays, weekStart } from "./db-model";
import { leesDag } from "./datum";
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
 * - To-do's bij een item (1.50): een to-do staat onder zijn item, ook met een eigen datum (die staat er dan achter),
 *   tenzij hij daar verstopt zou raken (zie nestTodos). Staat het item zelf niet in de lijst (niet aan jou toegewezen, of
 *   weggefilterd), dan krijgt het onder Zonder datum een kopje met de to-do's zonder datum eronder.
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
  /** To-do's onder hun item, per item-id (1.50): zonder datum, of met een datum die daar niet verstopt raakt. */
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
/** Later en Zonder datum beginnen dicht, met een teller; de rest staat open. */
export const startsClosed = (key: MyWorkKey) => key === "later" || key === "none";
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
 * To-do's bij een item (1.50): welke to-do's onder hun item komen te staan, en bij welk item. De rest blijft gewoon een
 * eigen regel.
 *
 * Een to-do met een eigen datum blijft ook bij zijn item staan, met die datum erachter (MW-12). Behalve als hij daar
 * verstopt zou raken: valt zijn dag in een eerder vak dan het item, en is hij te laat of van vandaag (of staat het item in
 * een vak dat dicht begint), dan staat hij in dat eerdere vak, met de naam van het item erbij. Hetzelfde als het item zelf
 * niet in je lijst staat: dan is er geen regel om onder te staan, en telt zijn eigen dag.
 */
export function nestTodos(tasks: Task[], today: string, planned: ReadonlySet<string> = new Set()): { top: Task[]; under: Map<string, Task[]>; heads: { id: string; title: string }[] } {
  const bucket = dayBucket(today);
  const place = (t: Task): MyWorkKey => (planned.has(t.id) ? "plan" : bucket(t.day));
  const present = new Map(tasks.filter((t) => t.kind === "item").map((t) => [t.id, place(t)]));
  const hidden = (own: MyWorkKey, item: MyWorkKey) =>
    MY_WORK_ORDER.indexOf(own) < MY_WORK_ORDER.indexOf(item) && (own === "overdue" || own === "today" || startsClosed(item));
  const under = new Map<string, Task[]>();
  const heads = new Map<string, string>();
  const top: Task[] = [];
  for (const t of tasks) {
    const item = t.forItemId ? present.get(t.forItemId) : undefined;
    // Een to-do die je op Mijn dag hebt gezet, is daar een eigen regel.
    if (t.kind !== "todo" || !t.forItemId || planned.has(t.id) || (t.day && (item === undefined || hidden(place(t), item)))) {
      top.push(t);
      continue;
    }
    if (item === undefined) heads.set(t.forItemId, t.forItemTitle || "Naamloos");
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
  const { top, under, heads } = nestTodos(listed(tasks), today, new Set(order.keys()));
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
    return { key, label: MY_WORK_LABELS[key], range, collapsed: startsClosed(key), items, under: sectionUnder, heads: sectionHeads, subtasks, count };
  }).filter((s, _i, all) => s.count > 0 || (s.key === "plan" && planIds !== undefined && all.some((x) => x.count > 0)));
}

/** Alles wat in een vak staat, in de volgorde op het scherm: elk item met de to-do's eronder. */
export function sectionTasks(s: Pick<MyWorkSection, "items" | "under" | "heads">): Task[] {
  return [...s.items.flatMap((t) => [t, ...(s.under[t.id] ?? [])]), ...s.heads.flatMap((h) => s.under[h.id] ?? [])];
}

/** In welk vak een taak staat, ook als hij onder een item hangt (bijvoorbeeld vlak na het toevoegen). */
export function sectionOf(id: string, tasks: Task[], today: string, planIds?: string[]): MyWorkKey | null {
  return myWorkSections(tasks, today, planIds).find((s) => sectionTasks(s).some((t) => t.id === id))?.key ?? null;
}

/** Wat er in het vak Te laat echt te laat is: ook de to-do's onder een item, maar niet die zonder datum. */
export function lateTasks(s: Pick<MyWorkSection, "items" | "under" | "heads">, today: string): Task[] {
  return sectionTasks(s).filter((t) => isTeLaat(t.day, today));
}

/** Kwam dit gisteren of vandaag bij je: gemaakt, of aan jou toegewezen? */
export function isNew(t: Pick<Task, "addedAt">, today: string): boolean {
  return (leesDag(t.addedAt)?.day ?? "") >= addDays(today, -1);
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
 * De strook bovenaan: hoeveel is er te laat, hoeveel moet vandaag en hoeveel de komende 7 dagen (Morgen en het vak
 * erna samen, MW-16). Eén telregel met de vakken (MW-15): de strook telt wat je in het vak ziet, dus ook de to-do's
 * onder een item in dat vak, en niet wat je op Mijn dag hebt gezet (dat staat in zijn eigen vak). Zo zeggen "8 te laat"
 * en "Te laat 8" hetzelfde.
 */
export function myWorkCounts(tasks: Task[], today: string, planIds?: string[]) {
  const counts = { overdue: 0, today: 0, nextDays: 0, items: 0, todos: 0 };
  for (const task of listed(tasks)) {
    if (task.kind === "item") counts.items++;
    else counts.todos++;
  }
  for (const s of myWorkSections(tasks, today, planIds)) {
    if (s.key === "overdue") counts.overdue = s.count;
    else if (s.key === "today") counts.today = s.count;
    else if (s.key === "tomorrow" || s.key === "week") counts.nextDays += s.count;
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
