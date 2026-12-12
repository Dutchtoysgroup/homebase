"use client";

import { CalendarDays, ChevronDown, ChevronRight, CircleCheckBig, Folder, MoreHorizontal, NotebookText, Plus, Settings2, SquareCheckBig } from "lucide-react";
import { SMART_LISTS, CALENDAR_LIST } from "@/lib/notes-model";
import { playSound, setSoundsEnabled } from "@/lib/sounds";
import { Popover } from "../Popover";
import { FolderMenu, NewFolderButton } from "../notes-parts";
import { SMART_ICONS } from "./shared";
import { t } from "@/lib/teksten";
import type { NotesUi } from "./useNotesController";

/** De zijbalk: slimme lijsten, je lijsten en mappen, en slepen naar een lijst. */
export function NotesSide({ ui }: { ui: NotesUi }) {
  const { labelOptions, labelMenu, labelIcon, addFolder, addList, assigned, closed, counts, deleteFolder, editable, folders, list, listIcon, listMenu, listProp, looseLists, moveFolderTo, newList, newListRef, options, renameFolder, reorderClass, reorderProps, schemaEditable, setList, setNewList, setSound, sideItem, sound, sources, toggleClosed } = ui;
  return (
    <nav className="tt-side" aria-label={t("notities.lijsten")}>
      <h2 className="tt-side-title">{t("notities.titel")}</h2>
      <ul>
        {/* Gedeeld verschijnt pas als er iets gedeeld is (of als je er net in staat). */}
        {SMART_LISTS.filter((s) => s.key !== "done" && (s.key !== "assigned" || assigned?.show) && (s.key !== "shared" || counts.shared > 0 || list === "shared")).map((s) => {
          const Icon = SMART_ICONS[s.key];
          return sideItem(s.key, s.label, <Icon aria-hidden className="tt-list-icon" />, counts[s.key]);
        })}
      </ul>
      <p className="tt-side-head">{t("notities.lijsten")}</p>
      <ul>
        {sources.map((x) => sideItem(x.listId, x.title, x.listId === CALENDAR_LIST ? <CalendarDays aria-hidden className="tt-list-icon" /> : <SquareCheckBig aria-hidden className="tt-list-icon" />, counts[x.listId]))}
        {looseLists.map((o) => sideItem(`list:${o.id}`, o.name || "Naamloos", listIcon(o), counts[`list:${o.id}`], listMenu(o)))}
        {folders.map((f, n) => {
          const open = !closed.includes(`folder:${f.id}`);
          const inFolder = options.filter((o) => o.folder === f.id);
          // Omhoog/Omlaag voor de map (1.51): vóór de vorige of na de volgende.
          const step = (dir: -1 | 1) => {
            const other = folders[n + dir];
            if (other) moveFolderTo(f.id, dir < 0 ? { before: other.id } : { after: other.id });
          };
          return (
            <li key={f.id} className="tt-folder">
              <div className={"tt-list-row" + reorderClass("folder", f.id)} {...reorderProps("folder", f.id)}>
                <button type="button" className={"tt-list" + (list === `folder:${f.id}` ? " active" : "")} onClick={() => setList(`folder:${f.id}`)}>
                  <span
                    role="button"
                    tabIndex={0}
                    className="tt-folder-toggle"
                    aria-label={open ? `Map ${f.name} inklappen` : `Map ${f.name} uitklappen`}
                    aria-expanded={open}
                    onClick={(e) => (e.stopPropagation(), toggleClosed(`folder:${f.id}`))}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), e.stopPropagation(), toggleClosed(`folder:${f.id}`))}
                  >
                    {open ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                  </span>
                  <Folder aria-hidden className="tt-list-icon" />
                  <span className="tt-list-name">{f.name}</span>
                  <span className="tt-count">{counts[`folder:${f.id}`] || ""}</span>
                </button>
                {schemaEditable && (
                  <Popover label={`Map ${f.name} aanpassen`} trigger={<MoreHorizontal aria-hidden />} triggerClassName="tt-list-menu" width={230}>
                    {(close) => <FolderMenu name={f.name} onRename={(name) => renameFolder(f.id, name)} onDelete={() => (deleteFolder(f.id), close())} onMove={step} />}
                  </Popover>
                )}
              </div>
              {open && <ul className="tt-folder-lists">{inFolder.map((o) => sideItem(`list:${o.id}`, o.name || "Naamloos", listIcon(o), counts[`list:${o.id}`], listMenu(o)))}</ul>}
            </li>
          );
        })}
      </ul>
      {/* Labels (#35): pas zichtbaar als er een is; maken gaat bij een notitie of met #label bij snel toevoegen. */}
      {labelOptions.length > 0 && (
        <>
          <p className="tt-side-head">{t("labels.kop")}</p>
          <ul>{labelOptions.map((l) => sideItem(`label:${l.id}`, l.name || "Naamloos", labelIcon(l), counts[`label:${l.id}`], labelMenu(l)))}</ul>
        </>
      )}
      {!listProp && <p className="muted tt-hint">Voeg een kolom van het type Keuze toe; de opties worden je lijsten.</p>}
      {listProp && schemaEditable && editable && (
        <div className="tt-side-add">
          {newList === null ? (
            <button type="button" className="btn ghost small tt-add-list" onClick={() => setNewList({ kind: null, name: "" })} aria-haspopup="true">
              <Plus aria-hidden /> Lijst
            </button>
          ) : (
            <div
              ref={newListRef}
              className="tt-new-list"
              onBlur={(e) => !newListRef.current?.contains(e.relatedTarget as Node | null) && setNewList(null)}
              onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), setNewList(null))}
            >
              {newList.kind === null ? (
                <>
                  <p className="tt-new-list-q" id="tt-new-list-q">Wat voor lijst?</p>
                  <div className="tt-kind-choice" role="group" aria-labelledby="tt-new-list-q">
                    <button type="button" autoFocus onClick={() => setNewList({ kind: "note", name: newList.name })}>
                      <NotebookText aria-hidden /> Notities
                      <small>Om te schrijven</small>
                    </button>
                    <button type="button" onClick={() => setNewList({ kind: "task", name: newList.name })}>
                      <SquareCheckBig aria-hidden /> Taken
                      <small>Om af te vinken</small>
                    </button>
                  </div>
                </>
              ) : (
                <div className="tt-new-list-name">
                  <button
                    type="button"
                    className="tt-kind-badge"
                    onClick={() => setNewList({ kind: null, name: newList.name })}
                    title={newList.kind === "task" ? "Takenlijst (klik om te wisselen)" : "Notitielijst (klik om te wisselen)"}
                    aria-label={newList.kind === "task" ? "Takenlijst, ander type kiezen" : "Notitielijst, ander type kiezen"}
                  >
                    {newList.kind === "task" ? <SquareCheckBig aria-hidden /> : <NotebookText aria-hidden />}
                  </button>
                  <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                    className="tt-input"
                    autoFocus
                    value={newList.name}
                    placeholder={newList.kind === "task" ? "Naam van de takenlijst…" : "Naam van de notitielijst…"}
                    aria-label={newList.kind === "task" ? "Naam van de nieuwe takenlijst" : "Naam van de nieuwe notitielijst"}
                    onChange={(e) => setNewList({ kind: newList.kind, name: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && newList.kind) {
                        addList(newList.name, newList.kind, list.startsWith("folder:") ? list.slice(7) : undefined);
                        setNewList(null);
                      }
                    }}
                  />
                </div>
              )}
            </div>
          )}
          <NewFolderButton onCreate={(n) => addFolder(n)} />
        </div>
      )}
      <div className="tt-side-foot">
        <ul>{sideItem("done", "Voltooid", <CircleCheckBig aria-hidden className="tt-list-icon" />, undefined)}</ul>
        <Popover label="Instellingen" trigger={<Settings2 aria-hidden />} triggerClassName="btn ghost small tt-icon-btn tt-side-settings" width={280}>
          {() => (
            <div className="tt-list-edit">
              <label className="tt-check-label tt-setting tt-sound-toggle">
                <input
                  type="checkbox"
                  checked={sound}
                  onChange={(e) => {
                    setSoundsEnabled(e.target.checked);
                    setSound(e.target.checked);
                    if (e.target.checked) playSound("complete");
                  }}
                />
                <span>
                  <b>Geluid bij afvinken</b>
                  <span className="muted">Een korte pling als je een taak afvinkt. Geldt in deze browser.</span>
                </span>
              </label>
              {assigned && (
                <label className="tt-check-label tt-setting">
                  <input type="checkbox" checked={assigned.show} onChange={(e) => assigned.onToggle(e.target.checked)} />
                  <span>
                    <b>Taken van borden en gedeelde borden tonen</b>
                    <span className="muted">
                      Wat je daar is toegewezen, staat dan ook hier (Toegewezen aan mij, Vandaag, Volgende 7 dagen), op Overzicht en in je herinneringen. Afvinken
                      en verzetten kan hier; de taak blijft op het bord.
                    </span>
                  </span>
                </label>
              )}
            </div>
          )}
        </Popover>
      </div>
    </nav>
  );
}
