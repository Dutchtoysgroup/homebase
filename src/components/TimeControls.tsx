"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Clock, Square, Trash2 } from "lucide-react";
import { deleteTimeEntryAction, herstelAction, logTimeAction, stopTimerAction } from "@/app/actions";
import { vandaag } from "@/lib/datum";
import { t } from "@/lib/teksten";
import { herstelStep, timeEntryStep } from "@/lib/undo-steps";
import { showToast } from "./Toast";
import { offerUndo } from "./UndoLayer";
import { DateInput } from "@/components/DateInput";

export function StopRunning() {
  const router = useRouter();
  return (
    <button
      type="button"
      className="btn small"
      style={{ marginLeft: "auto" }}
      onClick={async () => {
        await stopTimerAction();
        window.dispatchEvent(new Event("homebase:timer"));
        router.refresh();
      }}
    >
      <Square aria-hidden /> Stoppen
    </button>
  );
}

/**
 * Tijd weghalen in het urenoverzicht. Besluit 47: geen vraag vooraf, maar een melding met Ongedaan maken (dezelfde
 * minuten op dezelfde dag, met dezelfde notitie). Een timer die nog liep, loopt daarna weer vanaf hetzelfde begin.
 */
export function DeleteTimeEntry({ entry }: { entry: { id: string; pageId: string; endedAt: string | null; seconds: number; day: string; note: string | null } }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={t("ongedaan2.tijd.weghalen")}
      onClick={async () => {
        const after = () => {
          if (!entry.endedAt) window.dispatchEvent(new Event("homebase:timer"));
          router.refresh();
        };
        const r = await deleteTimeEntryAction(entry.id);
        if (!r.ok) return showToast(r.error, { error: true });
        const step = timeEntryStep(entry, { log: logTimeAction, after }) ?? herstelStep(r.bon, t("ongedaan2.tijd.timerTerug"), "uren", { herstel: herstelAction, after });
        if (step) offerUndo(t(entry.endedAt ? "ongedaan2.tijd.weg" : "ongedaan2.tijd.timerWeg"), step);
        after();
      }}
    >
      <Trash2 aria-hidden />
    </button>
  );
}

/** Op de pagina van een item: tijd achteraf invullen. */
export function LogTime({ rowId }: { rowId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const today = vandaag();
  if (!open)
    return (
      <button type="button" className="btn ghost small" onClick={() => setOpen(true)}>
        <Clock aria-hidden /> Tijd invullen
      </button>
    );
  return (
    <form
      className="row log-time"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const minutes = Number(f.get("uren") || 0) * 60 + Number(f.get("minuten") || 0);
        const r = await logTimeAction(rowId, minutes, String(f.get("dag")), String(f.get("notitie") || ""));
        if (!r.ok) return showToast(r.error, { error: true });
        showToast("Tijd ingevuld.");
        setOpen(false);
        router.refresh();
      }}
    >
      <DateInput name="dag" defaultValue={today} aria-label="Dag" required />
      <input type="number" name="uren" min={0} max={24} placeholder="uur" aria-label="Uren" />
      <input type="number" name="minuten" min={0} max={59} placeholder="min" aria-label="Minuten" />
      <input name="notitie" maxLength={300} placeholder="Notitie (optioneel)" aria-label="Notitie" />
      <button type="submit" className="btn primary small">Opslaan</button>
      <button type="button" className="btn ghost small" onClick={() => setOpen(false)}>Annuleren</button>
    </form>
  );
}
