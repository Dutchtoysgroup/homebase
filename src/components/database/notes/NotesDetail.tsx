"use client";

import Link from "next/link";
import { Tag, Bell, Repeat as RepeatIcon, Flag, CalendarDays, ChevronLeft, CornerDownRight, ExternalLink, Link2, MoreHorizontal, NotebookText, Pin, Share2, Users, SquareCheckBig, Trash2, X } from "lucide-react";
import { dayLabel, dueDay, PRIORITY_NAMES, repeatLabel } from "@/lib/notes-model";
import { updateAssignedTask } from "@/app/actions";
import { EditorLoader } from "@/components/editor/EditorLoader";
import { EditorSkeleton } from "@/components/Skeletons";
import { showToast } from "@/components/Toast";
import { ShareMenu } from "@/components/ShareMenu";
import { ItemPicker } from "@/components/ItemPicker";
import { t } from "@/lib/teksten";
import { Popover } from "../Popover";
import { SubtaskList, LabelPicker, CheckButton, NoteTitle, PriorityMenu, ReminderMenu, reminderLabel, RepeatMenu } from "../notes-parts";
import { noteDate } from "./shared";
import type { NotesUi } from "./useNotesController";
import { NoteLinks } from "./NoteLinks";
import { DateInput } from "@/components/DateInput";

