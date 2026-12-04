"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check } from "lucide-react";
import { setTaskDone, taskChipsAction } from "@/app/actions";
import type { TaskChipInfo } from "@/lib/action-items";
import { Chip, formatDay } from "@/components/database/cells";
import type { Option } from "@/lib/db-model";

/**
 * Live chip van een actiepunt in een notitie (4.4): vinkje, titel, status en deadline, altijd zoals het nu is.
 * Alle chips op het scherm halen hun gegevens samen op (één verzoek per 40 ms), opnieuw als het venster weer focus
 * krijgt en elke minuut. Klik op de titel: het itempaneel.
 */

const cache = new Map<string, TaskChipInfo>();
const listeners = new Set<() => void>();
let queued = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;
let version = 0;

const emit = () => {
  version++;
  for (const l of listeners) l();
};

function request(ids: Iterable<string>) {
  for (const id of ids) queued.add(id);
  if (timer) return;
  timer = setTimeout(async () => {
    timer = null;
    const batch = [...queued];
    queued = new Set();
    if (!batch.length) return;
    try {
      for (const info of await taskChipsAction(batch)) cache.set(info.id, info);
      emit();
    } catch {
      /* volgende ronde opnieuw */
    }
  }, 40);
}

let watching = false;
function watch() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  const refresh = () => {
    if (document.visibilityState === "visible" && cache.size) request(cache.keys());
  };
  window.addEventListener("focus", refresh);
  setInterval(refresh, 60_000);
}

function useTaskChip(id: string): TaskChipInfo | undefined {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => 0,
  );
  useEffect(() => {
    watch();
    if (!cache.has(id)) request([id]);
  }, [id]);
  return cache.get(id);
}

export function TaskChip({ targetId, label }: { targetId: string; label: string }) {
  const info = useTaskChip(targetId);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);

  if (info?.missing) {
    return (
      <span className="mention task-chip task-chip-missing" contentEditable={false} title="Deze taak is weg, of je kunt er niet bij.">
        {label}
      </span>
    );
  }
  const done = info?.done ?? false;
  const title = info?.title ?? label;

  const open = () => {
    const next = new URLSearchParams(params.toString());
    next.set("item", targetId);
    router.push(`${pathname}?${next.toString()}`, { scroll: false });
  };
  const toggle = async () => {
    if (!info || info.missing || !info.editable || busy) return;
    setBusy(true);
    cache.set(targetId, { ...info, done: !done });
    emit();
    const r = await setTaskDone(targetId, !done).catch(() => ({ ok: false as const, error: "Het lukte niet. Probeer het opnieuw." }));
    if (!r.ok) window.alert(r.error);
    request([targetId]);
    setBusy(false);
  };

  return (
    <span className={"mention task-chip" + (done ? " is-done" : "")} contentEditable={false} data-task-id={targetId}>
      <button
        type="button"
        className="task-chip-check"
        role="checkbox"
        aria-checked={done}
        aria-label={done ? `${title}: weer openzetten` : `${title}: afvinken`}
        disabled={!info || info.missing || !info.editable || busy}
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggle}
      >
        {done && <Check size={11} strokeWidth={3} aria-hidden />}
      </button>
      <button type="button" className="task-chip-title" onMouseDown={(e) => e.preventDefault()} onClick={open} title={info ? `Openen (${info.database.title})` : "Openen"}>
        {title}
      </button>
      {info?.status && !done && <Chip option={{ name: info.status.name, color: info.status.color as Option["color"] }} />}
      {info?.due && !done && <span className="task-chip-due">{formatDay(info.due)}</span>}
      {info && <span className="task-chip-db">{info.database.title}</span>}
    </span>
  );
}
