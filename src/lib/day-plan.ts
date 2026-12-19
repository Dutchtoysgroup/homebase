import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import type { CurrentUser } from "./access";
import { AccessError } from "./access";
import { localParts } from "./automation-model";
import { myTasks } from "./databases";
import { carryOver, MAX_DAY_PLAN, parseDayPlan, planIdsFor, prunePlan, type DayPlan } from "./day-plan-model";

/** Mijn dag (1.60): jouw eigen lijst voor vandaag. Alleen jij ziet hem; deadlines en het bord veranderen niet. */

export async function getDayPlan(user: CurrentUser): Promise<DayPlan | null> {
  const [row] = await db.select({ plan: users.dayPlan }).from(users).where(eq(users.id, user.id));
  return parseDayPlan(row?.plan);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * De lijst opslaan. `day` is de dag van de browser (die kan vlak na middernacht een dag schelen met de server); verder
 * weg mag niet. Ids die niet (meer) in Mijn werk staan, vallen eraf.
 */
export async function setDayPlan(user: CurrentUser, ids: string[], day?: string): Promise<DayPlan> {
  const today = localParts(new Date()).day;
  const d = day ?? today;
  if (!DAY.test(d) || Math.abs(Date.parse(d) - Date.parse(today)) > 36 * 3600_000) throw new AccessError("Je kunt alleen je lijst voor vandaag plannen.");
  if (ids.length > MAX_DAY_PLAN) throw new AccessError(`Er kunnen maximaal ${MAX_DAY_PLAN} taken op Mijn dag.`);
  const open = new Set((await myTasks(user)).map((t) => t.id));
  const plan = { day: d, ids: prunePlan([...new Set(ids)], open) };
  await db.update(users).set({ dayPlan: plan }).where(eq(users.id, user.id));
  return plan;
}

/** Voor de API: de lijst van vandaag met titels, en wat er van een eerdere dag nog open staat. */
export async function dayPlanView(user: CurrentUser) {
  const today = localParts(new Date()).day;
  const [plan, tasks] = await Promise.all([getDayPlan(user), myTasks(user, { withImpact: true })]);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const describe = (id: string) => {
    const t = byId.get(id)!;
    return { id, title: t.title, kind: t.kind, deadline: t.day, ...(t.kind === "item" ? { board: t.databaseTitle, status: t.statusName, ...(t.waitingItems && { waitingItems: t.waitingItems }) } : {}) };
  };
  const ids = planIdsFor(plan, today).filter((id) => byId.has(id));
  const carry = carryOver(plan, today, new Set(byId.keys()));
  return { day: today, items: ids.map(describe), ...(carry.length ? { fromEarlier: { day: plan!.day, items: carry.map(describe) } } : {}) };
}
