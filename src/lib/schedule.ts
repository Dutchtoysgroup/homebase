import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { appSettings, boardBaselines, pages, users } from "@/db/schema";
import { AccessError, getPageAccess, type CurrentUser } from "./access";
import { can } from "./permissions";
import { isDeadlineColumn } from "./db-model";
import {
  baselineOf,
  baselineVariance,
  calendarFor,
  cascade,
  criticalPath,
  moveTo,
  planItems,
  scheduleConflicts,
  scheduleSetup,
  spanLength,
  toWorkday,
  type BaselineRows,
} from "./schedule-model";

/**
 * Planning op de server (fase 2b): sluitingsdagen voor heel Homebase, de basislijn van een bord, het rooster met het
 * kritieke pad, en een item verzetten met wat erop wacht. Voor de tijdlijn, de API en de MCP.
 */

// ---------------------------------------------------------------------------------------------
// Sluitingsdagen
// ---------------------------------------------------------------------------------------------

export interface ClosureDay {
  date: string;
  name: string;
}

const closureList = z
  .array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), name: z.string().trim().max(80).default("") }))
  .max(200);

let cache: { at: number; days: ClosureDay[] } | null = null;

/** De sluitingsdagen, gesorteerd. Een minuut in het geheugen, want de tijdlijn vraagt ze vaak. */
export async function closureDays(): Promise<ClosureDay[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.days;
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "closureDays"));
  const parsed = closureList.safeParse(row?.value ?? []);
  const days = parsed.success ? parsed.data : [];
  cache = { at: Date.now(), days };
  return days;
}

/** Sluitingsdagen vervangen (alleen beheerders). */
export async function setClosureDays(admin: CurrentUser, input: unknown): Promise<ClosureDay[]> {
  if (!admin.isAdmin) throw new AccessError("Alleen beheerders passen de sluitingsdagen aan.");
  const parsed = closureList.safeParse(input);
  if (!parsed.success) throw new AccessError("Geef de sluitingsdagen als lijst met datum (JJJJ-MM-DD) en naam, hooguit 200.");
  const byDate = new Map(parsed.data.map((d) => [d.date, d]));
  const days = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  await db
    .insert(appSettings)
    .values({ key: "closureDays", value: days, updatedBy: admin.id })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: days, updatedBy: admin.id, updatedAt: new Date() } });
  cache = null;
  return days;
}

// ---------------------------------------------------------------------------------------------
// Basislijn
// ---------------------------------------------------------------------------------------------

export interface Baseline {
  rows: BaselineRows;
  takenAt: string;
  takenBy: string;
}

async function loadBoard(user: CurrentUser, boardId: string) {
  const { getDatabase } = await import("./databases");
  // Gearchiveerde items (1.64) horen niet in de planning.
  return getDatabase(user, boardId, { lazyArchive: true });
}

/** De basislijn van een bord, alleen voor de items die jij ziet. */
export async function getBaseline(user: CurrentUser, boardId: string): Promise<Baseline | null> {
  const d = await loadBoard(user, boardId);
  const [row] = await db.select().from(boardBaselines).where(eq(boardBaselines.pageId, boardId));
  if (!row) return null;
  const visible = new Set(d.rows.map((r) => r.id));
  const [by] = await db.select({ name: users.name }).from(users).where(eq(users.id, row.takenBy));
  return { rows: Object.fromEntries(Object.entries(row.rows).filter(([id]) => visible.has(id))), takenAt: row.takenAt.toISOString(), takenBy: by?.name ?? "" };
}

/**
 * De huidige planning vastleggen als basislijn. Items die jij niet ziet (afgeschermde groepen), houden wat er stond.
 * Bewerkrecht op het bord is nodig.
 */
export async function saveBaseline(user: CurrentUser, boardId: string, dateProperty?: string | null): Promise<{ items: number }> {
  const access = await getPageAccess(user, boardId);
  if (!can.edit(access.level)) throw new AccessError("Je mag dit bord niet bewerken, dus ook geen basislijn vastleggen.");
  const d = await loadBoard(user, boardId);
  const setup = scheduleSetup(d.schema, boardId, dateProperty);
  if (!setup) throw new AccessError("Dit bord heeft geen datumkolom, dus er valt niets vast te leggen.");
  const current = baselineOf(planItems(d.rows, setup));
  const visible = new Set(d.rows.map((r) => r.id));
  const [old] = await db.select().from(boardBaselines).where(eq(boardBaselines.pageId, boardId));
  const kept = old ? Object.fromEntries(Object.entries(old.rows).filter(([id]) => !visible.has(id))) : {};
  const rows = { ...kept, ...current };
  await db
    .insert(boardBaselines)
    .values({ pageId: boardId, rows, takenBy: user.id })
    .onConflictDoUpdate({ target: boardBaselines.pageId, set: { rows, takenBy: user.id, takenAt: new Date() } });
  return { items: Object.keys(current).length };
}

/** De basislijn weghalen (volledige toegang, want hij geldt ook voor items die je misschien niet ziet). */
export async function clearBaseline(user: CurrentUser, boardId: string) {
  const access = await getPageAccess(user, boardId);
  if (!can.manage(access.level)) throw new AccessError("Alleen wie volledige toegang tot het bord heeft, kan de basislijn weghalen.");
  await db.delete(boardBaselines).where(eq(boardBaselines.pageId, boardId));
}

