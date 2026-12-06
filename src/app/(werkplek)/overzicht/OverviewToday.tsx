"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, CornerDownRight } from "lucide-react";
import { completeNoteTask, completionCheck, undoCompleteNoteTask } from "@/app/actions";
import { itemHref } from "@/components/ItemPanel";
import { showToast } from "@/components/Toast";
import { attempt } from "@/lib/sync-queue";
import type { Task } from "@/lib/databases";
import { t } from "@/lib/teksten";

/**
 * Vandaag op Overzicht: wat te laat is en wat vandaag moet, af te vinken zoals in Mijn werk (bij een item eerst vragen
 * als afvinken ook anderen raakt of er subitems open staan, R38).
 */
export function OverviewToday({ tasks, today, more }: { tasks: Task[]; today: string; more: number }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState<{ id: string; message: string } | null>(null);
  const shown = tasks.filter((x) => !hidden.has(x.id));

  const complete = async (task: Task) => {
    setConfirming(null);
    setHidden((h) => new Set(h).add(task.id));
    const titel = task.title || "Naamloos";
    try {
      const a = await attempt({ key: `done:${task.id}`, label: t("overzicht.afvinken", { titel }), run: () => completeNoteTask(task.id) });
      if (a.queued) {
        showToast(t("verbinding.afgevinktOffline", { titel }));
        return;
      }
      const r = a.result;
      showToast(r.next ? t("overzicht.afgevinktVolgende", { titel }) : t("overzicht.afgevinkt", { titel }), {
        action: {
          label: t("overzicht.ongedaan"),
          run: () =>
            void undoCompleteNoteTask(task.id, r.undo).then(() => {
              setHidden((h) => {
                const next = new Set(h);
                next.delete(task.id);
                return next;
              });
              router.refresh();
            }),
        },
      });
    } catch {
      setHidden((h) => {
        const next = new Set(h);
        next.delete(task.id);
        return next;
      });
      showToast(t("overzicht.afvinkenMislukt"), { error: true });
    }
    router.refresh();
  };

  const tryComplete = async (task: Task) => {
    if (task.kind !== "item") return complete(task);
    const message = await completionCheck(task.id).catch(() => null);
    if (message) setConfirming({ id: task.id, message });
    else void complete(task);
  };

  if (!shown.length) {
    return (
      <p className="widget-empty">
        {t("overzicht.vandaagLeeg")} <Link href="/mijn-werk">{t("overzicht.taakToevoegen")}</Link>
      </p>
    );
  }
  return (
    <>
      <ul className="widget-list ov-today">
        {shown.map((task) => (
          <li key={task.id}>
            <div className="ov-task">
              <button
                type="button"
                className={"tt-check" + (task.kind === "item" ? " square" : "")}
                aria-label={t("overzicht.afvinken", { titel: task.title || "Naamloos" })}
                disabled={!task.canEdit}
                title={task.canEdit ? undefined : t("overzicht.magNiet")}
                onClick={() => void tryComplete(task)}
              >
                <Check aria-hidden />
              </button>
              <Link href={itemHref(task.id)} scroll={false} className="grow ov-task-title">
                {task.title || "Naamloos"}
                {(task.parentTitle || task.kind === "item") && (
                  <span className="muted sub">
                    {task.parentTitle ? (
                      <>
                        <CornerDownRight aria-hidden className="ov-sub-icon" /> {task.parentTitle} ·{" "}
                      </>
                    ) : null}
                    {task.kind === "item" ? task.databaseTitle : task.listName}
                  </span>
                )}
              </Link>
              {task.day && task.day < today && <span className="chip c-red">{t("werkblok.teLaat")}</span>}
              {task.time && <span className="muted num">{task.time}</span>}
            </div>
            {confirming?.id === task.id && (
              <div className="mw-confirm" role="alert">
                <span>{confirming.message}</span>
                <button type="button" className="btn primary small" onClick={() => void complete(task)}>{t("afvinken.toch")}</button>
                <button type="button" className="btn ghost small" onClick={() => setConfirming(null)}>{t("afvinken.annuleren")}</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {more > 0 && (
        <Link href="/mijn-werk" className="ov-more">{t("overzicht.nogMeer", { n: more })}</Link>
      )}
    </>
  );
}
