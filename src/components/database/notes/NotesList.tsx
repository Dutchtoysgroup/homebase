"use client";

import Link from "next/link";
import { ArrowDownUp, ChevronDown, Maximize2, PanelLeft, Search, SquarePen } from "lucide-react";
import { ASSIGNED_LIST, SHARED_LIST } from "@/lib/notes-model";
import { NotesBoard, NotesCalendar, QuickAdd } from "../notes-parts";
import { SORT_LABELS, SORT_ORDER } from "./shared";
import type { NotesUi } from "./useNotesController";
import { t } from "@/lib/teksten";

/** Het midden: de lijst, kolommen of kalender van de lijst die open staat, met snel toevoegen. */
export function NotesList({ ui }: { ui: NotesUi }) {
  const { currentLabel, addRef, behaviour, boardColumns, calendarItems, closed, create, draft, editable, full, fullHref, groups, isStatusList, isTaskContext, itemBody, itemById, list, listRef, listTitle, listView, mode, move, noteItem, onBoardDrop, onListKey, openMenu, query, searchRef, select, selectedId, setDraft, setDue, setQuery, setSideOpen, setSort, sideOpen, sort, srcByList, today, toggleClosed, viewSwitch } = ui;
  return (
    <section className="tt-middle" aria-label={listTitle} onKeyDown={onListKey}>
      <div className="tt-middle-head">
        <button type="button" className="btn ghost small tt-side-toggle" onClick={() => setSideOpen((o) => !o)} aria-pressed={sideOpen} title={sideOpen ? "Lijsten verbergen" : "Lijsten tonen"} aria-label={sideOpen ? "Lijsten verbergen" : "Lijsten tonen"}>
          <PanelLeft aria-hidden />
        </button>
        <h2>{listTitle}</h2>
        {viewSwitch}
        {listView === "list" && list !== "today" && list !== "week" && (
          <button
            type="button"
            className="btn ghost small"
            title={`Sorteren: ${SORT_LABELS[sort]}`}
            aria-label={`Sorteren: ${SORT_LABELS[sort]}. Klik voor de volgende sortering.`}
            onClick={() => setSort(SORT_ORDER[(SORT_ORDER.indexOf(sort) + 1) % SORT_ORDER.length])}
          >
            <ArrowDownUp aria-hidden />
          </button>
        )}
        {editable && list !== "done" && (
          <button type="button" className="btn ghost small" onClick={() => void create("", "title")} title={full ? "Nieuw (N)" : "Nieuw"} aria-label={isTaskContext ? "Nieuwe taak" : "Nieuwe notitie"}>
            <SquarePen aria-hidden />
          </button>
        )}
        {mode === "page" && (
          <Link href={fullHref(selectedId ?? undefined)} className="btn ghost small" title="Openen op het scherm Notities" aria-label="Openen op het scherm Notities">
            <Maximize2 aria-hidden />
          </Link>
        )}
      </div>
      {(isStatusList ? srcByList(list)?.editable : editable) && list !== "done" && list !== ASSIGNED_LIST && list !== SHARED_LIST && (
        <QuickAdd
          inputRef={addRef}
          value={draft}
          onChange={setDraft}
          onSubmit={(t) => void create(t, behaviour.quickAddOpens ? "body" : "stay")}
          placeholder={behaviour.placeholder}
        />
      )}
      {listView === "list" && (
        <label className="tt-search">
          <Search aria-hidden className="tt-add-icon" />
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
            ref={searchRef}
            className="tt-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setQuery("");
                (e.target as HTMLInputElement).blur();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                move(1);
              }
            }}
            placeholder={full ? "Zoeken (/)" : "Zoeken"}
            aria-label="Zoeken in titel en tekst"
          />
        </label>
      )}
      {listView === "list" && (
        <div className="tt-notes" ref={listRef}>
          {groups.map((g) => (
            <div key={g.key}>
              {g.label &&
                (g.collapsible ? (
                  <button type="button" className="tt-group" onClick={() => toggleClosed(g.key)} aria-expanded={!closed.includes(g.key)}>
                    <ChevronDown aria-hidden className={"tt-chevron" + (closed.includes(g.key) ? " closed" : "")} />
                    {g.label} <span className="tt-count">{g.items.length}</span>
                  </button>
                ) : (
                  <p className={"tt-group tt-group-static" + (g.key === "overdue" ? " overdue" : "")}>
                    {g.label} <span className="tt-count">{g.items.length}</span>
                  </p>
                ))}
              {!(g.collapsible && closed.includes(g.key)) && <ul>{g.items.map(noteItem)}</ul>}
            </div>
          ))}
          {!groups.length && (
            <p className="muted tt-empty">
              {query
                ? "Niets gevonden."
                : list === "today"
                  ? "Niets voor vandaag. Lekker bezig!"
                  : list === "week"
                    ? "Niets met een deadline deze week."
                    : list === "done"
                      ? "Nog niets afgevinkt."
                      : list === "pinned"
                        ? "Nog niets vastgezet."
                        : currentLabel
                          ? t("labels.leeg")
                        : editable
                          ? behaviour.empty
                          : "Nog leeg."}
            </p>
          )}
        </div>
      )}
      {listView === "board" && (
        <NotesBoard
          columns={boardColumns}
          selectedId={selectedId}
          onSelect={(id) => select(id)}
          renderCard={(i) => itemBody(i, { card: true })}
          onDrop={editable ? onBoardDrop : undefined}
          onContextMenu={openMenu}
        />
      )}
      {listView === "calendar" && (
        <NotesCalendar
          items={calendarItems}
          today={today}
          selectedId={selectedId}
          onSelect={(id) => select(id)}
          onMove={
            editable
              ? (id, day) => {
                  const i = itemById.get(id);
                  if (i) void setDue(i, day);
                }
              : undefined
          }
          onCreate={editable ? (day) => void create("", "title", day) : undefined}
          onContextMenu={openMenu}
        />
      )}
    </section>
  );
}
