"use client";

import { ItemLink } from "@/components/ItemPanel";
import { useCallback, useEffect, useState } from "react";
import { Undo2 } from "lucide-react";
import { getActivityAction, revertActivityAction } from "@/app/actions";
import type { ActivityEntry } from "@/lib/activity";
import { t } from "@/lib/teksten";
import { showToast } from "./Toast";

/**
 * Het activiteitenlog (4.6) van een item of een heel bord: wie wat wanneer aanpaste, nieuwste eerst, met per gewijzigd
 * veld een knop om het terug te zetten.
 */

const when = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleString("nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

export function ActivityList({ rowId, databaseId, onReverted }: { rowId?: string; databaseId?: string; onReverted?: () => void }) {
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(
    async (before?: string) => {
      const r = await getActivityAction({ rowId, databaseId }, before);
      if (!r.ok) return setError(r.error);
      setEntries((list) => (before ? [...(list ?? []), ...r.entries] : r.entries));
      setMore(r.entries.length === 50);
    },
    [rowId, databaseId],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const revert = async (e: ActivityEntry) => {
    setBusy(e.id);
    const r = await revertActivityAction(e.id);
    setBusy(null);
    if (!r.ok) return showToast(r.error, { error: true });
    showToast(t("activiteit.terugGedaan"), { success: true });
    onReverted?.();
    void load();
  };

  if (error) return <p className="muted">{error}</p>;
  if (!entries) return <p className="muted">Laden…</p>;
  if (!entries.length) return <p className="muted activity-empty">{t("activiteit.leeg")}</p>;
  return (
    <>
      <ol className="activity-list">
        {entries.map((e) => (
          <li key={e.id} className={`activity-${e.kind}`}>
            <span className="activity-text">
              {databaseId && (
                <>
                  <ItemLink id={e.rowId} className="activity-item">{e.rowTitle}</ItemLink>
                  {": "}
                </>
              )}
              {e.sentence}
            </span>
            <time className="activity-time" dateTime={e.at}>{when(e.at)}</time>
            {e.canRevert && (
              <button
                type="button"
                className="icon-btn activity-undo"
                disabled={busy === e.id}
                title={t("activiteit.terugzettenUitleg", { veld: e.field, van: e.from })}
                aria-label={t("activiteit.terugzettenUitleg", { veld: e.field, van: e.from })}
                onClick={() => void revert(e)}
              >
                <Undo2 aria-hidden />
              </button>
            )}
          </li>
        ))}
      </ol>
      {more && (
        <button type="button" className="btn ghost small" onClick={() => void load(entries[entries.length - 1]?.at)}>
          {t("activiteit.meer")}
        </button>
      )}
    </>
  );
}
