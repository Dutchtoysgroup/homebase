"use client";

import { memo, type RefObject } from "react";
import { Bell, CornerDownRight, Flag, ListChecks, Pin, Repeat as RepeatIcon, Share2, SquareCheckBig } from "lucide-react";
import type { Option } from "@/lib/db-model";
import { PRIORITY_NAMES, repeatLabel, type NoteItem } from "@/lib/notes-model";
import { gevondenZin, markeer } from "@/lib/notities-model";
import { t } from "@/lib/teksten";
import { AvatarStapel } from "@/components/AvatarStapel";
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
  /** Alleen notities (Labs): foto's van met wie of door wie gedeeld, in plaats van een regel tekst. */
  fotos?: boolean;
  /** Wat er gezocht wordt (gemarkeerd in titel en tekst), en de zin die de server vond. */
  zoek?: string;
  zin?: string;
}

const Gemarkeerd = ({ text, zoek }: { text: string; zoek: string }) => <>{markeer(text, zoek).map((s, n) => (s.raak ? <mark key={n}>{s.t}</mark> : s.t))}</>;

/** Dezelfde inhoud in de lijst, de widget en de bordweergave. Bij het wisselen van notitie
 * veranderen alleen de vorige en nieuwe actieve rij. De ref wordt alleen in events gelezen. */
