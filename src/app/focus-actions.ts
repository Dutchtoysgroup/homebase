"use server";

import { z } from "zod";
import { AccessError } from "@/lib/access";
import { requireUser } from "@/lib/session";
import * as focus from "@/lib/focus";
import type { FocusSnapshot } from "@/lib/focus";
import type { FocusSettings } from "@/lib/focus-model";

/**
 * Focus (pomodoro) vanuit de browser. Fouten die voor de gebruiker bedoeld zijn (zoals "er loopt al een focus")
 * komen als tekst terug; Next verbergt anders de melding.
 */
export type FocusResult<T = object> = ({ ok: true; focus: FocusSnapshot } & T) | { ok: false; error: string };

const id = z.uuid();

async function safe<T extends object>(fn: () => Promise<{ focus: FocusSnapshot } & T>): Promise<FocusResult<T>> {
  try {
    return { ok: true, ...(await fn()) };
  } catch (e) {
    if (e instanceof AccessError) return { ok: false, error: e.message };
    throw e;
  }
}

export async function getFocusAction() {
  const user = await requireUser();
  return safe(async () => ({ focus: await focus.getFocus(user) }));
}

export async function startFocusAction(input: { mode?: "pomo" | "stopwatch"; pageId?: string | null }) {
  const user = await requireUser();
  const i = z.object({ mode: z.enum(["pomo", "stopwatch"]).optional(), pageId: id.nullable().optional() }).strict().parse(input);
  return safe(async () => ({ focus: await focus.startFocus(user, i) }));
}

export async function pauseFocusAction() {
  const user = await requireUser();
  return safe(async () => ({ focus: await focus.pauseFocus(user) }));
}

export async function resumeFocusAction() {
  const user = await requireUser();
  return safe(async () => ({ focus: await focus.resumeFocus(user) }));
}

export async function stopFocusAction() {
  const user = await requireUser();
  return safe(() => focus.stopFocus(user));
}

export async function skipBreakAction() {
  const user = await requireUser();
  return safe(async () => ({ focus: await focus.skipBreak(user) }));
}

export async function finishFocusPhaseAction(startedAt: string) {
  const user = await requireUser();
  const s = z.iso.datetime().parse(startedAt);
  return safe(() => focus.finishFocusPhase(user, s));
}

export async function setFocusTaskAction(pageId: string | null) {
  const user = await requireUser();
  return safe(async () => ({ focus: await focus.setFocusTask(user, pageId === null ? null : id.parse(pageId)) }));
}

export async function saveFocusSettingsAction(patch: Partial<FocusSettings>) {
  const user = await requireUser();
  const p = z
    .object({
      focusMinutes: z.number().int(),
      shortBreakMinutes: z.number().int(),
      longBreakMinutes: z.number().int(),
      longBreakEvery: z.number().int(),
      autoStartBreak: z.boolean(),
      autoStartFocus: z.boolean(),
      dailyGoal: z.number().int(),
      endSound: z.boolean(),
      ambient: z.enum(["none", "klok", "regen", "ruis"]),
      notify: z.boolean(),
      menuBar: z.boolean(),
    })
    .partial()
    .strict()
    .parse(patch);
  return safe(async () => ({ focus: await focus.saveFocusSettings(user, p) }));
}

export async function focusRecordsAction(before?: string) {
  const user = await requireUser();
  return focus.listFocusRecords(user, { before: before ? z.iso.datetime().parse(before) : undefined });
}

export async function deleteFocusRecordAction(recordId: string) {
  const user = await requireUser();
  return safe(async () => (await focus.deleteFocusRecord(user, id.parse(recordId)), { focus: await focus.getFocus(user) }));
}

/** Open taken om aan te focussen (uit Notities & taken), op deadline. */
export async function focusTasksAction(query?: string) {
  const user = await requireUser();
  const q = z.string().max(100).optional().parse(query);
  try {
    const { listNotes } = await import("@/lib/notes");
    const r = await listNotes(user, { query: q, limit: 400 });
    return r.notes
      .filter((n) => n.type === "task")
      .slice(0, 60)
      .map((n) => ({ id: n.id, title: n.title, list: n.list, deadline: n.deadline }));
  } catch (e) {
    if (e instanceof AccessError) return [];
    throw e;
  }
}

/** Een focusrecord achteraf toevoegen. Tijden als ISO (de browser rekent de ingevulde lokale tijd om). */
export async function addFocusRecordAction(input: { startedAt: string; endedAt: string; mode: "pomo" | "stopwatch"; pageId: string | null }) {
  const user = await requireUser();
  const i = z
    .object({ startedAt: z.iso.datetime(), endedAt: z.iso.datetime(), mode: z.enum(["pomo", "stopwatch"]), pageId: id.nullable() })
    .strict()
    .parse(input);
  return safe(() => focus.addFocusRecord(user, i));
}

/** Records voor de grafieken van een periode (dagen als JJJJ-MM-DD; de browser deelt ze zelf in). */
export async function focusChartAction(from: string, to: string) {
  const user = await requireUser();
  const d = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
  return focus.focusChartRecords(user, d.parse(from), d.parse(to));
}
