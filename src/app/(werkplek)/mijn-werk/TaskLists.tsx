"use client";

import { useRef, useState } from "react";
import { Check, ChevronDown, ChevronLeft, ListFilter, Pencil, Plus, Settings2, Trash2 } from "lucide-react";
import { Popover } from "@/components/database/Popover";
import { COLOR_LABELS, COLORS, type Color } from "@/lib/db-model";
import type { TaskList } from "@/lib/takenlijsten";
import { t } from "@/lib/teksten";

export const ListDot = ({ color }: { color: string }) => <span className={`mw-dot c-${color}`} aria-hidden />;

const noAutofill = { autoComplete: "off", "data-1p-ignore": true, "data-lpignore": "true", "data-bwignore": true, "data-form-type": "other" } as const;

/** Naam typen en Enter: een nieuwe lijst. Meer dan een naam is niet nodig; de kleur kiest Homebase. */
export function NewList({ onCreate }: { onCreate: (name: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <form className="mw-list-new" onSubmit={(e) => {
      e.preventDefault();
      const name = input.current?.value.trim();
      if (!name) return;
      input.current!.value = "";
      onCreate(name);
    }}>
      <Plus aria-hidden />
      <input {...noAutofill} ref={input} maxLength={100} placeholder={t("takenlijst.nieuw")} aria-label={t("takenlijst.nieuwLabel")} />
    </form>
  );
}

/** Een to-do in een andere lijst zetten (in het menu van de rij). */
export function ListChoice({ lists, current, onPick, onCreate }: { lists: TaskList[]; current?: string; onPick: (l: TaskList) => void; onCreate: (name: string) => void }) {
  return (
    <>
      <ul className="opt-list" role="menu" aria-label={t("takenlijst.titel")}>
        {lists.map((l) => (
          <li key={l.id}>
            <button type="button" role="menuitemradio" aria-checked={l.id === current} onClick={() => onPick(l)}>
              <ListDot color={l.color} /> {l.name}
              {l.id === current && <Check aria-hidden className="tt-menu-check" />}
            </button>
          </li>
        ))}
      </ul>
      <NewList onCreate={onCreate} />
    </>
  );
}

/**
 * De keuze "Lijst" in de tabrij van Mijn werk: alleen de to-do's van één lijst zien, en je lijsten beheren (nieuw,
 * naam, kleur, verwijderen). Een lijst is een verfijning van To-do's; Alles, Items en To-do's zetten hem weer uit.
 */
export function ListFilterMenu({ lists, counts, current, onPick, onSave, onDelete }: {
  lists: TaskList[];
  counts: Map<string, number>;
  current: TaskList | null;
  onPick: (id: string | null) => void;
  onSave: (input: { id?: string; name?: string; color?: Color }) => void;
  onDelete: (l: TaskList) => void;
}) {
  const [managing, setManaging] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const edited = lists.find((l) => l.id === editing);
  return (
    <Popover
      label={current ? t("takenlijst.gekozen", { naam: current.name }) : t("takenlijst.kies")}
      triggerClassName={"mw-list-btn" + (current ? " is-on" : "")}
      trigger={<>{current ? <ListDot color={current.color} /> : <ListFilter aria-hidden />} <b>{current?.name ?? t("takenlijst.titel")}</b> <ChevronDown aria-hidden /></>}
      width={270}
      onClose={() => (setManaging(false), setEditing(null))}
    >
      {(close) =>
        edited ? (
          <div className="mw-list-edit">
            <button type="button" className="menu-back" onClick={() => setEditing(null)}><ChevronLeft aria-hidden /> {t("takenlijst.beheren")}</button>
            <input {...noAutofill}
              key={edited.id}
              autoFocus
              defaultValue={edited.name}
              maxLength={100}
              aria-label={t("takenlijst.naam")}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              onBlur={(e) => {
                const name = e.currentTarget.value.trim();
                if (name && name !== edited.name) onSave({ id: edited.id, name });
              }}
            />
            <div className="tt-colors" role="group" aria-label={t("takenlijst.kleur")}>
              {COLORS.map((c) => (
                <button key={c} type="button" className={`tt-color c-${c}` + (edited.color === c ? " on" : "")} title={COLOR_LABELS[c]} aria-label={COLOR_LABELS[c]} aria-pressed={edited.color === c} onClick={() => onSave({ id: edited.id, color: c })} />
              ))}
            </div>
            <button type="button" className="btn ghost small danger" disabled={lists.length < 2} onClick={() => (setEditing(null), onDelete(edited))}>
              <Trash2 aria-hidden /> {t("takenlijst.verwijderen")}
            </button>
            <span className="muted pop-note">{lists.length < 2 ? t("takenlijst.laatste") : t("takenlijst.verwijderUitleg", { naam: lists.find((l) => l.id !== edited.id)!.name })}</span>
          </div>
        ) : managing ? (
          <div className="mw-list-edit">
            <button type="button" className="menu-back" onClick={() => setManaging(false)}><ChevronLeft aria-hidden /> {t("takenlijst.titel")}</button>
            <ul className="opt-list">
              {lists.map((l) => (
                <li key={l.id}>
                  <button type="button" aria-label={t("takenlijst.aanpassen", { naam: l.name })} onClick={() => setEditing(l.id)}>
                    <ListDot color={l.color} /> {l.name} <Pencil aria-hidden className="tt-menu-check" />
                  </button>
                </li>
              ))}
            </ul>
            <NewList onCreate={(name) => onSave({ name })} />
          </div>
        ) : (
          <div className="menu">
            <ul className="opt-list" role="menu" aria-label={t("takenlijst.kies")}>
              <li>
                <button type="button" role="menuitemradio" aria-checked={!current} onClick={() => (close(), onPick(null))}>
                  <ListFilter aria-hidden className="inline-icon" /> {t("takenlijst.alle")}
                  {!current && <Check aria-hidden className="tt-menu-check" />}
                </button>
              </li>
              {lists.map((l) => (
                <li key={l.id}>
                  <button type="button" role="menuitemradio" aria-checked={l.id === current?.id} onClick={() => (close(), onPick(l.id))}>
                    <ListDot color={l.color} /> {l.name}
                    <span className="muted mw-list-n">{counts.get(l.id) ?? 0}</span>
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="menu-item" onClick={() => setManaging(true)}>
              <Settings2 aria-hidden /> {t("takenlijst.beheren")}
            </button>
          </div>
        )
      }
    </Popover>
  );
}
