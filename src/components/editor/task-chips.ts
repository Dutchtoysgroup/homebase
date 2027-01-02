"use client";

import { visibleInterval } from "@/lib/visible-interval";
import { taskChipsAction } from "@/app/actions";
import { MAX_TASK_CHIPS, type TaskChipInfo } from "@/lib/task-chip-model";

type Entry = { listeners: Set<() => void>; info?: TaskChipInfo; version: number };
const active = new Map<string, Entry>();
const queue = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;
let stopPolling: (() => void) | null = null;
let version = 0;

export const getTaskChip = (id: string) => active.get(id)?.info;

export function publishTaskChip(info: TaskChipInfo) {
  const entry = active.get(info.id);
  if (!entry) return;
  entry.version = ++version;
  if (JSON.stringify(entry.info) === JSON.stringify(info)) return;
  entry.info = info;
  for (const listener of entry.listeners) listener();
}

async function flush() {
  timer = null;
  const ids = [...queue];
  queue.clear();
  for (let i = 0; i < ids.length; i += MAX_TASK_CHIPS) {
    const batch = ids.slice(i, i + MAX_TASK_CHIPS).filter(id => active.has(id));
    if (!batch.length) continue;
    const request = ++version;
    for (const id of batch) active.get(id)!.version = request;
    try {
      for (const info of await taskChipsAction(batch)) {
        // Een oudere aanvraag mag het afvinken of een heropende notitie niet overschrijven.
        if (active.get(info.id)?.version === request) publishTaskChip(info);
      }
    } catch {
      // Volgende ronde opnieuw. De overige groepen kunnen wel door.
    }
  }
}

export function requestTaskChip(id: string) {
  if (!active.has(id)) return;
  queue.add(id);
  timer ??= setTimeout(flush, 40);
}

function refresh() {
  for (const id of active.keys()) requestTaskChip(id);
}

export function subscribeTaskChip(id: string, listener: () => void) {
  stopPolling ??= visibleInterval(60_000, refresh, refresh);
  let entry = active.get(id);
  if (!entry) {
    entry = { listeners: new Set(), version: ++version };
    active.set(id, entry);
    requestTaskChip(id);
  }
  entry.listeners.add(listener);
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size) return;
    active.delete(id);
    queue.delete(id);
    if (!active.size) {
      stopPolling?.();
      stopPolling = null;
      if (timer) clearTimeout(timer);
      timer = null;
    }
  };
}
