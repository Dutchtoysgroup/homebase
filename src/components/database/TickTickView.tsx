"use client";

import { showToast } from "@/components/Toast";
import { t } from "@/lib/teksten";
import { showUndoToast } from "@/components/UndoLayer";
import { formatDay } from "@/lib/datum";
import { NoteMenu } from "./notes-menu";
import { opMijnDag } from "./notes/mijn-dag";
import { ColumnHandle, type NotesProps } from "./notes/shared";
import { useNotesController } from "./notes/useNotesController";
import { NotesSide } from "./notes/NotesSide";
import { NotesList } from "./notes/NotesList";
import { NotitiesSide } from "./notes/NotitiesSide";
import { NotitiesList } from "./notes/NotitiesList";
import { listKind } from "@/lib/notes-model";
import { NotesDetail } from "./notes/NotesDetail";
import { NotesWidget } from "./notes/NotesWidget";

export type { AssignedSource, ItemLinksSource, NotesMode, NotesProps, SharedSource, TodoSource } from "./notes/shared";
export { noteDate } from "./notes/shared";

/**
 * Notities en taken in de stijl van TickTick: snel en simpel. Drie vormen van één onderdeel:
 * - "full": het scherm Notities (/notities), over de hele hoogte, met je persoonlijke To Do erbij, sneltoetsen en de
 *   notitie in de URL;
 * - "page": de weergave TickTick op de pagina van de database;
 * - "widget": als blok op een andere pagina (bijvoorbeeld je werkplek).
 *
 * Links slimme lijsten (Vandaag, Volgende 7 dagen, …), mappen en lijsten (notitie- of takenlijsten, met kleur); in het
 * midden de lijst, het bord of de kalender; rechts de notitie of taak in de editor. Snel omdat filteren in de browser
 * gebeurt, geopende notities bewaard blijven (en de buren alvast worden opgehaald) en wat je typt direct in de lijst
 * staat.
 *
 * De logica staat in notes/useNotesController.tsx; de zijbalk, lijst, detail en het blok staan in notes/.
 */

export function TickTickView(props: NotesProps) {
  const ui = useNotesController(props);
  if (ui.mode === "widget") return <NotesWidget ui={ui} />;
  const { nieuw, magWeg, closeMenu, datesFor, editable, editableOf, layout, listProp, menu, menuItem, mode, moveToList, options, pinProp, remove, rootRef, router, schemaEditable, selected, setDue, setPriority, sideOpen, startFocusOn, today, toggleDone, togglePin, wide } = ui;
  return (
    <div
      ref={rootRef}
      className={`tt tt-${mode}` + (nieuw ? " nt" : "") + (selected ? " tt-has-note" : "") + (sideOpen ? "" : " tt-side-closed") + (wide ? " tt-wide" : "")}
      style={layout.desktop ? { gridTemplateColumns: layout.columns({ sideOpen, wide, detailOpen: Boolean(selected) }) } : undefined}
    >
      {layout.desktop && sideOpen && <ColumnHandle label="Breedte van de lijsten" which="side" layout={layout} left={layout.widths.side} />}
      {layout.desktop && !wide && <ColumnHandle label="Breedte van het overzicht" which="list" layout={layout} left={(sideOpen ? layout.widths.side : 0) + layout.widths.list} />}
      {layout.desktop && wide && selected && <ColumnHandle label="Breedte van de notitie" which="detail" layout={layout} right={layout.widths.detail} />}
      {nieuw ? <NotitiesSide ui={ui} /> : <NotesSide ui={ui} />}

      {nieuw ? <NotitiesList ui={ui} /> : <NotesList ui={ui} />}

      <NotesDetail ui={ui} />
      {menu && menuItem && (
        <NoteMenu
          key={menu.id + menu.x + menu.y}
          item={menuItem}
          anchor={{ x: menu.x, y: menu.y }}
          today={today}
          zonderLijst={nieuw ? t("notities2.zonderLijst") : undefined}
          caps={{
            edit: editableOf(menuItem),
            dates: datesFor(menuItem),
            priority: menuItem.source !== "assigned" && menuItem.source !== "shared",
            pin: menuItem.source === "notes" && editable && Boolean(pinProp || schemaEditable),
            lists: menuItem.source === "notes" && listProp ? (nieuw ? options.filter((o) => listKind(o) === "note") : options) : null,
            remove: magWeg(menuItem),
            focus: menuItem.kind === "task" && !menuItem.done,
          }}
          actions={{
            toggleDone: () => void toggleDone(menuItem),
            setDue: (day) => void setDue(menuItem, day),
            verzet: (day) => void setDue(menuItem, day).then((stap) => stap && showUndoToast(t("verzetten.gezet", { titel: menuItem.title || t("item.naamloos"), dag: formatDay(day, { today }) }), stap)),
            mijnDag: () => void opMijnDag(menuItem, today),
            setPriority: (p) => void setPriority(menuItem, p),
            togglePin: () => void togglePin(menuItem),
            moveTo: (id) => moveToList(menuItem, id, true),
            openPage: () => router.push(`/p/${menuItem.id}`),
            copyLink: () =>
              void navigator.clipboard
                .writeText(`${window.location.origin}/notities?notitie=${menuItem.id}`)
                .then(() => showToast("Link gekopieerd"), () => showToast("Kopiëren is niet gelukt.", { error: true })),
            remove: () => remove(menuItem),
            focus: () => void startFocusOn(menuItem),
          }}
          onClose={closeMenu}
        />
      )}
    </div>
  );
}
