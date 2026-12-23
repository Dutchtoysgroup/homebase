"use client";

import { useCallback, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check } from "lucide-react";
import { setTaskDone } from "@/app/actions";
import { getTaskChip, publishTaskChip, requestTaskChip, subscribeTaskChip } from "./task-chips";
import { Chip, formatDay } from "@/components/database/cells";
import { opslaan } from "@/components/opslaan";
import type { Option } from "@/lib/db-model";

/** Snel aan en weer uit: de tweede klik gaat pas naar de server als de eerste klaar is, zodat de laatste wint. */
const bezig = new Map<string, Promise<unknown>>();
function naElkaar<T>(id: string, doe: () => Promise<T>): Promise<T> {
  const p = (bezig.get(id) ?? Promise.resolve()).then(doe, doe);
  const klaar = () => bezig.get(id) === p && bezig.delete(id);
  bezig.set(id, p);
  p.then(klaar, klaar);
  return p;
}

/**
 * Live chip van een actiepunt in een notitie (4.4): vinkje, titel, status en deadline, altijd zoals het nu is.
 * Alle chips op het scherm halen hun gegevens samen op (per 40 ms, maximaal 200 tegelijk), opnieuw als het venster weer focus
 * krijgt en elke minuut. Klik op de titel: het itempaneel.
 */

function useTaskChip(id: string) {
  const subscribe = useCallback((listener: () => void) => subscribeTaskChip(id, listener), [id]);
  return useSyncExternalStore(subscribe, () => getTaskChip(id), () => undefined);
}

export function TaskChip({ targetId, label }: { targetId: string; label: string }) {
  const info = useTaskChip(targetId);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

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
  const toggle = () => {
    if (!info || info.missing || !info.editable) return;
    void opslaan({
      key: `task:${targetId}:done`,
      apply: () => publishTaskChip({ ...info, done: !done }),
      send: () => naElkaar(targetId, () => setTaskDone(targetId, !done)),
      failure: (r) => !r.ok && r.error,
      // Status en deadline kunnen meeveranderd zijn: de chip haalt zichzelf op.
      commit: () => requestTaskChip(targetId),
      revert: () => {
        publishTaskChip({ ...info, done });
        requestTaskChip(targetId);
      },
    });
  };

  return (
    <span className={"mention task-chip" + (done ? " is-done" : "")} contentEditable={false} data-task-id={targetId} data-verwijzing={targetId} data-verwijzing-label={title}>
      <button
        type="button"
        className="task-chip-check"
        role="checkbox"
        aria-checked={done}
        aria-label={done ? `${title}: weer openzetten` : `${title}: afvinken`}
        disabled={!info || info.missing || !info.editable}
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
