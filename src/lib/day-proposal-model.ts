import type { DayPlan } from "./day-plan-model";
import { carryOver, planIdsFor } from "./day-plan-model";
import type { Task } from "./databases";
import { addDays } from "./db-model";
import { withoutCoveredParents } from "./my-work-model";
import { isTeLaat } from "./te-laat";

/**
 * Dagstart (docs/ux-visie.md 4.2): een voorstel voor vandaag met bij elk punt de reden. Vaste regels, geen AI, en het
 * voorstel voert nooit iets vanzelf uit. Puur, voor het scherm, de API en de tests; de gegevens die niet in een taak
 * staan (wie wacht er op jou, hoe vaak is iets doorgeschoven) haalt day-proposal.ts op.
 */

/** Een vraag aan jou in een update waar je nog niet op reageerde. */
export type OpenQuestion = { author: string; at: string };

export type ProposalReason =
  | { kind: "question"; author: string; at: string }
  | { kind: "today" }
  /** Je zei vandaag: een herinnering of een geparkeerde to-do. `day` is de dag die je noemde. */
  | { kind: "reminder"; day: string }
  | { kind: "carried"; day: string }
  | { kind: "doing" }
  | { kind: "late"; day: string };

export type ProposalItem = { id: string; reason: ProposalReason };
export type DayProposal = { items: ProposalItem[]; rest: ProposalItem[]; late: string[] };

export const MAX_PROPOSAL = 5;
const MAX_LATE = 2;
/** Staan er zoveel op Mijn dag, dan is je dag al gepland en komt er geen kaart meer. */
export const PLANNED_DAY = 3;
/** Zo lang blijft een geparkeerde to-do "terug" nadat zijn dag voorbij is (na een weekend of vrije week). */
const BACK_DAYS = 7;
/** Vanaf zo vaak naar later geschoven, vraagt Doorlopen of je hem wilt parkeren. */
export const OFTEN_POSTPONED = 4;

const reminderDay = (t: Pick<Task, "reminder">) => t.reminder?.slice(0, 10) ?? null;

/** Geparkeerd: een eigen to-do zonder datum die je zelf op een latere dag terug wilt zien (een herinnering, T1). */
export function isParked(t: Task, today: string): boolean {
  const day = reminderDay(t);
  return t.kind === "todo" && !t.day && !t.parentId && day !== null && day > today;
}

/** Terug van geparkeerd: de dag die je noemde, als die net voorbij of vandaag is. */
export function backSince(t: Task, today: string): string | null {
  const day = reminderDay(t);
  return t.kind === "todo" && !t.day && day && day <= today && day > addDays(today, -BACK_DAYS) ? day : null;
}

/** Een later-voor-mij op iets met een datum: tot die dag slaat Doorlopen het over. Op het bord verandert niets. */
const waitsForMe = (t: Task, today: string) => (reminderDay(t) ?? "") > today;

/**
 * Het voorstel. De volgorde van de regels is de volgorde op de kaart; elke taak staat er één keer, met de belangrijkste
 * reden. Te laat hooguit twee keer: de rest gaat via Doorlopen. Wat al op Mijn dag staat, stellen we niet voor.
 */
export function dayProposal(tasks: Task[], opts: { today: string; plan: DayPlan | null; questions?: ReadonlyMap<string, OpenQuestion> }): DayProposal {
  const { today, plan, questions } = opts;
  const planned = new Set(planIdsFor(plan, today));
  // Een hoofditem waarvan jij een subitem doet, is geen eigen regel in Mijn werk en dus ook geen voorstel.
  const open = withoutCoveredParents(tasks).filter((t) => !planned.has(t.id));
  const free = open.filter((t) => !waitsForMe(t, today));
  const carried = new Set(carryOver(plan, today, new Set(free.map((t) => t.id))));
  const late = open.filter((t) => isTeLaat(t.day, today) && !waitsForMe(t, today)).sort((a, b) => a.day!.localeCompare(b.day!));

  const seen = new Set<string>();
  const all: ProposalItem[] = [];
  const add = (t: Task, reason: ProposalReason) => {
    if (seen.has(t.id)) return;
    seen.add(t.id);
    all.push({ id: t.id, reason });
  };
  // Oudste vraag eerst: die persoon wacht het langst.
  const asked = free.flatMap((t) => (questions?.has(t.id) ? [{ t, q: questions.get(t.id)! }] : [])).sort((a, b) => a.q.at.localeCompare(b.q.at));
  for (const { t, q } of asked) add(t, { kind: "question", ...q });
  const byWeight = (a: Task, b: Task) => (b.priority ?? 0) - (a.priority ?? 0) || (a.time ?? "~").localeCompare(b.time ?? "~");
  for (const t of free.filter((t) => t.day === today).sort(byWeight)) add(t, { kind: "today" });
  for (const t of free) {
    const day = reminderDay(t) === today ? today : backSince(t, today);
    if (day) add(t, { kind: "reminder", day });
  }
  for (const id of plan?.ids ?? []) if (carried.has(id)) add(free.find((t) => t.id === id)!, { kind: "carried", day: plan!.day });
  for (const t of free) if (t.statusGroup === "doing" && !isTeLaat(t.day, today) && (!t.day || t.day <= addDays(today, 7))) add(t, { kind: "doing" });
  // De nieuwste te late eerst: wat gisteren af moest, heeft meer kans dan iets van een maand geleden.
  const latest = [...late].reverse().sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0)).filter((t) => !seen.has(t.id)).slice(0, MAX_LATE);
  for (const t of latest) add(t, { kind: "late", day: t.day! });
  return { items: all.slice(0, MAX_PROPOSAL), rest: all.slice(MAX_PROPOSAL), late: late.map((t) => t.id) };
}
