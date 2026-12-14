"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertCircle, ArrowRight, Bell, CalendarClock, Check, ChevronDown, ChevronRight, CornerDownRight, Link2, MoreHorizontal, Pencil, Plus, Sun, Unlink } from "lucide-react";
import { t as tx } from "@/lib/teksten";
import { completeNoteTask, completionCheck, getMyWork, quickAddMyWork, renameMyWork, setTodoItem, undoCompleteNoteTask } from "@/app/actions";
import { DayLandscape } from "./DayLandscape";
import { ItemLink } from "@/components/ItemPanel";
import { ItemPicker } from "@/components/ItemPicker";
import { Popover } from "@/components/database/Popover";
import { showToast } from "@/components/Toast";
import { ROWS_CHANGED } from "@/components/database/useDatabase";
import { attempt, hasPending, isNetworkError, setOffline, setOnlineAgain } from "@/lib/sync-queue";
import type { Task } from "@/lib/databases";
import { myWorkCounts, myWorkSections, type MyWorkKey } from "@/lib/my-work-model";

type Filter = "all" | "item" | "todo";

const shortDate = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short" });
const shortDay = (day: string) => shortDate.format(new Date(`${day}T12:00:00`));

function greeting(hour: number) {
  if (hour < 6) return tx("overzicht.goedenacht");
  if (hour < 12) return tx("overzicht.goedemorgen");
  if (hour < 18) return tx("overzicht.goedemiddag");
  return tx("overzicht.goedenavond");
}

