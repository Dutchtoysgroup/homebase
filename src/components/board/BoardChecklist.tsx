"use client";

import { useEffect, useState } from "react";
import { Check, ListChecks, Zap } from "lucide-react";
import { boardChecklistAction, closeBoardChecklistAction, setBoardChecklistItemAction } from "@/app/actions";
import type { BoardChecklist } from "@/lib/board-checklist";
import type { ChecklistItemId } from "@/lib/board-checklist-model";
import { Popover } from "@/components/database/Popover";
import { t, type TekstKey } from "@/lib/teksten";

/**
 * De overstapchecklist in de bordkop (fase 7, plan 6.3): een knopje met de voortgang, en daaronder de lijst. Wat
 * Homebase zelf ziet, staat vanzelf aangevinkt; de rest vink je zelf af. Bij openen haalt hij de stand opnieuw op
 * (je kunt intussen gedeeld of een weergave gemaakt hebben).
 */
export function ChecklistChip({ boardId, checklist, onChange, onAutomations }: { boardId: string; checklist: BoardChecklist; onChange: (c: BoardChecklist | null) => void; onAutomations: () => void }) {
  const allDone = checklist.doneCount === checklist.total;
  return (
    <Popover
      label={t("overstap.titel")}
      triggerClassName={`mb-checklist-chip${allDone ? " done" : ""}`}
      width={380}
      trigger={
        <>
          <ListChecks aria-hidden /> <span>{t("overstap.chip", { klaar: checklist.doneCount, totaal: checklist.total })}</span>
        </>
      }
    >
      {(close) => (
        <ChecklistPanel
          boardId={boardId}
          checklist={checklist}
          onChange={onChange}
          onAutomations={() => {
            close();
            onAutomations();
          }}
          onClosed={close}
        />
      )}
    </Popover>
  );
}

function ChecklistPanel({ boardId, checklist, onChange, onAutomations, onClosed }: { boardId: string; checklist: BoardChecklist; onChange: (c: BoardChecklist | null) => void; onAutomations: () => void; onClosed: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void boardChecklistAction(boardId).then((r) => r.ok && onChange(r.checklist));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alleen bij openen
  }, [boardId]);
  const run = async (p: Promise<{ ok: true; checklist: BoardChecklist } | { ok: false; error: string }>) => {
    setBusy(true);
    setError(null);
    const r = await p.finally(() => setBusy(false));
    if (r.ok) onChange(r.checklist);
    else setError(r.error);
    return r.ok;
  };
  const toggle = (id: ChecklistItemId, done: boolean) => {
    // Meteen tonen, daarna de stand van de server.
    onChange({
      ...checklist,
      items: checklist.items.map((i) => (i.id === id ? { ...i, done: i.auto || done } : i)),
      doneCount: checklist.items.filter((i) => (i.id === id ? i.auto || done : i.done)).length,
    });
    void run(setBoardChecklistItemAction(boardId, id, done));
  };
  const allDone = checklist.doneCount === checklist.total;
  return (
    <div className="mb-checklist">
      <p className="muted small">{checklist.source === "monday" ? t("overstap.uitleg") : t("overstap.uitlegHand")}</p>
      <div className="mb-checklist-bar" aria-hidden>
        <span style={{ width: `${Math.round((checklist.doneCount / Math.max(1, checklist.total)) * 100)}%` }} />
      </div>
      <ul>
        {checklist.items.map((item) => (
          <li key={item.id} className={item.done ? "is-done" : undefined}>
            <label>
              <input
                type="checkbox"
                checked={item.done}
                disabled={busy || item.auto || !checklist.canManage}
                onChange={(e) => toggle(item.id, e.target.checked)}
              />
              <span>
                <b>{t(`overstap.${item.id}` as TekstKey)}</b>
                {item.auto && (
                  <span className="mb-checklist-auto">
                    <Check aria-hidden /> {t("overstap.vanzelf")}
                  </span>
                )}
                <span className="muted small">{t(`overstap.${item.id}.uitleg` as TekstKey)}</span>
              </span>
            </label>
            {item.details && (
              <ul className="mb-checklist-details">
                {item.details.map((d) => <li key={d}>{d}</li>)}
                {item.more && <li className="muted">{t("overstap.enMeer", { aantal: item.more - item.details.length })}</li>}
              </ul>
            )}
            {item.id === "automatiseringen" && !item.done && (
              <button type="button" className="btn small" onClick={onAutomations}>
                <Zap aria-hidden /> {t("overstap.openAutomatiseren")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {allDone && <p className="muted small">{t("overstap.allesKlaar")}</p>}
      {checklist.canManage && (
        <button
          type="button"
          className={allDone ? "btn primary" : "btn ghost"}
          disabled={busy}
          onClick={() => void run(closeBoardChecklistAction(boardId, true)).then((ok) => ok && onClosed())}
        >
          {allDone ? t("overstap.sluiten") : t("overstap.sluitenOpen")}
        </button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
