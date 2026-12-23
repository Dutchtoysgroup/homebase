"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  CalendarArrowUp,
  CalendarX2,
  Check,
  CircleCheck,
  CircleDashed,
  CornerUpRight,
  ExternalLink,
  Flag,
  Hourglass,
  Inbox,
  Link2,
  NotebookText,
  Pin,
  PinOff,
  SquareCheckBig,
  Sun,
  Sunrise,
  Trash2,
} from "lucide-react";
import { SnelRij } from "@/components/SnelRij";
import { addDays, type Option } from "@/lib/db-model";
import { postponeChoices } from "@/lib/my-work-model";
import { dueDay, listKind, PRIORITY_NAMES, type NoteItem, type Priority } from "@/lib/notes-model";

/**
 * Menu onder de rechtermuisknop op een notitie of taak (of Shift+F10 / de menutoets). Wat erin staat, hangt af van wat
 * het is: een taak heeft afvinken en snelle datums, een notitie niet; vastzetten en verplaatsen kan alleen in je
 * Notities; wat je niet mag bewerken, kun je alleen openen of de link kopiëren.
 */

export interface NoteMenuActions {
  toggleDone: () => void;
  setDue: (day: string | null) => void;
  /** Morgen en Volgende week uit de snelle rij: met een melding, want de to-do kan uit de lijst verdwijnen. */
  verzet: (day: string) => void;
  mijnDag: () => void;
  setPriority: (p: Priority) => void;
  togglePin: () => void;
  moveTo: (optionId: string | null) => void;
  openPage: () => void;
  copyLink: () => void;
  focus: () => void;
  remove: () => void;
}

export interface NoteMenuCaps {
  edit: boolean;
  /** Afvinken en een datum (taken, en notities in Postvak In: een datum maakt er een taak van). */
  dates: boolean;
  priority: boolean;
  pin: boolean;
  /** De lijsten waarheen je kunt verplaatsen (alleen in je Notities), of null. */
  lists: Option[] | null;
  remove: boolean;
  /** Focus (pomodoro) starten op deze taak. */
  focus: boolean;
}

