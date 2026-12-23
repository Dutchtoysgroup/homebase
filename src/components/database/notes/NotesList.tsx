"use client";

import Link from "next/link";
import { memo, startTransition, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDownUp, ChevronDown, Maximize2, PanelLeft, Search, SquarePen } from "lucide-react";
import { ASSIGNED_LIST, notitieOpties, SHARED_LIST, type NoteItem } from "@/lib/notes-model";
import { NotesBoard, NotesCalendar } from "../notes-parts";
import { DeelRegel } from "./LijstDelen";
import { NotitieInvoer } from "./NotitieRegel";
import { ALLEEN_TITEL } from "./NotitiesList";
import { SORT_LABELS, SORT_ORDER } from "./shared";
import type { NotesUi } from "./useNotesController";
import { t } from "@/lib/teksten";

const BATCH = 18;
type RowsProps = { items: NoteItem[]; render: NotesUi["noteItem"]; selected: string | null };

// Bij de pijltjestoetsen veranderen alleen de reeksen met de oude en de nieuwe selectie.
const NoteBatch = memo(function NoteBatch({ items, render, selected, batch, compact }: RowsProps & { batch: number; compact: boolean }) {
  const start = batch * BATCH;
  const rows = items.slice(start, start + BATCH);
  const middle = Math.floor(rows.length / 2);
  return rows.map((item, n) => render(item, item.id === selected, compact, n === middle ? batch : undefined));
});

/** Laat de titels en voorbeelden staan voor zoeken in de pagina, slepen en het
 * toetsenbord. De knoppen en labels zijn pas nodig in de buurt van het scherm. */
export function NoteRows({ items, render, selected }: RowsProps) {
  const list = useRef<HTMLUListElement>(null);
  const [near, setNear] = useState<Set<number> | null>(() => new Set([0]));
  const batches = items.length > BATCH * 3 ? Math.ceil(items.length / BATCH) : 0;
  useEffect(() => {
    if (!batches || !list.current) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(null);
      return;
    }
    // Observeer het middelste item van elke reeks, met ruim een scherm extra aan beide kanten.
    const observer = new IntersectionObserver((entries) => {
      setNear((before) => {
        if (!before) return before;
        const next = new Set(before);
        for (const e of entries) {
          const index = Number((e.target as HTMLElement).dataset.batch);
          if (e.isIntersecting) next.add(index);
          else next.delete(index);
        }
        return before.size === next.size && [...next].every((n) => before.has(n)) ? before : next;
      });
    }, { root: list.current.closest(".tt-notes"), rootMargin: "1550px 0px" });
    for (const marker of list.current.querySelectorAll("[data-batch]")) observer.observe(marker);
    return () => observer.disconnect();
  }, [batches, items]);
  if (!batches) return <ul>{items.map((item) => render(item, item.id === selected))}</ul>;
  const active = selected ? Math.floor(items.findIndex((i) => i.id === selected) / BATCH) : -1;
  return (
    <ul ref={list}>
      {Array.from({ length: batches }, (_, batch) => (
        <NoteBatch key={batch} batch={batch} items={items} render={render}
          selected={active === batch ? selected : null} compact={!!near && !near.has(batch)} />
      ))}
    </ul>
  );
}

/** Ook bij een gedeelde link, herladen of doorklikken vanuit een andere notitie hoort de geopende titel in beeld. Schuif
 * alleen de lijst, nooit de pagina eromheen. */
export function useSelectieInBeeld({ selectedId, list, listView, listRef }: Pick<NotesUi, "selectedId" | "list" | "listView" | "listRef">) {
  useEffect(() => {
    const box = listRef.current;
    if (!selectedId || !box || !box.clientHeight) return;
    const row = box.querySelector<HTMLElement>(".tt-note.active");
    if (!row || row === document.activeElement) return;
    const area = box.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    if (rect.top < area.top) box.scrollTop += rect.top - area.top;
    else if (rect.bottom > area.bottom) box.scrollTop += rect.bottom - area.bottom;
  }, [selectedId, list, listView, listRef]);
}

