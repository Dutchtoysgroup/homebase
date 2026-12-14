"use client";

import { memo, type RefObject } from "react";
import { Bell, CornerDownRight, Flag, ListChecks, Pin, Repeat as RepeatIcon, Share2, SquareCheckBig } from "lucide-react";
import type { Option } from "@/lib/db-model";
import { PRIORITY_NAMES, repeatLabel, type NoteItem } from "@/lib/notes-model";
import { t } from "@/lib/teksten";
import { CheckButton, DRAG, DueLabel, reminderLabel } from "../notes-parts";
import { noteDate } from "./shared";

export interface EntryActions {
  toggleDone: (i: NoteItem) => void;
  openWidget: (href: string) => void;
  select: (id: string) => void;
  drag: (id: string | null) => void;
  openMenu: (id: string, e: React.MouseEvent | React.KeyboardEvent) => void;
  prefetch: (id: string) => void;
  cancelPrefetch: () => void;
}

interface EntryProps {
  item: NoteItem;
  actions: RefObject<EntryActions>;
  card: boolean;
  compact: boolean;
  batch?: number;
  href?: string;
  full: boolean;
  editable: boolean;
  active: boolean;
  justDone: boolean;
  dragging: boolean;
  menuOpen: boolean;
  text: string;
  today: string;
  timestamp: string;
  opt?: Option;
  sourceTitle?: string;
  kids?: NoteItem[];
  parent?: NoteItem;
  labelOptions: Option[];
  currentLabel?: string;
  itemTitle?: string;
}

/** Dezelfde inhoud in de lijst, de widget en de bordweergave. Bij het wisselen van notitie
 * veranderen alleen de vorige en nieuwe actieve rij. De ref wordt alleen in events gelezen. */