export const NoteEntry = memo(function NoteEntry({
  item: i, actions, card, compact, batch, href, full, editable, active, justDone, dragging, menuOpen,
  text: tekst, today, timestamp, opt, sourceTitle, kids, parent, labelOptions, currentLabel, itemTitle, fotos, zoek, zin,
}: EntryProps) {
  const brief = compact && !active && !dragging && !justDone && !menuOpen;
  const title = i.title || t("item.naamloos");
  const text = zoek ? zin || gevondenZin(tekst, zoek) || tekst : tekst;
  const toon = (x: string) => (zoek ? <Gemarkeerd text={x} zoek={zoek} /> : x);
  // Het datumvak is voor de deadline van een to-do; bij een notitie staat wanneer hij bewerkt (of gemaakt) is vooraan
  // in de regel eronder, zodat de titel de ruimte houdt.
  const due = i.kind === "task" ? <DueLabel due={i.due} today={today} done={i.done} className={card ? undefined : "rij-datum-plek"} /> : null;
  const stamp = i.kind === "task" ? null : <span className="tt-note-date">{noteDate(timestamp, { today })}</span>;
  // Subtaken (#36): bij een hoofdtaak hoeveel er af zijn; bij een losse subtaak (Vandaag, 7 dagen) de hoofdtaak.
  const done = kids?.filter((k) => k.done).length ?? 0;
  const chips = [
    kids?.length ? (
      <span key="kids" className={"tt-meta-chip tt-sub-progress" + (done === kids.length ? " all" : "")} title={t("subtaken.voortgang", { af: done, totaal: kids.length })}>
        <ListChecks aria-hidden className="tt-meta-icon" />
        {done}/{kids.length}
      </span>
    ) : parent ? (
      <span key="parent" className="tt-meta-chip tt-for-item" title={t("subtaken.hoortBij", { titel: parent.title || t("item.naamloos") })}>
        <CornerDownRight aria-hidden className="tt-meta-icon" />
        {parent.title || t("item.naamloos")}
      </span>
    ) : null,
    i.repeat && !i.done && (
      <span key="repeat" className="tt-meta-chip" title={repeatLabel(i.repeat, i.due)}>
        <RepeatIcon aria-label={t("notities.herhaalt")} className="tt-meta-icon" />
      </span>
    ),
    i.reminder && !i.done && (
      <span key="reminder" className="tt-meta-chip" title={t("notities.herinneringOp", { datum: reminderLabel(i.reminder, today) })}>
        <Bell aria-label={t("notities.herinnering")} className="tt-meta-icon" />
      </span>
    ),
    opt && (
      <span key="opt" className="tt-meta-chip">
        <span className={`tt-dot c-${opt.color}`} aria-hidden />
        {opt.name}
      </span>
    ),
    ...(i.labels ?? []).map((id) => {
      const l = labelOptions.find((o) => o.id === id);
      return l && l.id !== currentLabel ? (
        <span key={`label-${id}`} className="tt-meta-chip tt-label-chip">
          <span className={`tt-dot c-${l.color}`} aria-hidden />#{l.name}
        </span>
      ) : null;
    }),
    sourceTitle && (
      <span key="source" className="tt-meta-chip">
        <SquareCheckBig aria-hidden className="tt-meta-icon" />
        {sourceTitle}
      </span>
    ),
    itemTitle !== undefined && (
      <span key="item" className="tt-meta-chip tt-for-item" title={t("notities.bijItem", { titel: itemTitle })}>
        <CornerDownRight aria-hidden className="tt-meta-icon" />
        {itemTitle}
      </span>
    ),
    i.maker && (
      <span key="maker" className="tt-meta-chip">{i.zelfToegevoegd ? t("lijstDelen.makerJij") : t("lijstDelen.maker", { naam: i.maker.name.split(/\s+/)[0]! })}</span>
    ),
    fotos ? null : i.source === "shared" ? (
      <span key="tag" className="tt-meta-chip" title={t("notities.metJeGedeeld")}>
        <Share2 aria-hidden className="tt-meta-icon" />
        {i.tag?.name}
      </span>
    ) : (
      i.tag && (
        <span key="tag" className="tt-meta-chip">
          <span className={`tt-dot c-${i.tag.color}`} aria-hidden />
          {i.tag.name}
        </span>
      )
    ),
    i.sharedWith?.length && !fotos ? (
      <span key="with" className="tt-meta-chip" title={t("delen.gedeeld", { naam: i.sharedWith.join(", ") })}>
        <Share2 aria-hidden className="tt-meta-icon" />
        {t("notities.met", { wie: i.sharedWith.length === 1 ? i.sharedWith[0]!.split(/\s+/)[0]! : i.sharedWith.length })}
      </span>
    ) : null,
  ].filter(Boolean);
  const check = i.kind === "task" && (
    <CheckButton className={card ? undefined : "rij-vink"} done={i.done} pop={justDone} priority={i.priority} disabled={!editable} onToggle={() => actions.current.toggleDone(i)} label={i.done ? t("notities.heropenen") : t("notities.afvinken")} />
  );
  const marks = (
    <>
      {i.kind === "note" && i.priority > 0 && <Flag aria-label={t("notities.prioriteit", { waarde: PRIORITY_NAMES[i.priority].toLowerCase() })} className={`tt-flag p-${i.priority}`} />}
      {i.pinned && <Pin aria-label={t("notities.vastgezet")} className="tt-pin-mark" />}
      {fotos && i.owner && <AvatarStapel mensen={[i.owner]} label={t("notities2.vanCollega", { naam: i.owner.name })} />}
      {fotos && i.sharedPeople && <AvatarStapel mensen={i.sharedPeople} label={t("notities2.met", { wie: i.sharedPeople.map((p) => p.name).join(", ") })} />}
    </>
  );
  // Kaart in de kolommen: de datum vooraan in de regel eronder. In de lijst (F1): een rij met de datum rechts, op
  // dezelfde plek in elke rij. Ver buiten beeld (brief) hetzelfde raster met alleen tekst, dus even hoog.
  const contents = card ? (
    <>
      <span className="tt-note-title">
        {check}
        <span className={i.kind === "task" && i.done ? "done" : undefined}>{toon(title)}</span>
        {marks}
      </span>
      {text && <span className="tt-note-preview">{toon(text)}</span>}
      <span className="tt-note-meta">
        {due ?? stamp}
        {chips}
      </span>
    </>
  ) : brief ? (
    <>
      {i.kind === "task" && <span className="tt-check rij-vink" aria-hidden />}
      <span className="rij-hoofd">
        <span className="tt-note-title">
          <span>{toon(title)}</span>
        </span>
        {text && <span className="tt-note-preview">{toon(text)}</span>}
        {(stamp || chips.length > 0) && <span className="tt-note-meta">{[stamp && noteDate(timestamp, { today }), opt?.name, i.tag?.name, sourceTitle, itemTitle, parent?.title].filter(Boolean).join(" · ") || "\u00a0"}</span>}
      </span>
      {due}
    </>
  ) : (
    <>
      {check}
      <span className="rij-hoofd">
        <span className="tt-note-title">
          <span className={i.kind === "task" && i.done ? "done" : undefined}>{toon(title)}</span>
          {marks}
        </span>
        {text && <span className="tt-note-preview">{toon(text)}</span>}
        {(stamp || chips.length > 0) && <span className="tt-note-meta">{stamp}{chips}</span>}
      </span>
      {due}
    </>
  );
  if (card) return contents;
  if (href)
    return (
      <li>
        {/* In de editor komt een klik op een gewone link niet aan; daarom zelf navigeren. */}
        <a href={href} className={"tt-note rij" + (i.kind === "task" ? " task" : "")} onMouseDown={(e) => e.stopPropagation()} onClick={(e) => (e.preventDefault(), actions.current.openWidget(href))}>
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
          "tt-note rij" +
          (brief ? " tt-brief" : "") +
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
            // Op het volle scherm loopt Spatie (en E) via het commandoregister (useNotesController, lijst.afhandelen).
          } else if (e.key === " " && i.kind === "task" && !full) {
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
