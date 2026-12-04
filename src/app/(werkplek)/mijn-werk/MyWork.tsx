"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Bell, Check, ChevronDown, ChevronRight, CornerDownRight, Plus, Sun } from "lucide-react";
import { t as tx } from "@/lib/teksten";
import { completeNoteTask, completionCheck, getMyWork, quickAddMyWork, undoCompleteNoteTask } from "@/app/actions";
import { itemHref } from "@/components/ItemPanel";
import { showToast } from "@/components/Toast";
import { ROWS_CHANGED } from "@/components/database/useDatabase";
import { attempt, hasPending, isNetworkError, setOffline, setOnlineAgain } from "@/lib/sync-queue";
import type { Task } from "@/lib/databases";
import { myWorkCounts, myWorkSections, type MyWorkKey } from "@/lib/my-work-model";

type Filter = "all" | "item" | "todo";

const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("nl-NL", { day: "numeric", month: "short" });

export function MyWork({ initial, today, unread, firstName, teamHref = "/overzicht" }: { initial: Task[]; today: string; unread: number; firstName: string; teamHref?: string }) {
  const [tasks, setTasks] = useState(initial);
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<Partial<Record<MyWorkKey, boolean>>>({});
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => {
    // Afgevinkt zonder verbinding (R49): niet opnieuw laden tot het is aangekomen, anders komt het terug.
    if (hasPending()) return;
    getMyWork().then(
      (fresh) => {
        if (!hasPending()) setTasks(fresh);
        setOnlineAgain();
      },
      (e) => isNetworkError(e) && setOffline(),
    );
  }, []);
  useEffect(() => {
    const refresh = () => document.visibilityState === "visible" && reload();
    window.addEventListener(ROWS_CHANGED, reload);
    window.addEventListener("focus", refresh);
    const t = setInterval(refresh, 60_000);
    return () => {
      window.removeEventListener(ROWS_CHANGED, reload);
      window.removeEventListener("focus", refresh);
      clearInterval(t);
    };
  }, [reload]);

  const shown = useMemo(() => (filter === "all" ? tasks : tasks.filter((t) => t.kind === filter)), [tasks, filter]);
  const sections = useMemo(() => myWorkSections(shown, today), [shown, today]);
  const counts = useMemo(() => myWorkCounts(tasks, today), [tasks, today]);

  // R38: bij een item eerst vragen als afvinken ook anderen raakt of er subitems open staan.
  const [confirming, setConfirming] = useState<{ id: string; message: string } | null>(null);
  const tryComplete = async (t: Task) => {
    if (t.kind !== "item") return complete(t);
    const message = await completionCheck(t.id).catch(() => null);
    if (message) setConfirming({ id: t.id, message });
    else void complete(t);
  };

  const complete = async (t: Task) => {
    setConfirming(null);
    setTasks((cur) => cur.filter((x) => x.id !== t.id));
    try {
      const a = await attempt({ key: `done:${t.id}`, label: `${t.title || "Naamloos"} afvinken`, run: () => completeNoteTask(t.id) });
      if (a.queued) {
        showToast(tx("verbinding.afgevinktOffline", { titel: t.title || "Naamloos" }));
        return;
      }
      const r = a.result;
      showToast(r.next ? `"${t.title || "Naamloos"}" afgevinkt; de volgende keer staat klaar` : `"${t.title || "Naamloos"}" afgevinkt`, {
        action: { label: "Ongedaan maken", run: () => void undoCompleteNoteTask(t.id, r.undo).then(reload) },
      });
    } catch {
      showToast("Afvinken is niet gelukt.", { error: true });
    }
    reload();
  };

  const add = async () => {
    const value = text.trim();
    if (!value || busy) return;
    setBusy(true);
    try {
      const r = await quickAddMyWork(value);
      if (!r.ok) showToast(r.error, { error: true });
      else setText("");
    } catch {
      showToast("Toevoegen is niet gelukt.", { error: true });
    }
    setBusy(false);
    reload();
  };

  const now = new Date(`${today}T12:00:00`);
  return (
    <article className="page page-plain page-wide my-work">
      <header className="page-head">
        <h1>Mijn werk</h1>
        <p className="muted">
          {firstName ? `${firstName}, ` : ""}
          {now.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" })}
        </p>
      </header>

      <div className="mw-strip" role="list" aria-label="Je dag">
        <span role="listitem" className={"mw-stat" + (counts.overdue ? " late" : "")}><AlertCircle aria-hidden /> <strong>{counts.overdue}</strong> te laat</span>
        <span role="listitem" className="mw-stat"><Sun aria-hidden /> <strong>{counts.today}</strong> vandaag</span>
        {/* Opent de meldingen (de bel bovenaan de zijbalk). */}
        <button type="button" role="listitem" className="mw-stat" onClick={() => document.querySelector<HTMLElement>(".brand-row button, .brand-row [role='button']")?.click()}>
          <Bell aria-hidden /> <strong>{unread}</strong> ongelezen {unread === 1 ? "melding" : "meldingen"}
        </button>
      </div>

      <div className="mw-bar">
        <div className="mw-add">
          <Plus aria-hidden />
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void add()}
            placeholder="Nieuwe to-do, bijvoorbeeld: Briefing sturen morgen !!"
            aria-label="Nieuwe to-do"
            disabled={busy}
          />
        </div>
        <div className="segmented" role="tablist" aria-label="Wat tonen">
          {([["all", "Alles"], ["item", `Items (${counts.items})`], ["todo", `To-do's (${counts.todos})`]] as const).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={filter === k} className={"btn ghost small" + (filter === k ? " active" : "")} onClick={() => setFilter(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {sections.length === 0 && (
        <div className="empty-state">
          {filter === "item" ? tx("mijnWerk.leegFilterItems") : filter === "todo" ? tx("mijnWerk.leegFilterTodos") : tx("mijnWerk.leeg")}
          {filter !== "todo" && (
            <Link href={teamHref} className="btn small">{tx("mijnWerk.leegKnop")}</Link>
          )}
        </div>
      )}

      {sections.map((s) => {
        const isOpen = open[s.key] ?? !s.collapsed;
        return (
          <section key={s.key} className={`mw-section mw-${s.key}`}>
            <h2>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [s.key]: !isOpen }))}>
                {isOpen ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />} {s.label} <span className="muted">{s.items.length}</span>
              </button>
            </h2>
            {isOpen && (
              <ul className="mw-list">
                {s.items.map((t) => (
                  <li key={t.id} className={`mw-row kind-${t.kind}`}>
                    <button
                      type="button"
                      className={"tt-check" + (t.kind === "item" ? " square" : "")}
                      aria-label={`${t.title || "Naamloos"} afvinken`}
                      disabled={!t.canEdit}
                      title={t.canEdit ? (t.kind === "item" ? "Afvinken: de status gaat naar klaar" : "Afvinken") : "Je mag dit item niet aanpassen"}
                      onClick={() => void tryComplete(t)}
                    >
                      <Check aria-hidden />
                    </button>
                    <div className="mw-main">
                      <Link href={itemHref(t.id)} scroll={false} className="mw-title">{t.title || "Naamloos"}</Link>
                      <div className="mw-meta">
                        {t.parentTitle && (
                          <span className="mw-parent"><CornerDownRight aria-hidden /> {t.parentTitle}</span>
                        )}
                        {t.kind === "item" && <span className="muted">{t.databaseTitle}{t.groupName ? ` · ${t.groupName}` : ""}</span>}
                        {t.kind === "todo" && t.listName && <span className={`chip c-${t.listColor ?? "gray"}`}>{t.listName}</span>}
                      </div>
                    </div>
                    {t.kind === "item" && (t.statusName ? <span className={`chip c-${t.statusColor ?? "gray"}`}>{t.statusName}</span> : <span className="chip c-gray mw-nostatus">Geen status</span>)}
                    {t.day && <span className={"mw-day" + (t.day < today ? " late" : "")}>{t.day === today ? "Vandaag" : shortDay(t.day)}{t.time ? ` ${t.time}` : ""}</span>}
                    {confirming?.id === t.id && (
                      <div className="mw-confirm" role="alert">
                        <span>{confirming.message}</span>
                        <button type="button" className="btn primary small" onClick={() => void complete(t)}>{tx("afvinken.toch")}</button>
                        <button type="button" className="btn ghost small" onClick={() => setConfirming(null)}>{tx("afvinken.annuleren")}</button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </article>
  );
}
