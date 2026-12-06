/**
 * Overstapchecklist per bord (fase 7, plan 6.3). Na een import uit Monday staan de items erin, maar automatiseringen,
 * rechten en weergaven niet. Deze lijst zegt wat je nog opnieuw opzet. Puur (geen database), zodat het te testen is.
 *
 * - Wat Homebase zelf kan zien, vinkt vanzelf af (`auto`): het bord is gedeeld, er is meer dan één weergave, er is een
 *   deadlinekolom, er staat een automatisering op.
 * - De rest vink je zelf af. Een vanzelf-punt kun je ook zelf afvinken (bijvoorbeeld: dit bord blijft bewust privé).
 * - Punten uit het importlog (onbekende personen, kolommen die niet pasten, bijlagen die niet mee konden) staan er
 *   alleen als er iets was.
 */

export const CHECKLIST_ITEM_IDS = ["eigenaar", "delen", "personen", "kolommen", "bijlagen", "deadline", "weergaven", "automatiseringen", "collegas", "monday"] as const;
export type ChecklistItemId = (typeof CHECKLIST_ITEM_IDS)[number];

export type ChecklistSource = "monday" | "hand";

export interface ChecklistNotes {
  unknownPeople?: string[];
  skippedColumns?: { name: string; count: number }[];
  missingFiles?: string[];
}

/** Wat Homebase van het bord weet. */
export interface ChecklistFacts {
  /** Met hoeveel actieve mensen het bord gedeeld is, jijzelf meegeteld. */
  audience: number;
  views: number;
  hasDue: boolean;
  automations: number;
}

export interface ChecklistItem {
  id: ChecklistItemId;
  done: boolean;
  /** Vanzelf afgevinkt: Homebase ziet dat het geregeld is. */
  auto: boolean;
  /** Extra regels (namen, kolommen, bestanden), hooguit 10. */
  details?: string[];
  /** Hoeveel details er in totaal zijn (als dat er meer dan 10 zijn). */
  more?: number;
}

export interface ChecklistState {
  source: ChecklistSource;
  closed: boolean;
  items: ChecklistItem[];
  doneCount: number;
  total: number;
}

const MAX_DETAILS = 10;

function list(all: string[] | undefined) {
  if (!all?.length) return null;
  return { details: all.slice(0, MAX_DETAILS), more: all.length > MAX_DETAILS ? all.length : undefined };
}

/** Welke punten er voor dit bord gelden, met wat er vanzelf al klopt. */
export function checklistItems(input: { source: ChecklistSource; notes: ChecklistNotes; done: string[]; closed?: boolean; facts: ChecklistFacts }): ChecklistState {
  const { source, notes, facts } = input;
  const manual = new Set(input.done);
  const items: ChecklistItem[] = [];
  const add = (id: ChecklistItemId, auto = false, extra?: { details?: string[]; more?: number } | null) =>
    items.push({ id, auto, done: auto || manual.has(id), ...(extra?.details ? { details: extra.details } : {}), ...(extra?.more ? { more: extra.more } : {}) });

  add("eigenaar");
  add("delen", facts.audience > 1);
  const people = list(notes.unknownPeople);
  if (people) add("personen", false, people);
  const cols = list(notes.skippedColumns?.map((c) => `${c.name} (${c.count})`));
  if (cols) add("kolommen", false, cols);
  const files = list(notes.missingFiles);
  if (files) add("bijlagen", false, files);
  add("deadline", facts.hasDue);
  add("weergaven", facts.views > 1);
  add("automatiseringen", facts.automations > 0);
  add("collegas");
  if (source === "monday") add("monday");

  const doneCount = items.filter((i) => i.done).length;
  return { source, closed: Boolean(input.closed), items, doneCount, total: items.length };
}

/** Een punt afvinken of weer openzetten: de nieuwe lijst van zelf afgevinkte punten. */
export function toggleDone(done: string[], id: ChecklistItemId, on: boolean): string[] {
  const set = new Set(done.filter((d): d is ChecklistItemId => (CHECKLIST_ITEM_IDS as readonly string[]).includes(d)));
  if (on) set.add(id);
  else set.delete(id);
  return CHECKLIST_ITEM_IDS.filter((i) => set.has(i));
}

/** Wat de Monday-import in het log zet, als notities voor de checklist. */
export function notesFromImport(input: { unknownPeople: string[]; skipped: Record<string, number>; missingFiles: string[] }): ChecklistNotes {
  const notes: ChecklistNotes = {};
  if (input.unknownPeople.length) notes.unknownPeople = input.unknownPeople.slice(0, 200);
  const cols = Object.entries(input.skipped).map(([name, count]) => ({ name, count }));
  if (cols.length) notes.skippedColumns = cols.slice(0, 100);
  if (input.missingFiles.length) notes.missingFiles = input.missingFiles.slice(0, 200);
  return notes;
}