/** Typen werkt lokaal, ook als er honderden items opengeklapt zijn. */
function QuickTodo({ add, busy }: { add: (input: HTMLInputElement) => Promise<boolean>; busy: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [hasText, setHasText] = useState(false);
  useLayoutEffect(() => {
    if (inputRef.current?.value.trim()) setHasText(true);
  }, []);
  return (
    <form className="mw-add" onSubmit={(e) => {
      e.preventDefault();
      if (inputRef.current) void add(inputRef.current).then((saved) => { if (saved) setHasText(false); });
    }}>
      <Plus aria-hidden />
      <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
        ref={inputRef}
        onChange={(e) => setHasText(Boolean(e.currentTarget.value.trim()))}
        placeholder={tx("mijnWerk.voorbeeld")}
        aria-label={tx("mijnWerk.nieuw")}
        readOnly={busy}
      />
      <button type="submit" className="icon-btn" disabled={busy || !hasText} aria-label={tx("mijnWerk.toevoegen")} title={tx("mijnWerk.toevoegen")}>
        <ArrowRight aria-hidden />
      </button>
    </form>
  );
}

export function MyWork({ initial, today, hour = 12, unread, firstName, teamHref = "/borden", side }: { initial: Task[]; today: string; hour?: number; unread: number; firstName: string; teamHref?: string; side?: ReactNode }) {
  const [tasks, setTasks] = useState(initial);
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<Partial<Record<MyWorkKey, boolean>>>({});
  const [busy, setBusy] = useState(false);
  // Naam aanpassen in de rij, en een to-do toevoegen onder een item (1.50).
  const [editing, setEditing] = useState<string | null>(null);
  const [addingUnder, setAddingUnder] = useState<string | null>(null);
  const [subText, setSubText] = useState("");
  const [folded, setFolded] = useState<Set<string>>(() => new Set());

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
  // Heeft het bord meer statussen voor klaar (zoals Live en Volledig afgerond), dan kies je er een.
  const [confirming, setConfirming] = useState<{ id: string; message: string | null; options: { id: string; name: string; color?: string }[] } | null>(null);
  const tryComplete = async (t: Task) => {
    if (t.kind !== "item") return complete(t);
    const check = await completionCheck(t.id).catch(() => null);
    if (check && (check.message || check.doneOptions.length)) setConfirming({ id: t.id, message: check.message, options: check.doneOptions });
    else void complete(t);
  };

  const complete = async (t: Task, doneOption?: string) => {
    setConfirming(null);
    setTasks((cur) => cur.filter((x) => x.id !== t.id));
    try {
      const a = await attempt({ key: `done:${t.id}`, label: `${t.title || "Naamloos"} afvinken`, run: () => completeNoteTask(t.id, doneOption) });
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

  const rename = async (t: Task, value: string) => {
    setEditing(null);
    const title = value.trim();
    if (!title || title === t.title) return;
    setTasks((cur) => cur.map((x) => (x.id === t.id ? { ...x, title } : x)));
    const r = await renameMyWork(t.id, title).catch(() => null);
    if (!r?.ok) showToast(r?.error ?? tx("mijnWerk.naamNietGelukt"), { error: true });
    reload();
  };

  /** Een to-do bij een item zetten of eraf halen; met Ongedaan maken terug naar hoe het was. */
  const link = async (t: Task, item: { id: string; title: string } | null, undo = true) => {
    const before = t.forItemId ? { id: t.forItemId, title: t.forItemTitle ?? "" } : null;
    setTasks((cur) => cur.map((x) => (x.id === t.id ? { ...x, forItemId: item?.id ?? null, forItemTitle: item?.title ?? null } : x)));
    const r = await setTodoItem(t.id, item?.id ?? null).catch(() => null);
    if (!r?.ok) {
      showToast(r?.error ?? tx("bijItem.nietGelukt"), { error: true });
    } else if (undo) {
      const titel = t.title || "Naamloos";
      showToast(item ? tx("bijItem.gezet", { titel, item: item.title }) : tx("bijItem.losGemaakt", { titel }), {
        action: { label: "Ongedaan maken", run: () => void link({ ...t, forItemId: item?.id ?? null }, before, false) },
      });
    }
    reload();
  };

  const addTodo = async (input: HTMLInputElement, itemId?: string) => {
    const value = input.value.trim();
    if (!value || busy) return false;
    setBusy(true);
    try {
      const result = await quickAddMyWork(value, itemId, !hasPending());
      if (!result.ok) {
        showToast(result.error, { error: true });
        return false;
      }
      input.value = "";
      if (itemId) setSubText("");
      if (!result.tasks) reload();
      else if (!hasPending()) {
        setTasks(result.tasks);
        setOnlineAgain();
      }
      return true;
    } catch {
      showToast(tx("mijnWerk.toevoegenMislukt"), { error: true });
      reload();
      return false;
    } finally {
      setBusy(false);
    }
  };

  const startAdding = (itemId: string) => {
    setFolded((f) => {
      const next = new Set(f);
      next.delete(itemId);
      return next;
    });
    setSubText("");
    setAddingUnder(itemId);
  };

  const toggleFold = (itemId: string) =>
    setFolded((f) => {
      const next = new Set(f);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });

  /** Jouw to-do's onder een item (of onder een kopje voor een item dat niet aan jou is toegewezen). */
  const nested = (itemId: string, itemTitle: string, todos: Task[]) => {
    const isAdding = addingUnder === itemId;
    if (!todos.length && !isAdding) return null;
    if (folded.has(itemId) && !isAdding) return null;
    return (
      <ul className="mw-sub" aria-label={itemTitle}>
        {todos.map((t) => row(t, true))}
        {isAdding && (
          <li className="mw-row mw-subadd">
            <Plus aria-hidden />
            <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
              autoFocus
              key={itemId}
              defaultValue={subText}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") void addTodo(e.currentTarget, itemId);
                if (e.key === "Escape") setAddingUnder(null);
              }}
              onBlur={(e) => {
                if (!e.currentTarget.value.trim()) setAddingUnder(null);
                else setSubText(e.currentTarget.value);
              }}
              placeholder={tx("mijnWerk.todoBijItem", { item: itemTitle || "Naamloos" })}
              aria-label={tx("mijnWerk.todoBijItem", { item: itemTitle || "Naamloos" })}
              readOnly={busy}
            />
          </li>
        )}
      </ul>
    );
  };

  const foldButton = (itemId: string, count: number) =>
    count > 0 && (
      <button type="button" className="mw-fold" aria-expanded={!folded.has(itemId)} onClick={() => toggleFold(itemId)}>
        {folded.has(itemId) ? <ChevronRight aria-hidden /> : <ChevronDown aria-hidden />}
        {count === 1 ? tx("mijnWerk.todoOnder") : tx("mijnWerk.todosOnder", { n: count })}
      </button>
    );

  const addButton = (itemId: string, title: string) => (
    <button type="button" className="icon-btn mw-add-todo" title={`${tx("mijnWerk.todoErbij")}. ${tx("mijnWerk.todoErbijUitleg")}`} aria-label={`${tx("mijnWerk.todoErbij")}: ${title || "Naamloos"}`} onClick={() => startAdding(itemId)}>
      <Plus aria-hidden />
    </button>
  );

  const row = (t: Task, isNested = false, under: Task[] = []) => (
    <li key={t.id} className={`mw-row kind-${t.kind}` + (isNested ? " is-nested" : "")}>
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
        {editing === t.id ? (
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
            className="mw-title-input"
            autoFocus
            defaultValue={t.title}
            aria-label={tx("mijnWerk.naamVan", { titel: t.title || "Naamloos" })}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              // Enter bewaart via blur (zo wordt er maar één keer opgeslagen); Escape laat de oude naam staan.
              if (e.key === "Escape") e.currentTarget.dataset.cancel = "1";
              if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
            }}
            onBlur={(e) => (e.currentTarget.dataset.cancel ? setEditing(null) : void rename(t, e.currentTarget.value))}
          />
        ) : (
          <ItemLink id={t.id} className="mw-title">{t.title || "Naamloos"}</ItemLink>
        )}
        {!isNested && (
          <div className="mw-meta">
            {t.parentTitle && (
              <span className="mw-parent"><CornerDownRight aria-hidden /> {t.parentTitle}</span>
            )}
            {t.kind === "todo" && t.forItemId && (
              <ItemLink id={t.forItemId} className="mw-parent mw-for-item"><CornerDownRight aria-hidden /> {t.forItemTitle}</ItemLink>
            )}
            {t.kind === "item" && <span className="muted">{t.databaseTitle}{t.groupName ? ` · ${t.groupName}` : ""}</span>}
            {t.kind === "todo" && t.listName && <span className={`chip c-${t.listColor ?? "gray"}`}>{t.listName}</span>}
            {t.kind === "item" && foldButton(t.id, under.length)}
          </div>
        )}
      </div>
      {t.kind === "item" && (t.statusName ? <span className={`chip c-${t.statusColor ?? "gray"}`}>{t.statusName}</span> : <span className="chip c-gray mw-nostatus">{tx("mijnWerk.geenStatus")}</span>)}
      {t.day && <span className={"mw-day" + (t.day < today ? " late" : "")}>{t.day === today ? tx("datum.vandaag") : shortDay(t.day)}{t.time ? ` ${t.time}` : ""}</span>}
      {t.kind === "item" && addButton(t.id, t.title)}
      <RowMenu task={t} onRename={() => setEditing(t.id)} onAddTodo={() => startAdding(t.id)} onLink={(item) => void link(t, item)} />
      {confirming?.id === t.id && (
        <div className="mw-confirm" role="alert">
          {confirming.message && <span>{confirming.message}</span>}
          {confirming.options.length ? (
            <>
              <span>{tx("afvinken.welkeStatus")}</span>
              {confirming.options.map((o) => (
                <button key={o.id} type="button" className={`btn small chip c-${o.color ?? "gray"}`} onClick={() => void complete(t, o.id)}>{o.name}</button>
              ))}
            </>
          ) : (
            <button type="button" className="btn primary small" onClick={() => void complete(t)}>{tx("afvinken.toch")}</button>
          )}
          <button type="button" className="btn ghost small" onClick={() => setConfirming(null)}>{tx("afvinken.annuleren")}</button>
        </div>
      )}
      {t.kind === "item" && nested(t.id, t.title, under)}
    </li>
  );

  const now = new Date(`${today}T12:00:00`);
  return (
    <article className="page page-plain page-wide my-work">
      <header className="page-head mw-headline">
        <div>
          <p className="mw-date">
            {firstName && <span>{tx("mijnWerk.titel")}</span>}
            <time dateTime={today}>{now.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" })}</time>
          </p>
          <h1>{firstName ? `${greeting(hour)}, ${firstName}` : tx("mijnWerk.titel")}</h1>
          <div className="mw-strip" role="group" aria-label={tx("mijnWerk.dag")}>
            <span className={"mw-stat" + (counts.overdue ? " late" : "")}><AlertCircle aria-hidden /> <strong>{counts.overdue}</strong> {tx("mijnWerk.teLaat")}</span>
            <span className="mw-stat"><Sun aria-hidden /> <strong>{counts.today}</strong> {tx("mijnWerk.vandaag")}</span>
            <span className="mw-stat"><CalendarClock aria-hidden /> <strong>{counts.restOfWeek}</strong> {tx("overzicht.dezeWeekAantal")}</span>
            <button type="button" className="mw-stat" onClick={() => [...document.querySelectorAll<HTMLElement>(".mobile-bar .bell, .brand-row .bell")].find((bell) => bell.getClientRects().length)?.click()}>
              <Bell aria-hidden /> <strong>{unread}</strong> {unread === 1 ? tx("mijnWerk.melding") : tx("mijnWerk.meldingen")}
            </button>
          </div>
        </div>
        <DayLandscape hour={hour} />
      </header>

      <div className="mw-layout">
      <div className="mw-main-col">
      <div className="mw-bar">
        <div className="mw-filters" role="group" aria-label={tx("mijnWerk.toon")}>
          {([["all", tx("mijnWerk.alles"), counts.items + counts.todos], ["item", tx("mijnWerk.items"), counts.items], ["todo", tx("mijnWerk.todos"), counts.todos]] as const).map(([k, label, n]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {label} <span>{n}</span>
            </button>
          ))}
        </div>
        <QuickTodo add={addTodo} busy={busy} />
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
        // De twee periodes schuiven elke dag mee en lopen daardoor vaak over een zondag heen.
        const label = s.range ? shortDate.formatRange(new Date(s.range.start + "T12:00:00"), new Date(s.range.end + "T12:00:00")) : s.label;
        return (
          <section key={s.key} className={`mw-section mw-${s.key}`}>
            <h2>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [s.key]: !isOpen }))}>
                {isOpen ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />} {label} <span className="muted">{s.count}</span>
              </button>
            </h2>
            {isOpen && (
              <ul className="mw-list">
                {s.items.map((t) => row(t, false, s.under[t.id] ?? []))}
                {s.heads.map((h) => (
                  <li key={h.id} className="mw-row mw-head">
                    <span className="mw-head-icon" aria-hidden><Link2 /></span>
                    <div className="mw-main">
                      <ItemLink id={h.id} className="mw-title">{h.title}</ItemLink>
                      <div className="mw-meta">
                        <span className="muted">{tx("mijnWerk.itemKopje")}</span>
                        {foldButton(h.id, s.under[h.id]?.length ?? 0)}
                      </div>
                    </div>
                    {addButton(h.id, h.title)}
                    {nested(h.id, h.title, s.under[h.id] ?? [])}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      </div>
      {side}
      </div>
    </article>
  );
}

/** Het menu achter de puntjes in een rij: naam aanpassen, en to-do's bij een item (1.50). */
function RowMenu({ task, onRename, onAddTodo, onLink }: { task: Task; onRename: () => void; onAddTodo: () => void; onLink: (item: { id: string; title: string } | null) => void }) {
  const [picking, setPicking] = useState(false);
  if (!task.canEdit && task.kind === "item") return null;
  return (
    <Popover
      label={tx("mijnWerk.menu", { titel: task.title || "Naamloos" })}
      triggerClassName="icon-btn mw-menu"
      trigger={<MoreHorizontal aria-hidden />}
      width={picking ? 320 : 250}
      onClose={() => setPicking(false)}
    >
      {(close) =>
        picking ? (
          <ItemPicker
            current={task.forItemId}
            onPick={(item) => {
              close();
              onLink(item);
            }}
            onUnlink={() => {
              close();
              onLink(null);
            }}
          />
        ) : (
          <div className="menu">
            {task.canEdit && (
              <button type="button" className="menu-item" onClick={() => (close(), onRename())}>
                <Pencil aria-hidden /> {tx("mijnWerk.naamAanpassen")}
              </button>
            )}
            {task.kind === "item" && (
              <button type="button" className="menu-item" onClick={() => (close(), onAddTodo())}>
                <Plus aria-hidden /> {tx("mijnWerk.todoErbij")}
              </button>
            )}
            {task.kind === "todo" && task.canEdit && (
              <button type="button" className="menu-item" onClick={() => setPicking(true)}>
                <Link2 aria-hidden /> {task.forItemId ? tx("bijItem.ander") : tx("bijItem.zetten")}
              </button>
            )}
            {task.kind === "todo" && task.canEdit && task.forItemId && (
              <button type="button" className="menu-item" onClick={() => (close(), onLink(null))}>
                <Unlink aria-hidden /> {tx("bijItem.los")}
              </button>
            )}
          </div>
        )
      }
    </Popover>
  );
}
