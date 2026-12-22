"use client";

import { Maximize2, NotebookText } from "lucide-react";
import { dueDay, filterItems, notitieOpties } from "@/lib/notes-model";
import { t } from "@/lib/teksten";
import { QuickAdd } from "../notes-parts";
import { WIDGET_ROWS } from "./shared";
import type { NotesUi } from "./useNotesController";

/** Blok op een andere pagina: wat vandaag moet, vastgezet en recent. */
export function NotesWidget({ ui }: { ui: NotesUi }) {
  const { create, databaseTitle, editable, fullHref, items, noteItem, router, today } = ui;
  const open = filterItems(items, "all", today);
  const dueNow = open.filter((i) => i.kind === "task" && i.due && dueDay(i.due)! <= today);
  const pinned = open.filter((i) => i.pinned && !dueNow.includes(i));
  const recent = open.filter((i) => !dueNow.includes(i) && !pinned.includes(i)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const shown = [...dueNow, ...pinned, ...recent].slice(0, WIDGET_ROWS);
  const go = (href: string) => (e: React.MouseEvent) => (e.preventDefault(), router.push(href));
  return (
    <div className="tt-widget">
      <div className="tt-widget-head">
        <a href={fullHref()} className="tt-widget-title" onMouseDown={(e) => e.stopPropagation()} onClick={go(fullHref())}>
          <NotebookText aria-hidden /> {databaseTitle || "Notities"}
        </a>
        <span className="tt-count">{open.length}</span>
        {dueNow.length > 0 && <span className="tt-due today">{dueNow.length} vandaag</span>}
        <a href={fullHref()} className="btn ghost small tt-widget-all" onMouseDown={(e) => e.stopPropagation()} onClick={go(fullHref())}>
          Alles openen <Maximize2 aria-hidden />
        </a>
      </div>
      {editable && <QuickAdd onSubmit={(title, mayOpen) => create(title, { openBody: mayOpen })} placeholder={t("notities.toevoegen")} opties={notitieOpties(ui)} />}
      <ul className="tt-widget-list">{shown.map((item) => noteItem(item))}</ul>
      {!items.length && <p className="muted tt-empty">Nog niets.</p>}
    </div>
  );
}
