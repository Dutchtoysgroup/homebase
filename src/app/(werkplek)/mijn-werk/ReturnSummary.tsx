"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, CalendarClock, Sun } from "lucide-react";
import { dismissReturnAction, returnSummaryAction } from "@/app/actions";
import { ItemLink } from "@/components/ItemPanel";
import { showToast } from "@/components/Toast";
import { announceNotificationsRead } from "@/lib/notification-events";
import type { Task } from "@/lib/databases";
import type { ReturnChange, ReturnProject } from "@/lib/return-summary";
import { addDays } from "@/lib/db-model";
import { t } from "@/lib/teksten";

const dayFormat = new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", dateStyle: "medium" });
const timeFormat = new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", timeStyle: "short" });

function dateLabel(value: string | null) {
  if (!value) return t("terug.geenDatum");
  const day = dayFormat.format(new Date(value.slice(0, 10) + "T12:00Z"));
  return value.includes("T") ? day + " " + value.slice(11, 16) : day;
}

function Change({ change }: { change: ReturnChange }) {
  if (change.kind === "deadline") return <p><strong>{t("terug.deadline")}</strong> {dateLabel(change.from)} → {dateLabel(change.to)}</p>;
  if (change.kind === "decision") return <p><strong>{t("besluit.titel")}</strong> {change.text}<br />{t("besluit.reden")} · {change.reason}</p>;
  return <p><strong>{t("terug.vraag", { naam: change.author })}</strong> {change.text}</p>;
}

type Props = {
  today: string;
  departure?: string | null;
  tasks: Task[];
  planned: string[];
  onPlan: (task: Task) => void;
  /** Open of dicht houdt Mijn werk bij: zonder afwezigheid staat de knop in de kop (MW-14). */
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function ReturnSummary({ today, departure, tasks, planned, onPlan, open, onOpenChange: setOpen }: Props) {
  const [since, setSince] = useState<string>();
  const [projects, setProjects] = useState<ReturnProject[]>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    returnSummaryAction(since).then(result => {
      if (!cancelled) setProjects(result.projects);
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [open, since, retry]);
  const reset = () => { setFailed(false); setProjects(undefined); };
  const dismiss = async () => {
    if (!departure) return;
    setSaving(true);
    try {
      // De vragen die hier stonden, heb je gelezen: hun meldingen ook (besluit 1).
      const shown = (projects ?? []).flatMap(p => p.items.flatMap(i => i.changes.flatMap(c => c.kind === "question" ? [c.commentId] : [])));
      const r = await dismissReturnAction(departure, shown.slice(0, 1000));
      announceNotificationsRead(r.readNotifications);
      setOpen(false);
    } catch { showToast(t("terug.fout"), { error: true }); }
    finally { setSaving(false); }
  };
  const start = departure ? new Date(departure) : null;
  const day = start ? start.toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" }) : addDays(today, -7);
  const byId = new Map(tasks.map(task => [task.id, task]));
  return (
    <section className="mw-return">
      <button type="button" className="btn ghost small" aria-expanded={open} onClick={() => { reset(); setOpen(!open); }}>
        <CalendarClock aria-hidden /> {t("terug.titel")}
        {open ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
      </button>
      {open && <div className="mw-return-panel">
        <div className="mw-return-head">
          <label>{t("terug.vanaf")} <input type="date" value={since ?? day} max={today}
            onChange={e => { if (e.target.validity.valid) { reset(); setSince(e.target.value || undefined); } }} /></label>
          {start && !since && <span className="muted">{t("terug.vertrek", { dag: dayFormat.format(start), tijd: timeFormat.format(start) })}</span>}
          {departure && <button type="button" className="btn small" disabled={saving || !projects} onClick={dismiss}>{t("terug.klaar")}</button>}
        </div>
        <p className="muted">{t("terug.uitleg")}</p>
        {failed ? <p role="alert">{t("terug.fout")} <button type="button" className="btn small" onClick={() => { reset(); setRetry(n => n + 1); }}>{t("terug.opnieuw")}</button></p>
          : !projects ? <p role="status">{t("terug.laden")}</p>
          : projects.length === 0 ? <p role="status">{t("terug.leeg")}</p> : null}
        {projects?.map(project => <details key={project.boardId} open={projects.length <= 3}>
          <summary>{project.title || t("terug.naamloos")} ({project.items.length})</summary>
          {project.items.map(item => {
            const task = byId.get(item.pageId);
            const title = item.title || t("terug.naamloos");
            return <div key={item.pageId} className="mw-return-item">
              <div>
                {project.boardId === item.pageId ? <Link href={`/p/${item.pageId}#materialen`}>{title}</Link>
                  : <ItemLink id={item.pageId} updates={item.changes.some(c => c.kind !== "deadline")}>{title}</ItemLink>}
                {item.changes.map((change, i) => <Change key={i} change={change} />)}
              </div>
              {task && (planned.includes(item.pageId) ? <span className="muted">{t("terug.gepland")}</span>
                : <button type="button" className="btn small" onClick={() => onPlan(task)}><Sun aria-hidden /> {t("mijnDag.zetten")}</button>)}
            </div>;
          })}
        </details>)}
      </div>}
    </section>
  );
}