/** Het midden: de lijst, kolommen of kalender van de lijst die open staat, met snel toevoegen. */
export function NotesList({ ui }: { ui: NotesUi }) {
  const { currentOption, deelNamen, gedeeldeLijst, naDelen, currentLabel, addRef, behaviour, boardColumns, calendarItems, closed, create, editable, full, fullHref, groups, isStatusList, isTaskContext, itemBody, itemById, list, listRef, listTitle, listView, mode, move, noteItem, onBoardDrop, onListKey, openMenu, query, searchRef, select, selectedId, setDue, setQuery, setSideOpen, setSort, sideOpen, sort, srcByList, today, toggleClosed, viewSwitch } = ui;
  // Getypt terwijl de eerste pagina nog laadde? Gebruik die tekst ook voor het filter.
  useLayoutEffect(() => {
    const value = searchRef.current?.value;
    if (value) setQuery(value);
  }, [searchRef, setQuery]);
  useSelectieInBeeld(ui);
  const magToevoegen = gedeeldeLijst ? gedeeldeLijst.level === "edit" : editable;
  return (
    <section className="tt-middle" aria-label={listTitle} onKeyDown={onListKey}>
      <div className="tt-middle-head">
        <button type="button" className="btn ghost small tt-side-toggle" onClick={() => setSideOpen((o) => !o)} aria-pressed={sideOpen} title={sideOpen ? t("notities.lijstenVerbergen") : t("notities.lijstenTonen")} aria-label={sideOpen ? t("notities.lijstenVerbergen") : t("notities.lijstenTonen")}>
          <PanelLeft aria-hidden />
        </button>
        <h2>{listTitle}</h2>
        {!gedeeldeLijst && viewSwitch}
        {listView === "list" && list !== "today" && list !== "week" && (
          <button
            type="button"
            className="btn ghost small"
            title={t("notities.sortering", { keuze: SORT_LABELS[sort] })}
            aria-label={t("notities.volgendeSortering", { keuze: SORT_LABELS[sort] })}
            onClick={() => setSort(SORT_ORDER[(SORT_ORDER.indexOf(sort) + 1) % SORT_ORDER.length])}
          >
            <ArrowDownUp aria-hidden />
          </button>
        )}
        {magToevoegen && list !== "done" && (
          <button type="button" className="btn ghost small" onClick={() => void create("", "title")} title={full ? t("notities.snelNieuw") : isTaskContext ? t("notities.nieuweTaak") : t("notities.nieuw")} aria-label={isTaskContext ? t("notities.nieuweTaak") : t("notities.nieuw")}>
            <SquarePen aria-hidden />
          </button>
        )}
        {mode === "page" && (
          <Link href={fullHref(selectedId ?? undefined)} className="btn ghost small" title={t("notities.openScherm")} aria-label={t("notities.openScherm")}>
            <Maximize2 aria-hidden />
          </Link>
        )}
      </div>
      <DeelRegel eigen={currentOption} namen={currentOption && deelNamen(currentOption.id)} van={gedeeldeLijst} onChange={naDelen} />
      <NotitieInvoer
        labels={gedeeldeLijst || !full ? null : ui.labelOptions}
        hidden={!(isStatusList ? srcByList(list)?.editable : magToevoegen) || list === "done" || list === ASSIGNED_LIST || list === SHARED_LIST}
        inputRef={addRef}
        shortcut={full}
        onSubmit={(title, mayOpen) => create(title, behaviour.quickAddOpens ? { openBody: mayOpen } : "stay")}
        placeholder={behaviour.placeholder}
        opties={gedeeldeLijst ? ALLEEN_TITEL : notitieOpties(ui)}
      />
      {listView === "list" && (
        <label className="tt-search">
          <Search aria-hidden className="tt-add-icon" />
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
            ref={searchRef}
            className="tt-input"
            type="search"
            defaultValue={query}
            onChange={(e) => {
              const value = e.currentTarget.value;
              startTransition(() => setQuery(value));
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.currentTarget.value = "";
                setQuery("");
                e.currentTarget.blur();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                move(1);
              }
            }}
            placeholder={t("notities.zoeken")}
            aria-label={t("notities.zoekenIn")}
            aria-keyshortcuts={full ? "/" : undefined}
          />
          {full && <kbd aria-hidden>/</kbd>}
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
              {!(g.collapsible && closed.includes(g.key)) && <NoteRows items={g.items} render={noteItem} selected={selectedId} />}
            </div>
          ))}
          {!groups.length && (
            // Lege staat (F2, NT-9): wat hier komt, en waar mogelijk een volgende stap; nooit "typ hierboven" zonder veld.
            <div className="muted tt-empty">
              {query ? (
                <>
                  {t("staat.notities.geenResultaten", { q: query })}
                  <Link href={`/zoeken?q=${encodeURIComponent(query)}`} className="btn small tt-empty-next">{t("staat.notities.overalZoeken")}</Link>
                </>
              ) : list === ASSIGNED_LIST ? (
                <>
                  {t("staat.notities.toegewezenLeeg")}
                  <Link href="/mijn-werk" className="btn small tt-empty-next">{t("staat.naarMijnWerk")}</Link>
                </>
              ) : list === SHARED_LIST ? (
                t("staat.notities.gedeeldLeeg")
              ) : (<>{list === "today"
                  ? t("notities.vandaagLeeg")
                  : list === "week"
                    ? t("notities.weekLeeg")
                    : list === "done"
                      ? t("notities.voltooidLeeg")
                      : list === "pinned"
                        ? t("notities.vastgezetLeeg")
                        : currentLabel
                          ? t("labels.leeg")
                        : editable
                          ? behaviour.empty
                          : t("staat.notities.alleenBekijken")}</>)}
            </div>
          )}
        </div>
      )}
      {listView === "board" && (
        <NotesBoard
          columns={boardColumns}
          selectedId={selectedId}
          onSelect={(id) => select(id)}
          renderCard={itemBody}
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
