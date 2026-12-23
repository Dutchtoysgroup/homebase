"use client";

import { ItemLink, openItem } from "@/components/ItemPanel";
import { useCallback, useEffect, useRef, useState } from "react";
import { Undo2 } from "lucide-react";
import { getActivityAction, revertActivitiesAction, revertActivityAction, revertActivityBatchAction } from "@/app/actions";
import { announceRowsChanged } from "@/components/database/useDatabase";
import type { ActivityEntry } from "@/lib/activity";
import { groupActivity, type ActivityGroup } from "@/lib/activity-model";
import { amsterdam, kort, vandaag } from "@/lib/datum";
import { t } from "@/lib/teksten";
import { conflictTekst } from "@/lib/undo-conflict";
import { must } from "@/lib/undo-steps";
import { showToast } from "./Toast";
import { offerUndo, useUndoScope } from "./UndoLayer";

/**
 * Het activiteitenlog (4.6) van een item of een heel bord: wie wat wanneer aanpaste, nieuwste eerst, met per gewijzigd
 * veld een knop om het terug te zetten. Op een bord ("Geschiedenis van dit bord") staan de regels van één bulkactie
 * samen (besluit 13), en ook wat iemand kort na elkaar deed, met één knop "Zet je 23 wijzigingen van 14:02 terug".
 * Terugzetten is zelf ook een stap: met Ongedaan maken staat het er weer zoals het was.
 */

const when = (iso: string) => {
  const { day, time } = amsterdam(new Date(iso));
  const today = vandaag();
  return day === today ? time : `${kort(day, day.slice(0, 4) !== today.slice(0, 4))}, ${time}`;
};

/** `onOpen`: je gaat naar een item (het venster eromheen kan dicht). */
export function ActivityList({ rowId, databaseId, onReverted, onOpen }: { rowId?: string; databaseId?: string; onReverted?: () => void; onOpen?: () => void }) {
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Wat nu wordt teruggezet: een tweede klik op dezelfde knop doet niets. */
  const running = useRef(new Set<string>());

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
  const refresh = () => {
    onReverted?.();
    void load();
  };
  const scope = `activiteit:${rowId ?? databaseId}`;
  useUndoScope(scope, { reload: refresh });

  const once = async (key: string, fn: () => Promise<void>) => {
    if (running.current.has(key)) return;
    running.current.add(key);
    try {
      await fn();
    } catch {
      showToast(t("ongedaan.mislukt"), { error: true });
    } finally {
      running.current.delete(key);
    }
  };

  /** Teruggezet: een melding met Ongedaan maken, en één stap op de stapel (ook als dit venster weer dicht is). */
  const reverted = (text: string, revertBatchId: string | null) => {
    if (!revertBatchId) return showToast(text, { success: true });
    offerUndo(text, {
      label: t("activiteit.weerZoals"),
      scope,
      run: async () => {
        const back = await must(revertActivityBatchAction(revertBatchId));
        announceRowsChanged();
        const conflicts = back.notReverted.flatMap((l) =>
          l.changedBy && l.changedAt ? [{ rowId: l.rowId, property: "", left: null, who: { by: l.changedBy, at: l.changedAt, mine: false } }] : [],
        );
        return { restored: back.restored, skipped: back.skipped, conflicts, reload: true };
      },
    }, { success: true });
  };

  const show = (id: string) => ({ label: t("ongedaanBord.bekijk"), run: () => (onOpen?.(), openItem(id)) });

  const revert = (e: ActivityEntry) =>
    once(e.id, async () => {
      const r = await revertActivityAction(e.id);
      if (!r.ok) return showToast(r.error, { error: true });
      if (r.reverted) reverted(t("activiteit.terugGedaan"), r.revertBatchId);
      else if (r.changedBy && r.changedAt) showToast(conflictTekst({ by: r.changedBy, at: r.changedAt, mine: false }), databaseId ? { action: show(e.rowId) } : {});
      else showToast(r.sentence);
      refresh();
    });

  const revertGroup = (g: ActivityGroup<ActivityEntry>) =>
    once(g.batchId ?? g.entries[0]!.id, async () => {
      const r = g.batchId ? await revertActivityBatchAction(g.batchId) : await revertActivitiesAction(g.ids ?? []);
      if (!r.ok) return showToast(r.error, { error: true });
      // Wat niet terugging (intussen gewijzigd, geen recht): de eerste noemen we, zoals "Kim wijzigde dit daarna".
      const first = r.notReverted.find((l) => l.reason !== "alTerug");
      const detail = first ? ` ${first.rowTitle}${first.field ? ` · ${first.field}` : ""}: ${first.sentence}` : "";
      if (!r.restored) showToast(t("activiteit.batch.niets") + detail, first ? { action: show(first.rowId) } : {});
      else reverted(r.skipped ? t("activiteit.batch.deels", { n: r.restored, m: r.skipped }) + detail : t("activiteit.batch.klaar", { n: r.restored }), r.revertBatchId);
      refresh();
    });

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
          title={t("activiteit.terugzettenUitleg", { veld: e.field, van: e.from })}
          aria-label={t("activiteit.terugzettenUitleg", { veld: e.field, van: e.from })}
          onClick={() => void revert(e)}
        >
          <Undo2 aria-hidden />
        </button>
      )}
    </li>
  );

  const group = (g: ActivityGroup<ActivityEntry>) => {
    const head = g.entries[0]!;
    if (!g.batchId && !g.ids) return entry(head);
    const items = new Set(g.entries.map((e) => e.rowId)).size;
    const n = head.batchSize ?? g.entries.length;
    const label = g.ids
      ? t("activiteit.groepKop", { wie: head.actorName, n })
      : items > 1
        ? t("activiteit.batch.kop", { wie: head.actorName, n: Math.max(items, items === g.entries.length ? n : 0) })
        : t("activiteit.batch.kop1", { wie: head.actorName, n });
    return (
      <li key={`b-${g.batchId ?? head.id}`} className="activity-batch">
        <div className="activity-batch-head">
          <span className="activity-text">{label}</span>
          <time className="activity-time" dateTime={head.at}>{when(head.at)}</time>
        </div>
        {(g.ids || head.canRevertBatch) && (
          <button type="button" className="btn ghost small activity-group-undo" title={t("activiteit.zetTerugUitleg")} onClick={() => void revertGroup(g)}>
            <Undo2 aria-hidden /> {head.mine ? t("activiteit.zetJeTerug", { n, tijd: when(head.at) }) : t("activiteit.zetTerugVan", { n, wie: head.actorName })}
          </button>
        )}
        <ol className="activity-list activity-batch-list">{g.entries.map(entry)}</ol>
      </li>
    );
  };

  if (error) return <p className="muted">{error}</p>;
  if (!entries) return <p className="muted">Laden…</p>;
  if (!entries.length) return <p className="muted activity-empty">{t("activiteit.leeg")}</p>;
  return (
    <>
      <ol className="activity-list">
        {databaseId ? groupActivity(entries).map(group) : entries.map(entry)}
      </ol>
      {more && (
        <button type="button" className="btn ghost small" onClick={() => void load(entries[entries.length - 1]?.at)}>
          {t("activiteit.meer")}
        </button>
      )}
    </>
  );
}
