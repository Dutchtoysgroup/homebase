"use client";

import { ChevronDown, ChevronRight, Clock, Folder, MoreHorizontal, NotebookText, Pin, Plus, Send, Settings2, Share2 } from "lucide-react";
import { Fragment } from "react";
import { WorkspaceLink } from "@/components/Preload";
import { Rondje } from "@/components/AvatarStapel";
import { DOOR_MIJ_GEDEELD, DOOR_MIJ_OPEN, GEDEELD_MET_MIJ, notitieLijsten, perCollega, persoonLijst, RECENT, ZONDER_LIJST } from "@/lib/notities-model";
import { playSound, setSoundsEnabled } from "@/lib/sounds";
import { t } from "@/lib/teksten";
import { Popover } from "../Popover";
import { FolderMenu, NewFolderButton } from "../notes-parts";
import type { NotesUi } from "./useNotesController";

/** De zijbalk van Notities zonder to-do's (Labs-flag alleen-notities): Recent, wat met je gedeeld is en je lijsten. */
export function NotitiesSide({ ui }: { ui: NotesUi }) {
  return (
    <nav className="tt-side nt-side" aria-label={t("notities.lijsten")}>
      <h2 className="tt-side-title">{t("notities.naam")}</h2>
      <NotitiesLijsten ui={ui} />
    </nav>
  );
}