/** Rechts: de geopende notitie of taak, met velden, tekst en acties. */
export function NotesDetail({ ui }: { ui: NotesUi }) {
  const { subtasks, canHaveSubtasks, addSubtask, detachSubtask, itemById, labelOptions, toggleLabel, addNewLabel, apiOf, assigned, shared, itemLinks, canLinkItem, router, datesFor, dueClass, editable, editableOf, focusEditor, focusOnOpen, full, listProp, listTitle, liveTime, moveToList, note, noteError, onDocChange, optionOf, options, pinProp, remove, schemaEditable, select, selected, selectedTitle, setDue, setPriority, setReminder, setRepeat, srcOf, today, toggleDone, togglePin, who, wide } = ui;
  return (
    <section className="tt-detail" aria-label={selected?.kind === "task" ? "Taak" : "Notitie"}>
      {!selected ? (
        <div className="tt-empty-detail">
          <NotebookText aria-hidden />
          <p className="muted">{editable ? (full ? "Kies iets uit de lijst, of druk op N voor iets nieuws." : "Kies iets uit de lijst, of maak iets nieuws.") : "Kies iets uit de lijst."}</p>
        </div>
      ) : (
        <>
          <div className="tt-detail-bar">
            <button type="button" className="btn ghost small tt-back" onClick={() => select(null)} aria-label="Terug naar de lijst">
              <ChevronLeft aria-hidden /> {listTitle}
            </button>
            {selected.kind === "task" && <CheckButton done={selected.done} priority={selected.priority} disabled={!editableOf(selected)} onToggle={() => void toggleDone(selected)} label={selected.done ? "Weer openzetten" : "Afvinken"} />}
            {(datesFor(selected) || selected.due) && (
              <label className={"tt-due-chip" + dueClass(selected)} title="Deadline">
                <CalendarDays aria-hidden />
                <span>{selected.due ? dayLabel(dueDay(selected.due)!, today) : "Deadline"}</span>
                <DateInput value={dueDay(selected.due) ?? ""} disabled={!editableOf(selected)} aria-label="Deadline" onChange={(d) => void setDue(selected, d || null)} />
              </label>
            )}
            {selected.due && editableOf(selected) && (
              <button type="button" className="btn ghost small tt-icon-btn" onClick={() => void setDue(selected, null)} aria-label="Deadline weghalen" title="Deadline weghalen">
                <X aria-hidden />
              </button>
            )}
            {editableOf(selected) && selected.source !== "assigned" && selected.source !== "shared" && (
              <Popover
                label={`Prioriteit: ${PRIORITY_NAMES[selected.priority].toLowerCase()}`}
                trigger={<Flag aria-hidden className={`tt-flag p-${selected.priority}`} />}
                triggerClassName={"btn ghost small tt-icon-btn" + (selected.priority ? " set" : "")}
                width={180}
              >
                {(close) => <PriorityMenu value={selected.priority} onChange={(p) => (close(), void setPriority(selected, p))} />}
              </Popover>
            )}
            {/* Een herinnering is persoonlijk (R8): ook op een item van een bord, en ook als je het item niet mag aanpassen. */}
            {(
              <Popover
                label={selected.reminder ? `Herinnering ${reminderLabel(selected.reminder, today)} (alleen voor jou)` : "Herinnering (alleen voor jou)"}
                trigger={
                  <>
                    <Bell aria-hidden />
                    {selected.reminder && <span className="tt-reminder-label">{reminderLabel(selected.reminder, today)}</span>}
                  </>
                }
                triggerClassName={"btn ghost small tt-reminder-btn" + (selected.reminder ? " set" : "")}
                width={280}
              >
                {(close) => <ReminderMenu value={selected.reminder} due={selected.due} today={today} onChange={(v) => (close(), void setReminder(selected, v))} />}
              </Popover>
            )}
            {editableOf(selected) && selected.source !== "assigned" && selected.source !== "shared" && (selected.kind === "task" || selected.repeat) && (
              <Popover
                label={selected.repeat ? repeatLabel(selected.repeat, selected.due) : "Herhalen"}
                trigger={
                  <>
                    <RepeatIcon aria-hidden />
                    {selected.repeat && <span className="tt-reminder-label">{repeatLabel(selected.repeat, selected.due)}</span>}
                  </>
                }
                triggerClassName={"btn ghost small tt-reminder-btn tt-repeat-btn" + (selected.repeat ? " set" : "")}
                width={300}
              >
                {(close) => <RepeatMenu value={selected.repeat} due={selected.due} today={today} onChange={(r) => (close(), void setRepeat(selected, r))} />}
              </Popover>
            )}
            {selected.source === "notes" && listProp ? (
              <span className={"tt-chip-select" + (optionOf(selected) ? ` c-${optionOf(selected)!.color}` : "")}>
                <select aria-label="Lijst" value={selected.listId ?? ""} disabled={!editable} onChange={(e) => moveToList(selected, e.target.value || null)}>
                  <option value="">Postvak In</option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>{o.name || "Naamloos"}</option>
                  ))}
                </select>
              </span>
            ) : selected.source === "todo" ? (
              <span className="tt-chip-select tt-chip-static">
                <SquareCheckBig aria-hidden /> {srcOf(selected)?.title || "To Do"}
              </span>
            ) : selected.source === "shared" ? (
              <span className="tt-chip-select tt-chip-static" title="Met je gedeeld: de lijst van je collega zie je niet, alleen deze notitie">
                <Share2 aria-hidden /> {selected.tag?.name ?? "Gedeeld"}
              </span>
            ) : selected.source === "assigned" ? (
              <span className="tt-chip-select tt-chip-static" title="Toegewezen op een bord of in een gedeeld bord">
                <Users aria-hidden /> {selected.tag?.name ?? "Bord"}
              </span>
            ) : null}
            {/* To-do's bij een item (1.50): bij welk item op een bord deze to-do hoort. Alleen jij ziet dat. */}
            {canLinkItem(selected) && itemLinks && (
              <Popover
                label={itemLinks.links[selected.id] ? `${t("bijItem.label")}: ${itemLinks.links[selected.id]!.title}` : t("bijItem.zetten")}
                trigger={
                  <>
                    <Link2 aria-hidden />
                    {itemLinks.links[selected.id] && <span className="tt-reminder-label">{itemLinks.links[selected.id]!.title}</span>}
                  </>
                }
                triggerClassName={"btn ghost small tt-reminder-btn tt-item-btn" + (itemLinks.links[selected.id] ? " set" : "")}
                width={320}
              >
                {(close) => (
                  <ItemPicker
                    current={itemLinks.links[selected.id]?.id}
                    onPick={(item) => (close(), void itemLinks.set(selected.id, selected.title, item))}
                    onUnlink={() => (close(), void itemLinks.set(selected.id, selected.title, null))}
                  />
                )}
              </Popover>
            )}
            {/* Labels (#35): alleen bij je eigen notities en to-do's in Notities. */}
            {selected.source === "notes" && editableOf(selected) && (
              <Popover
                label={t("labels.zetten")}
                trigger={
                  <>
                    <Tag aria-hidden />
                    {(selected.labels?.length ?? 0) > 0 && (
                      <span className="tt-reminder-label">
                        {selected.labels!.map((id) => labelOptions.find((o) => o.id === id)?.name).filter(Boolean).map((n) => `#${n}`).join(" ")}
                      </span>
                    )}
                  </>
                }
                triggerClassName={"btn ghost small tt-reminder-btn tt-label-btn" + (selected.labels?.length ? " set" : "")}
                width={260}
              >
                {() => (
                  <LabelPicker
                    labels={labelOptions}
                    selected={selected.labels ?? []}
                    canCreate={schemaEditable}
                    onToggle={(id) => void toggleLabel(selected, id)}
                    onCreate={(name) => void addNewLabel(selected, name)}
                  />
                )}
              </Popover>
            )}
            <span className="tt-detail-spacer" />
            {/* Delen met collega's: alleen je eigen notities en to-do's; wie mag delen, bepaalt de server. */}
            {editableOf(selected) && (selected.source === "notes" || selected.source === "todo") && (
              <ShareMenu key={`share-${selected.id}`} pageId={selected.id} initialCount={selected.sharedWith?.length ?? 0} onChange={() => void shared?.reload()} />
            )}
            {selected.source === "notes" && editable && (pinProp || schemaEditable) && (
              <button
                type="button"
                className={"btn ghost small tt-icon-btn" + (selected.pinned ? " on" : "")}
                onClick={() => void togglePin(selected)}
                aria-pressed={selected.pinned}
                title={selected.pinned ? "Losmaken" : "Vastzetten"}
                aria-label={selected.pinned ? "Losmaken" : "Vastzetten"}
              >
                <Pin aria-hidden />
              </button>
            )}
            <Popover label="Meer" trigger={<MoreHorizontal aria-hidden />} triggerClassName="btn ghost small tt-icon-btn" width={230}>
              {(close) => (
                <ul className="opt-list">
                  <li>
                    <Link href={`/p/${selected.id}`} onClick={close}>
                      <ExternalLink className="inline-icon" aria-hidden /> Openen als pagina
                    </Link>
                  </li>
                  {editableOf(selected) && selected.source !== "assigned" && selected.source !== "shared" && (
                    <li>
                      <button type="button" className="danger" onClick={() => (close(), remove(selected))}>
                        <Trash2 className="inline-icon" aria-hidden /> Naar de prullenbak
                      </button>
                    </li>
                  )}
                  <li className="muted tt-menu-note">
                    Gemaakt {noteDate(selected.createdAt)} · bewerkt {noteDate(liveTime[selected.id] ?? selected.updatedAt)}
                  </li>
                </ul>
              )}
            </Popover>
            {wide && (
              <button type="button" className="btn ghost small tt-icon-btn tt-close" onClick={() => select(null)} aria-label="Sluiten" title="Sluiten (Esc)">
                <X aria-hidden />
              </button>
            )}
          </div>
          <div className="tt-sheet">
            <NoteTitle
              key={`t-${selected.id}`}
              title={selectedTitle}
              editable={editableOf(selected)}
              done={selected.kind === "task" && selected.done}
              autoFocus={focusOnOpen.current === "title"}
              onSave={(title) =>
                selected.source === "assigned" || selected.source === "shared"
                  ? void updateAssignedTask(selected.id, { title }).then(
                      () => (selected.source === "shared" ? shared?.reload() : assigned?.reload()),
                      () => showToast("Opslaan is niet gelukt.", { error: true }),
                    )
                  : apiOf(selected).updateRow(selected.id, { title })
              }
              onEnter={() => {
                if (focusEditor.current) focusEditor.current();
                else focusOnOpen.current = "body";
              }}
            />
            {itemLinks?.links[selected.id] && (
              <p className="tt-for-item-line muted">
                <CornerDownRight aria-hidden /> {t("bijItem.label")}{" "}
                <button
                  type="button"
                  className="tt-link-btn"
                  onClick={() => {
                    // Het itempaneel erbij openen, zonder de lijst en notitie uit de URL kwijt te raken.
                    const url = new URL(window.location.href);
                    url.searchParams.set("item", itemLinks.links[selected.id]!.id);
                    router.push(url.pathname + url.search, { scroll: false });
                  }}
                >
                  {itemLinks.links[selected.id]!.title}
                </button>
              </p>
            )}
            {(() => {
              // Subtaken (#36): bij een subtaak de hoofdtaak, bij een taak de lijst met subtaken.
              const parent = selected.parentId ? itemById.get(selected.parentId) : undefined;
              // Koppelingen (#37): bij elke notitie, taak of item dat je kunt openen.
              const linksBlock = selected.source !== "shared" || editableOf(selected) ? (
                <NoteLinks
                  key={`k-${selected.id}`}
                  pageId={selected.id}
                  editable={editableOf(selected)}
                  refreshKey={liveTime[selected.id]}
                  onOpen={(id) => (itemById.has(id) ? select(id) : router.push(`/p/${id}`))}
                />
              ) : null;
              if (parent)
                return (
                  <>
                  <p className="tt-for-item-line muted">
                    <CornerDownRight aria-hidden /> {t("subtaken.hoofdtaak")}{" "}
                    <button type="button" className="tt-link-btn" onClick={() => select(parent.id)}>
                      {parent.title || "Naamloos"}
                    </button>
                    {editableOf(selected) && (
                      <button type="button" className="btn ghost small tt-sub-detach" onClick={() => void detachSubtask(selected)}>
                        {t("subtaken.losMaken")}
                      </button>
                    )}
                  </p>
                  <div className="tt-detail-extras">{linksBlock}</div>
                  </>
                );
              return (
                <div className="tt-detail-extras">
                <SubtaskList
                  key={`s-${selected.id}`}
                  items={subtasks.get(selected.id) ?? []}
                  canAdd={canHaveSubtasks(selected)}
                  editable={editableOf}
                  today={today}
                  onAdd={(title) => addSubtask(selected, title)}
                  onToggle={(i) => void toggleDone(i)}
                  onOpen={(i) => select(i.id)}
                />
                {linksBlock}
                </div>
              );
            })()}
            {noteError ? (
              <p className="db-error">{noteError}</p>
            ) : note && note.id === selected.id && who.current ? (
              <div className="tt-editor">
                <EditorLoader
                  key={note.id}
                  pageId={note.id}
                  initialState={note.state}
                  editable={note.editable && editableOf(selected)}
                  userName={who.current.userName}
                  userId={who.current.userId}
                  compact
                  onDocChange={(doc, local) => onDocChange(note.id, doc, local)}
                  onReady={(focus) => {
                    focusEditor.current = focus;
                    if (focusOnOpen.current === "body") requestAnimationFrame(() => focus());
                    if (focusOnOpen.current !== "title") focusOnOpen.current = null;
                  }}
                />
              </div>
            ) : (
              <EditorSkeleton />
            )}
          </div>
        </>
      )}
    </section>
  );
}