export function NoteMenu({
  item,
  anchor,
  today,
  caps,
  actions,
  onClose,
  zonderLijst = "Postvak In",
}: {
  item: NoteItem;
  anchor: { x: number; y: number };
  today: string;
  caps: NoteMenuCaps;
  actions: NoteMenuActions;
  onClose: (refocus: boolean) => void;
  /** Hoe "geen lijst" heet. */
  zonderLijst?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [view, setView] = useState<"main" | "move">("main");
  const width = 260;

  useLayoutEffect(() => {
    const h = panel.current?.offsetHeight ?? 0;
    const left = Math.max(8, Math.min(anchor.x, window.innerWidth - width - 8));
    const top = anchor.y + h > window.innerHeight - 8 ? Math.max(8, anchor.y - h) : anchor.y;
    setPos({ top, left });
  }, [anchor, view]);

  // Focus op het eerste item; pijltjes lopen door alles wat je kunt kiezen.
  const focusables = () => [...(panel.current?.querySelectorAll<HTMLElement>("[data-mi]:not([disabled]), .snelrij-knop:not([disabled])") ?? [])];
  useEffect(() => {
    focusables()[0]?.focus();
  }, [view]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => !panel.current?.contains(e.target as Node) && !(e.target as Element).closest?.("[data-nested-pop]") && onClose(false);
    const onAway = () => onClose(false);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("resize", onAway);
    window.addEventListener("blur", onAway);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", onAway);
      window.removeEventListener("blur", onAway);
    };
  }, [onClose]);

  const run = (fn: () => void) => () => {
    onClose(true);
    fn();
  };

  const onKey = (e: React.KeyboardEvent) => {
    const list = focusables();
    const i = list.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") next = (i + 1) % list.length;
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") next = (i - 1 + list.length) % list.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = list.length - 1;
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (view === "move") setView("main");
      else onClose(true);
      return;
    } else if (e.key === "Tab") return onClose(true);
    else return;
    e.preventDefault();
    e.stopPropagation();
    list[next]?.focus();
  };

  const isTask = item.kind === "task";
  const day = dueDay(item.due);
  const morgen = addDays(today, 1);
  const nextMonday = postponeChoices(today).find((c) => c.key === "nextWeek")!.day;
  // Een open to-do krijgt bovenaan dezelfde snelle rij als in Mijn werk; Morgen en Volgende week staan dan daar.
  const snel = caps.edit && caps.dates && isTask && !item.done;
  const alle: { label: string; day: string | null; icon: React.ReactNode }[] = [
    { label: "Vandaag", day: today, icon: <Sun aria-hidden /> },
    { label: "Morgen", day: morgen, icon: <Sunrise aria-hidden /> },
    { label: "Volgende week (maandag)", day: nextMonday, icon: <CalendarArrowUp aria-hidden /> },
    { label: "Geen datum", day: null, icon: <CalendarX2 aria-hidden /> },
  ];
  const dates = snel ? alle.filter((d) => d.day !== morgen && d.day !== nextMonday) : alle;
  const title = item.title || "Naamloos";

  return createPortal(
    <div
      ref={panel}
      className="popover page-menu tt-menu"
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={onKey}
    >
      {view === "main" ? (
        <div role="menu" aria-label={`Acties voor ${title}`}>
          {snel && (
            <SnelRij
              rol="menuitem"
              mijnDag={{ run: run(actions.mijnDag) }}
              morgen={run(() => actions.verzet(morgen))}
              volgendeWeek={run(() => actions.verzet(nextMonday))}
            />
          )}
          {caps.edit && caps.dates && (
            <div className="tt-menu-row" role="group" aria-label="Datum">
              <span className="tt-menu-label">Datum</span>
              {dates.map((d) => (
                <button
                  key={d.label}
                  type="button"
                  role="menuitemradio"
                  aria-checked={day === d.day}
                  data-mi
                  className={"tt-menu-icon" + (day === d.day ? " on" : "")}
                  title={d.label}
                  aria-label={d.label}
                  onClick={run(() => actions.setDue(d.day))}
                >
                  {d.icon}
                </button>
              ))}
            </div>
          )}
          {caps.edit && caps.priority && (
            <div className="tt-menu-row" role="group" aria-label="Prioriteit">
              <span className="tt-menu-label">Prioriteit</span>
              {([3, 2, 1, 0] as Priority[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  role="menuitemradio"
                  aria-checked={item.priority === p}
                  data-mi
                  className={"tt-menu-icon" + (item.priority === p ? " on" : "")}
                  title={`Prioriteit ${PRIORITY_NAMES[p].toLowerCase()}`}
                  aria-label={`Prioriteit ${PRIORITY_NAMES[p].toLowerCase()}`}
                  onClick={run(() => actions.setPriority(p))}
                >
                  <Flag aria-hidden className={`tt-flag p-${p}`} />
                </button>
              ))}
            </div>
          )}
          <div role="group" className={caps.edit && (caps.dates || caps.priority) ? "page-menu-group" : undefined} hidden={!caps.edit && !caps.focus}>
            {caps.edit && isTask && (
              <button type="button" role="menuitem" data-mi className="menu-item" onClick={run(actions.toggleDone)}>
                {item.done ? <CircleDashed aria-hidden /> : <CircleCheck aria-hidden />}
                <span className="menu-label">{item.done ? "Weer openzetten" : "Afvinken"}</span>
                <span className="menu-hint">Spatie</span>
              </button>
            )}
            {caps.focus && (
              <button type="button" role="menuitem" data-mi className="menu-item" onClick={run(actions.focus)}>
                <Hourglass aria-hidden />
                <span className="menu-label">Focus starten</span>
              </button>
            )}
            {caps.edit && caps.pin && (
              <button type="button" role="menuitem" data-mi className="menu-item" onClick={run(actions.togglePin)}>
                {item.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
                <span className="menu-label">{item.pinned ? "Losmaken" : "Vastzetten"}</span>
              </button>
            )}
            {caps.edit && caps.lists && (
              <button type="button" role="menuitem" aria-haspopup="menu" data-mi className="menu-item" onClick={() => setView("move")}>
                <CornerUpRight aria-hidden />
                <span className="menu-label">Verplaatsen naar…</span>
              </button>
            )}
          </div>
          <div role="group" className={caps.edit ? "page-menu-group" : undefined}>
            <button type="button" role="menuitem" data-mi className="menu-item" onClick={run(actions.openPage)}>
              <ExternalLink aria-hidden />
              <span className="menu-label">Openen als pagina</span>
            </button>
            <button type="button" role="menuitem" data-mi className="menu-item" onClick={run(actions.copyLink)}>
              <Link2 aria-hidden />
              <span className="menu-label">Link kopiëren</span>
            </button>
          </div>
          {caps.edit && caps.remove && (
            <div role="group" className="page-menu-group">
              <button type="button" role="menuitem" data-mi className="menu-item danger" onClick={run(actions.remove)}>
                <Trash2 aria-hidden />
                <span className="menu-label">Naar de prullenbak</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div role="menu" aria-label={`${title} verplaatsen naar`}>
          <button type="button" data-mi className="menu-item tt-menu-back" onClick={() => setView("main")}>
            <ArrowLeft aria-hidden />
            <span className="menu-label">Verplaatsen naar</span>
          </button>
          <div className="page-menu-group tt-menu-lists">
            {[null, ...(caps.lists ?? [])].map((o) => {
              const current = (o?.id ?? null) === item.listId;
              const kind = o ? listKind(o) : null;
              return (
                <button
                  key={o?.id ?? "inbox"}
                  type="button"
                  role="menuitemradio"
                  aria-checked={current}
                  data-mi
                  className="menu-item"
                  onClick={run(() => !current && actions.moveTo(o?.id ?? null))}
                >
                  {!o ? (
                    <Inbox aria-hidden />
                  ) : kind === "task" ? (
                    <SquareCheckBig aria-hidden className={`tt-ink c-${o.color}`} />
                  ) : (
                    <NotebookText aria-hidden className={`tt-ink c-${o.color}`} />
                  )}
                  <span className="menu-label">{o ? o.name || "Naamloos" : zonderLijst}</span>
                  {current && <Check aria-hidden className="tt-menu-check" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
