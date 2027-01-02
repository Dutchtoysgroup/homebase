"use client";

import Link from "next/link";
import { LayoutTemplate, Tag, Bell, Repeat as RepeatIcon, Flag, CalendarDays, ChevronLeft, CornerDownRight, ExternalLink, Link2, MoreHorizontal, Search, SquarePen, Pin, Share2, Users, SquareCheckBig, Trash2, X } from "lucide-react";
import { dayLabel, dueDay, listKind, PRIORITY_NAMES, repeatLabel } from "@/lib/notes-model";
import { deleteTemplateAction, saveRowAsTemplateAction, updateAssignedTask } from "@/app/actions";
import { openItem } from "@/components/ItemPanel";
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
  const { nieuw, opScherm, databaseId, api, create, isTaskContext, list, searchRef, subtasks, canHaveSubtasks, addSubtask, detachSubtask, itemById, labelOptions, toggleLabel, addNewLabel, apiOf, assigned, shared, itemLinks, canLinkItem, router, datesFor, dueClass, editable, editableOf, focusEditor, focusOnOpen, full, listProp, listTitle, liveTime, moveToList, note, noteError, magWeg, onDocChange, optionOf, options, pinProp, remove, schemaEditable, select, selected, selectedTitle, setDue, setPriority, setReminder, setRepeat, srcOf, today, toggleDone, togglePin, who, wide } = ui;
  const vanLijst = selected?.viaLijst ? shared?.lijsten.find((l) => l.key === selected.viaLijst) : undefined;
  // Alleen notities: een eigen to-do (een subtaak of een to-do uit de tekst) opent in het itempaneel, niet als notitie.
  const openLink = (id: string) => {
    if (nieuw ? opScherm.some((i) => i.id === id) : itemById.has(id)) select(id);
    else if (nieuw && itemById.has(id)) openItem(id);
    else router.push(`/p/${id}`);
  };
  const bewaarAlsSjabloon = async (id: string, titel: string) => {
    const r = await saveRowAsTemplateAction(id, titel || t("item.naamloos")).catch(() => null);
    if (!r?.ok) return void showToast(r?.error ?? t("notities2.sjabloonFout"), { error: true });
    await api.reload(true);
    const { id: templateId, name } = r.template;
    showToast(t("notities2.sjabloonBewaard", { naam: name }), {
      success: true,
      action: { label: t("ongedaan"), icon: "undo", run: () => void deleteTemplateAction(databaseId, templateId).then(() => api.reload(true)) },
    });
  };
  return (
    <section className="tt-detail" aria-label={selected?.kind === "task" ? t("notities.todo") : t("notities.notitie")}>
      {!selected ? (
        <div className="tt-empty-detail">
          <svg className="tt-paper" viewBox="0 0 124 96" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 80h100" stroke="var(--hairline-strong)" />
            <g transform="rotate(-14 52 49)">
              <rect x="26" y="16" width="49" height="62" rx="6" fill="var(--accent)" stroke="currentColor" />
              <path d="M35 29h29M35 37h21M35 45h27" stroke="currentColor" opacity=".6" />
            </g>
            <g transform="rotate(10 73 47)">
              <rect x="48" y="12" width="50" height="64" rx="6" fill="var(--card)" stroke="currentColor" />
              <path d="M59 25h23M59 32h14" stroke="currentColor" strokeWidth="2.5" />
              <path d="M60 45l3 3 6-7m-9 17 3 3 6-7" stroke="currentColor" strokeWidth="2" />
              <path d="M74 45h12M74 58h9" stroke="var(--muted-foreground)" opacity=".7" />
            </g>
            <path d="M16 20h8m-4-4v8m85 31h9m-4.5-4.5v9" stroke="currentColor" />
          </svg>
          <h2>{t(nieuw ? "notities2.kies" : "notities.kiezen")}</h2>
          <p className="muted">{editable ? t("notities.uitleg") : t("notities.lezen")}</p>
          <div className="tt-empty-actions">
            {editable && list !== "done" && (
              <button type="button" className="btn primary" onClick={() => void create("", "title")}>
                <SquarePen aria-hidden /> {isTaskContext ? t("notities.nieuweTaak") : t("notities.nieuw")}
                {full && <kbd aria-hidden>N</kbd>}
              </button>
            )}
            <button type="button" className="btn" onClick={() => searchRef.current?.focus()}>
              <Search aria-hidden /> {t("notities.zoeken")} {full && <kbd aria-hidden>/</kbd>}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="tt-detail-bar">
            <button type="button" className="btn ghost small tt-back" onClick={() => select(null)} aria-label="Terug naar de lijst">
              <ChevronLeft aria-hidden /> {listTitle}
            </button>
            {selected.kind === "task" && <CheckButton done={selected.done} priority={selected.priority} disabled={!editableOf(selected)} onToggle={() => void toggleDone(selected)} label={selected.done ? "Weer openzetten" : "Afvinken"} />}
            {(datesFor(selected) || selected.due) && (
              <span className={"tt-due-chip" + dueClass(selected)} title={t("notities.deadline")}>
                <CalendarDays aria-hidden />
                <span>{selected.due ? dayLabel(dueDay(selected.due)!, today) : t("notities.deadline")}</span>
                <DateInput value={dueDay(selected.due) ?? ""} disabled={!editableOf(selected)} aria-label={t("notities.deadline")} onChange={(d) => void setDue(selected, d || null)} />
              </span>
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
                  <option value="">{nieuw ? t("notities2.zonderLijst") : "Postvak In"}</option>
                  {options.filter((o) => !nieuw || listKind(o) === "note" || o.id === selected.listId).map((o) => (
                    <option key={o.id} value={o.id}>{o.name || "Naamloos"}</option>
                  ))}
                </select>
              </span>
            ) : selected.source === "todo" ? (
              <span className="tt-chip-select tt-chip-static">
                <SquareCheckBig aria-hidden /> {srcOf(selected)?.title || t("notities.todoLijst")}
              </span>
            ) : selected.source === "shared" ? (
              <span className="tt-chip-select tt-chip-static" title={vanLijst ? undefined : "Met je gedeeld: de lijst van je collega zie je niet, alleen deze notitie"}>
                <Share2 aria-hidden /> {vanLijst ? `${vanLijst.name} · ` : ""}{selected.tag?.name ?? "Gedeeld"}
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
              <ShareMenu notitie key={`share-${selected.id}`} pageId={selected.id} initialCount={selected.sharedWith?.length ?? 0} onChange={() => void shared?.reload()} />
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
                  {nieuw && selected.source === "notes" && schemaEditable && (
                    <li>
                      <button type="button" onClick={() => (close(), void bewaarAlsSjabloon(selected.id, selected.title))}>
                        <LayoutTemplate className="inline-icon" aria-hidden /> {t("notities2.sjabloonBewaren")}
                      </button>
                    </li>
                  )}
                  {editableOf(selected) && magWeg(selected) && (
                    <li>
                      <button type="button" className="danger" onClick={() => (close(), remove(selected))}>
                        <Trash2 className="inline-icon" aria-hidden /> Naar de prullenbak
                      </button>
                    </li>
                  )}
                  <li className="muted tt-menu-note">
                    {selected.maker && <>{selected.zelfToegevoegd ? t("lijstDelen.makerJij") : t("lijstDelen.maker", { naam: selected.maker.name })}<br /></>}
                    Gemaakt {noteDate(selected.createdAt, { today, inZin: true })} · bewerkt {noteDate(liveTime[selected.id] ?? selected.updatedAt, { today, inZin: true })}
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
              autoFocus={focusOnOpen.current?.id === selected.id && focusOnOpen.current.target === "title"}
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
                else {
                  const title = document.activeElement;
                  focusOnOpen.current = { id: selected.id, target: "body", mayFocus: () => document.activeElement === title };
                }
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
              const linksBlock = (selected.source !== "shared" || editableOf(selected)) && (note?.id === selected.id || noteError) ? (
                <NoteLinks
                  key={`k-${selected.id}`}
                  pageId={selected.id}
                  initial={note?.id === selected.id ? note.links : undefined}
                  editable={editableOf(selected)}
                  refreshKey={liveTime[selected.id]}
                  onOpen={openLink}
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
                  canAdd={canHaveSubtasks(selected) && (!nieuw || subtasks.has(selected.id))}
                  editable={editableOf}
                  today={today}
                  onAdd={(title) => addSubtask(selected, title)}
                  onToggle={(i) => void toggleDone(i)}
                  onOpen={(i) => openLink(i.id)}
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
                  initialUpdatedAt={note.updatedAt}
                  editable={note.editable && editableOf(selected)}
                  userName={who.current.userName}
                  userId={who.current.userId}
                  compact
                  beginSave={ui.beginSave}
                  onDocChange={(doc, local) => onDocChange(note.id, doc, local, note.editable)}
                  onReady={(focus, doc) => {
                    if (selected.source === "shared" || selected.sharedWith?.length) ui.updatePreview(note.id, doc);
                    focusEditor.current = focus;
                    const request = focusOnOpen.current;
                    if (request?.target !== "body" || request.id !== note.id) return;
                    requestAnimationFrame(() => {
                      if (focusOnOpen.current !== request || focusEditor.current !== focus) return;
                      focusOnOpen.current = null;
                      if (!request.mayFocus || request.mayFocus()) focus();
                    });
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