export const NoteEntry = memo(function NoteEntry({
  item: i, actions, card, compact, batch, href, full, editable, active, justDone, dragging, menuOpen,
  text, today, timestamp, opt, sourceTitle, kids, parent, labelOptions, currentLabel, itemTitle,
}: EntryProps) {
  const brief = compact && !active && !dragging && !justDone && !menuOpen;
  const contents = brief ? [i.title || t("item.naamloos"), text, opt?.name, i.tag?.name].filter(Boolean).join(" · ") : (
    <>
      <span className="tt-note-title">
        {i.kind === "task" && <CheckButton done={i.done} pop={justDone} priority={i.priority} disabled={!editable} onToggle={() => actions.current.toggleDone(i)} label={i.done ? t("notities.heropenen") : t("notities.afvinken")} />}
        <span className={i.kind === "task" && i.done ? "done" : undefined}>{i.title || t("item.naamloos")}</span>
        {i.kind === "note" && i.priority > 0 && <Flag aria-label={t("notities.prioriteit", { waarde: PRIORITY_NAMES[i.priority].toLowerCase() })} className={`tt-flag p-${i.priority}`} />}
        {i.pinned && <Pin aria-label={t("notities.vastgezet")} className="tt-pin-mark" />}
      </span>
      {text && <span className="tt-note-preview">{text}</span>}
      <span className="tt-note-meta">
        {i.kind === "task" ? <DueLabel due={i.due} today={today} done={i.done} /> : noteDate(timestamp)}
        {(() => {
          // Subtaken (#36): bij een hoofdtaak hoeveel er af zijn; bij een losse subtaak (Vandaag, 7 dagen) de hoofdtaak.
          if (kids?.length) {
            const done = kids.filter((k) => k.done).length;
            return (
              <span className={"tt-meta-chip tt-sub-progress" + (done === kids.length ? " all" : "")} title={t("subtaken.voortgang", { af: done, totaal: kids.length })}>
                <ListChecks aria-hidden className="tt-meta-icon" />
                {done}/{kids.length}
              </span>
            );
          }
          return parent ? (
            <span className="tt-meta-chip tt-for-item" title={t("subtaken.hoortBij", { titel: parent.title || t("item.naamloos") })}>
              <CornerDownRight aria-hidden className="tt-meta-icon" />
              {parent.title || t("item.naamloos")}
            </span>
          ) : null;
        })()}
        {i.repeat && !i.done && (
          <span className="tt-meta-chip" title={repeatLabel(i.repeat, i.due)}>
            <RepeatIcon aria-label={t("notities.herhaalt")} className="tt-meta-icon" />
          </span>
        )}
        {i.reminder && !i.done && (
          <span className="tt-meta-chip" title={t("notities.herinneringOp", { datum: reminderLabel(i.reminder, today) })}>
            <Bell aria-label={t("notities.herinnering")} className="tt-meta-icon" />
          </span>
        )}
        {opt && (
          <span className="tt-meta-chip">
            <span className={`tt-dot c-${opt.color}`} aria-hidden />
            {opt.name}
          </span>
        )}
        {i.labels?.map((id) => {
          const l = labelOptions.find((o) => o.id === id);
          return l && l.id !== currentLabel ? (
            <span key={id} className="tt-meta-chip tt-label-chip">
              <span className={`tt-dot c-${l.color}`} aria-hidden />#{l.name}
            </span>
          ) : null;
        })}
        {sourceTitle && (
          <span className="tt-meta-chip">
            <SquareCheckBig aria-hidden className="tt-meta-icon" />
            {sourceTitle}
          </span>
        )}
        {itemTitle !== undefined && (
          <span className="tt-meta-chip tt-for-item" title={t("notities.bijItem", { titel: itemTitle })}>
            <CornerDownRight aria-hidden className="tt-meta-icon" />
            {itemTitle}
          </span>
        )}
        {i.source === "shared" ? (
          <span className="tt-meta-chip" title={t("notities.metJeGedeeld")}>
            <Share2 aria-hidden className="tt-meta-icon" />
            {i.tag?.name}
          </span>
        ) : (
          i.tag && (
            <span className="tt-meta-chip">
              <span className={`tt-dot c-${i.tag.color}`} aria-hidden />
              {i.tag.name}
            </span>
          )
        )}
        {i.sharedWith?.length ? (
          <span className="tt-meta-chip" title={t("delen.gedeeld", { naam: i.sharedWith.join(", ") })}>
            <Share2 aria-hidden className="tt-meta-icon" />
            {t("notities.met", { wie: i.sharedWith.length === 1 ? i.sharedWith[0]!.split(/\s+/)[0]! : i.sharedWith.length })}
          </span>
        ) : null}
      </span>
    </>
  );
  if (card) return contents;
  if (href)
    return (
      <li>
        {/* In de editor komt een klik op een gewone link niet aan; daarom zelf navigeren. */}
        <a href={href} className={"tt-note" + (i.kind === "task" ? " task" : "")} onMouseDown={(e) => e.stopPropagation()} onClick={(e) => (e.preventDefault(), actions.current.openWidget(href))}>
          {contents}
        </a>
      </li>
    );
  return (
    <li data-batch={batch}>
      <div
        role="button"
        tabIndex={0}
        data-note={i.id}
        aria-haspopup="menu"
        draggable={editable}
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG, i.id);
          e.dataTransfer.effectAllowed = "move";
          actions.current.drag(i.id);
        }}
        onDragEnd={() => actions.current.drag(null)}
        className={
          "tt-note" +
          (brief ? (text ? " tt-brief has-text" : " tt-brief") : "") +
          (i.kind === "task" ? " task" : "") +
          (active ? " active" : "") +
          (justDone ? " just-done" : "") +
          (dragging ? " dragging" : "") +
          (menuOpen ? " menu-open" : "")
        }
        onClick={() => actions.current.select(i.id)}
        onContextMenu={(e) => actions.current.openMenu(i.id, e)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && (!full || !active)) {
            e.preventDefault();
            actions.current.select(i.id);
          } else if (e.key === " " && i.kind === "task") {
            e.preventDefault();
            if (editable && !e.repeat) actions.current.toggleDone(i);
          } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) actions.current.openMenu(i.id, e);
        }}
        onPointerEnter={(e) => { if (e.pointerType === "mouse") actions.current.prefetch(i.id); }}
        onPointerLeave={() => actions.current.cancelPrefetch()}
        onFocus={() => actions.current.prefetch(i.id)}
        onBlur={() => actions.current.cancelPrefetch()}
        aria-current={active ? "true" : undefined}
      >
        {contents}
      </div>
    </li>
  );
});