/** De lijsten zelf: links op een breed scherm, en in de lijstkiezer op de telefoon (NT-13). */
export function NotitiesLijsten({ ui }: { ui: NotesUi }) {
  const { addFolder, addList, closed, counts, deelNamen, deleteFolder, editable, folders, eigenRij, gedeeldeRij, labelIcon, labelMenu, labelOptions, lijsten: gedeeldeLijsten, list, listProp, moveFolderTo, newList, options, opScherm, paginas, renameFolder, reorderClass, reorderProps, schemaEditable, setList, setNewList, setSound, sideItem, sound, toggleClosed } = ui;
  const { los, mappen } = notitieLijsten(options, folders);
  const collegas = perCollega(opScherm, gedeeldeLijsten, paginas);
  // Ingeklapt tot je hem opent; staat de lijst zelf open, dan zie je hem altijd.
  const doorMijOpen = closed.includes(DOOR_MIJ_OPEN) || list === DOOR_MIJ_GEDEELD;
  const mijnGedeelde = options.filter((o) => deelNamen(o.id));
  const naam = (s: string) => s || t("item.naamloos");
  return (
    <>
      <ul>
        {sideItem(RECENT, t("notities2.recent"), <Clock aria-hidden className="tt-list-icon" />, undefined)}
        {sideItem("pinned", t("notities2.vastgezet"), <Pin aria-hidden className="tt-list-icon" />, counts.pinned)}
        {sideItem(GEDEELD_MET_MIJ, t("teller.gedeeldMetMij"), <Share2 aria-hidden className="tt-list-icon" />, counts[GEDEELD_MET_MIJ])}
        <li className="nt-collegas">
          {collegas.length ? (
            <ul>
              {collegas.map((c) => {
                const van = gedeeldeLijsten.filter((l) => l.owner.id === c.id);
                return (
                  <Fragment key={c.id}>
                    {sideItem(persoonLijst(c.id), c.name, <Rondje persoon={c} />, c.aantal)}
                    {van.length > 0 && <li><ul className="tt-folder-lists">{van.map(gedeeldeRij)}</ul></li>}
                  </Fragment>
                );
              })}
            </ul>
          ) : (
            <p className="muted tt-hint">{t("notities2.gedeeldUitleg")}</p>
          )}
        </li>
      </ul>
      <p className="tt-side-head">{t("notities2.mijnLijsten")}</p>
      <ul>
        {los.map(eigenRij)}
        {mappen.map(({ map: f, lijsten }) => {
          const key = `folder:${f.id}`;
          const open = !closed.includes(key);
          // Omhoog en Omlaag springen over een map met alleen takenlijsten, want die zie je hier niet.
          const step = (dir: -1 | 1) => {
            const other = mappen[mappen.findIndex((m) => m.map.id === f.id) + dir]?.map;
            if (other) moveFolderTo(f.id, dir < 0 ? { before: other.id } : { after: other.id });
          };
          return (
            <li key={f.id} className="tt-folder">
              <div className={"tt-list-row" + reorderClass("folder", f.id)} {...reorderProps("folder", f.id)}>
                <button type="button" className={"tt-list" + (list === key ? " active" : "")} aria-current={list === key ? "true" : undefined} onClick={() => setList(key)}>
                  <Folder aria-hidden className="tt-list-icon" />
                  <span className="tt-list-name">{naam(f.name)}</span>
                  <span className="tt-count">{counts[key] || ""}</span>
                </button>
                <button type="button" className="tt-folder-toggle nt-map-toggle" aria-expanded={open} aria-label={t(open ? "notities2.mapDicht" : "notities2.mapOpen", { naam: naam(f.name) })} onClick={() => toggleClosed(key)}>
                  {open ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                </button>
                {schemaEditable && (
                  <Popover label={t("notities2.mapAanpassen", { naam: naam(f.name) })} trigger={<MoreHorizontal aria-hidden />} triggerClassName="tt-list-menu" width={230}>
                    {(close) => <FolderMenu name={f.name} onRename={(name) => renameFolder(f.id, name)} onDelete={() => (deleteFolder(f.id), close())} onMove={step} />}
                  </Popover>
                )}
              </div>
              {open && <ul className="tt-folder-lists">{lijsten.map(eigenRij)}</ul>}
            </li>
          );
        })}
        {sideItem(ZONDER_LIJST, t("notities2.zonderLijst"), <NotebookText aria-hidden className="tt-list-icon" />, counts[ZONDER_LIJST])}
      </ul>
      {listProp && schemaEditable && editable && (
        <div className="tt-side-add">
          {newList === null ? (
            <button type="button" className="btn ghost small tt-add-list" onClick={() => setNewList({ kind: "note", name: "" })}>
              <Plus aria-hidden /> {t("notities2.lijst")}
            </button>
          ) : (
            <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
              className="tt-input"
              autoFocus
              value={newList.name}
              placeholder={t("notities2.nieuweLijstNaam")}
              aria-label={t("notities2.nieuweLijst")}
              onChange={(e) => setNewList({ kind: "note", name: e.target.value })}
              onBlur={() => setNewList(null)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setNewList(null);
                } else if (e.key === "Enter" && newList.name.trim()) {
                  addList(newList.name, "note", list.startsWith("folder:") ? list.slice(7) : undefined);
                  setNewList(null);
                }
              }}
            />
          )}
          <NewFolderButton onCreate={(n) => addFolder(n)} />
        </div>
      )}
      {labelOptions.length > 0 && (
        <>
          <p className="tt-side-head">{t("labels.kop")}</p>
          <ul>{labelOptions.map((l) => sideItem(`label:${l.id}`, naam(l.name), labelIcon(l), counts[`label:${l.id}`], labelMenu(l)))}</ul>
        </>
      )}
      <button type="button" className="tt-side-head nt-door-mij" aria-expanded={doorMijOpen} onClick={() => toggleClosed(DOOR_MIJ_OPEN)}>
        <ChevronDown aria-hidden className={"tt-chevron" + (doorMijOpen ? "" : " closed")} />
        {t("teller.doorMijGedeeld")}
        <span className="tt-count">{(counts[DOOR_MIJ_GEDEELD] ?? 0) + mijnGedeelde.length || ""}</span>
      </button>
      {doorMijOpen && (
        <ul>
          {sideItem(DOOR_MIJ_GEDEELD, t("notities2.doorMijNotities"), <Send aria-hidden className="tt-list-icon" />, counts[DOOR_MIJ_GEDEELD])}
          {mijnGedeelde.map((o) => sideItem(`list:${o.id}`, naam(o.name), <Share2 aria-hidden className="tt-list-icon" />, counts[`list:${o.id}`]))}
        </ul>
      )}
      <div className="tt-side-foot nt-foot">
        <p className="muted">
          {t("notities2.todos")} <WorkspaceLink href="/mijn-werk">{t("notities2.mijnWerk")}</WorkspaceLink>
        </p>
        <Popover label={t("notities2.instellingen")} trigger={<Settings2 aria-hidden />} triggerClassName="btn ghost small tt-icon-btn tt-side-settings" width={280}>
          {() => (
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
                <b>{t("notities2.geluid")}</b>
                <span className="muted">{t("notities2.geluidUitleg")}</span>
              </span>
            </label>
          )}
        </Popover>
      </div>
    </>
  );
}
