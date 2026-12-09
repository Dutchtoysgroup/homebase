"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { setClosureDaysAction } from "@/app/actions";
import { showToast } from "@/components/Toast";
import { t } from "@/lib/teksten";
import { DateInput } from "@/components/DateInput";

/**
 * Sluitingsdagen voor heel Homebase (fase 2b, R36), op de beheerpagina. Op borden met "Alleen werkdagen" tellen ze
 * niet mee, net als het weekend.
 */
export function ClosureDays({ initial }: { initial: { date: string; name: string }[] }) {
  const [days, setDays] = useState(initial.length ? initial : [{ date: "", name: "" }]);
  const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<{ date: string; name: string }>) => setDays((d) => d.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const save = async () => {
    setBusy(true);
    const r = await setClosureDaysAction(days.filter((d) => d.date)).catch(() => ({ ok: false as const, error: t("sluiting.mislukt") }));
    setBusy(false);
    if (!r.ok) return showToast(r.error, { error: true });
    setDays(r.days.length ? r.days : [{ date: "", name: "" }]);
    showToast(t("sluiting.opgeslagen", { n: r.days.length }));
  };
  return (
    <div className="closure-days">
      <ul>
        {days.map((d, i) => (
          <li key={i}>
            <DateInput value={d.date} aria-label={t("sluiting.datum")} onChange={(date) => set(i, { date })} />
            <input type="text" value={d.name} maxLength={80} placeholder={t("sluiting.naamVoorbeeld")} aria-label={t("sluiting.naam")} onChange={(e) => set(i, { name: e.target.value })} />
            <button type="button" className="btn ghost small" aria-label={t("sluiting.weg")} onClick={() => setDays((x) => x.filter((_, j) => j !== i))}>
              <Trash2 aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <div className="row">
        <button type="button" className="btn ghost small" onClick={() => setDays((x) => [...x, { date: "", name: "" }])}>
          <Plus aria-hidden /> {t("sluiting.erbij")}
        </button>
        <button type="button" className="btn primary small" disabled={busy} onClick={() => void save()}>{t("sluiting.opslaan")}</button>
      </div>
    </div>
  );
}