// ---------------------------------------------------------------------------------------------
// Rooster en verzetten
// ---------------------------------------------------------------------------------------------

/** De planning van een bord: per item de data, afhankelijkheden, speling, kritiek, mijlpaal en basislijn. */
export async function boardSchedule(user: CurrentUser, boardId: string, dateProperty?: string | null) {
  const d = await loadBoard(user, boardId);
  const setup = scheduleSetup(d.schema, boardId, dateProperty);
  if (!setup) throw new AccessError("Dit bord heeft geen datumkolom.");
  const cal = calendarFor(setup, setup.workdays ? (await closureDays()).map((c) => c.date) : []);
  const items = planItems(d.rows, setup);
  const cp = criticalPath(items, cal);
  const conflicts = scheduleConflicts(items, cal);
  const baseline = await getBaseline(user, boardId).catch(() => null);
  const titles = new Map(items.map((i) => [i.id, i.title]));
  return {
    boardId,
    title: d.title,
    dateColumn: setup.dateProp.name,
    workdays: setup.workdays,
    columns: { dependsOn: setup.depProp?.name ?? null, lag: setup.lagProp?.name ?? null, milestone: setup.milestoneProp?.name ?? null },
    start: items.reduce<string | null>((m, i) => (!m || i.start < m ? i.start : m), null),
    end: cp.end,
    baselineTakenAt: baseline?.takenAt ?? null,
    items: items.map((i) => ({
      id: i.id,
      title: i.title,
      start: i.start,
      end: i.end,
      duration: spanLength(i.start, i.end, cal),
      milestone: i.milestone,
      waitsOn: i.deps.map((id) => ({ id, title: titles.get(id) ?? "" })),
      lag: i.lag,
      slack: cp.slack.get(i.id) ?? null,
      critical: cp.critical.has(i.id),
      startsTooEarly: conflicts.has(i.id),
      baseline: baseline?.rows[i.id] ?? null,
      lateVsBaseline: baselineVariance(i, baseline?.rows[i.id], cal),
    })),
  };
}

/**
 * Een item verzetten (begin en/of eind), en wat erop wacht laten meeschuiven als `moveDependents` aan staat. Met
 * werkdagen valt een nieuw begin nooit in een weekend of op een sluitingsdag. Geeft terug wat er verschoof.
 */
export async function rescheduleItem(user: CurrentUser, rowId: string, input: { start?: string; end?: string; moveDependents?: boolean }) {
  // Besluit 13: het item en wat erachter aan schuift samen één bulkactie, in één keer terug te draaien.
  const { withActivityBatch } = await import("./activity-batch");
  return withActivityBatch(() => rescheduleChain(user, rowId, input));
}

async function rescheduleChain(user: CurrentUser, rowId: string, input: { start?: string; end?: string; moveDependents?: boolean }) {
  const [row] = await db.select({ parentId: pages.parentId, kind: pages.kind }).from(pages).where(eq(pages.id, rowId));
  if (!row || row.kind !== "row" || !row.parentId) throw new AccessError("Dit item bestaat niet (meer).");
  const boardId = row.parentId;
  const d = await loadBoard(user, boardId);
  const timeline = d.schema.views.find((v) => v.type === "timeline")?.dateProperty;
  const setup = scheduleSetup(d.schema, boardId, timeline);
  if (!setup) throw new AccessError("Dit bord heeft geen datumkolom.");
  const cal = calendarFor(setup, setup.workdays ? (await closureDays()).map((c) => c.date) : []);
  const items = planItems(d.rows, setup);
  const cur = items.find((i) => i.id === rowId);
  if (!d.rows.some((r) => r.id === rowId)) throw new AccessError("Dit item bestaat niet (meer).");
  const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
  const start = input.start ? day.parse(input.start) : cur?.start;
  if (!start) throw new AccessError("Geef een begindatum: dit item heeft nog geen datum.");
  let next: { start: string; end: string };
  if (input.start && !input.end && cur) next = moveTo(cur, start, cal);
  else {
    const s = toWorkday(start, cal);
    const e = input.end ? day.parse(input.end) : (cur?.end ?? s);
    next = { start: s, end: e < s ? s : e };
  }
  // Een deadline is één dag (#52): het eind telt.
  if (isDeadlineColumn(setup.dateProp)) next = { start: next.end, end: next.end };
  const { updateRow } = await import("./databases");
  const value = next.end === next.start ? { start: next.start } : { start: next.start, end: next.end };
  await updateRow(user, rowId, { props: { [setup.dateProp.id]: value } });
  const moved = input.moveDependents !== false && setup.depProp ? cascade(items, cal, rowId, next) : new Map();
  const titles = new Map(items.map((i) => [i.id, i.title]));
  const out: { id: string; title: string; start: string; end: string }[] = [];
  for (const [id, v] of moved) {
    await updateRow(user, id, { props: { [setup.dateProp.id]: v.end === v.start ? { start: v.start } : v } });
    out.push({ id, title: titles.get(id) ?? "", ...v });
  }
  return { item: { id: rowId, ...next }, moved: out };
}
