"use client";

import { ItemLink } from "@/components/ItemPanel";
import { useCallback, useEffect, useState } from "react";
import { Undo2 } from "lucide-react";
import { getActivityAction, revertActivityAction, revertActivityBatchAction } from "@/app/actions";
import type { ActivityEntry } from "@/lib/activity";
import { groupByBatch } from "@/lib/activity-model";
import { t } from "@/lib/teksten";
import { showToast } from "./Toast";

/**
 * Het activiteitenlog (4.6) van een item of een heel bord: wie wat wanneer aanpaste, nieuwste eerst, met per gewijzigd
 * veld een knop om het terug te zetten. Op een bord staan de regels van één bulkactie samen, met één knop om alles in
 * één keer terug te draaien (besluit 13).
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

  const revertBatch = async (batchId: string) => {
    setBusy(batchId);
    const r = await revertActivityBatchAction(batchId);
    setBusy(null);
    if (!r.ok) return showToast(r.error, { error: true });
    // Wat niet terugging (intussen gewijzigd, geen recht): de eerste noemen we, zoals "Kim wijzigde dit daarna".
    const first = r.notReverted.find((l) => l.reason !== "alTerug");
    const detail = first ? ` ${first.rowTitle}${first.field ? ` · ${first.field}` : ""}: ${first.sentence}` : "";
    if (!r.restored) showToast(t("activiteit.batch.niets") + detail);
    else if (r.skipped) showToast(t("activiteit.batch.deels", { n: r.restored, m: r.skipped }) + detail);
    else showToast(t("activiteit.batch.klaar", { n: r.restored }), { success: true });
    if (r.restored) onReverted?.();
    void load();
  };

  const entry = (e: ActivityEntry) => (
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
  );

  if (error) return <p className="muted">{error}</p>;
  if (!entries) return <p className="muted">Laden…</p>;
  if (!entries.length) return <p className="muted activity-empty">{t("activiteit.leeg")}</p>;
  return (
    <>
      <ol className="activity-list">
        {databaseId
          ? groupByBatch(entries).map((g) => {
              const [head] = g.entries;
              if (!g.batchId || !head) return g.entries.map(entry);
              const items = new Set(g.entries.map((e) => e.rowId)).size;
              const label =
                items > 1 ? t("activiteit.batch.kop", { wie: head.actorName, n: items }) : t("activiteit.batch.kop1", { wie: head.actorName, n: g.entries.length });
              return (
                <li key={`b-${g.batchId}`} className="activity-batch">
                  <div className="activity-batch-head">
                    <span className="activity-text">{label}</span>
                    <time className="activity-time" dateTime={head.at}>{when(head.at)}</time>
                    {head.canRevertBatch && (
                      <button
                        type="button"
                        className="icon-btn activity-undo"
                        disabled={busy === g.batchId}
                        title={`${t("activiteit.batch.alles")}: ${t("activiteit.batch.allesUitleg")}`}
                        aria-label={t("activiteit.batch.alles")}
                        onClick={() => void revertBatch(g.batchId!)}
                      >
                        <Undo2 aria-hidden />
                      </button>
                    )}
                  </div>
                  <ol className="activity-list activity-batch-list">{g.entries.map(entry)}</ol>
                </li>
              );
            })
          : entries.map(entry)}
      </ol>
      {more && (
        <button type="button" className="btn ghost small" onClick={() => void load(entries[entries.length - 1]?.at)}>
          {t("activiteit.meer")}
        </button>
      )}
    </>
  );
}
