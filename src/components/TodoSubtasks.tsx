"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { addSubtaskAction, completeNoteTask, deleteDatabaseRow, getSubtasks, setTaskDone, undoCompleteNoteTask } from "@/app/actions";
import { SubtaskList } from "@/components/database/notes-parts";
import { announceRowsChanged, ROWS_CHANGED } from "@/components/database/useDatabase";
import { showToast } from "@/components/Toast";
import { dayKey } from "@/lib/db-model";
import type { NoteItem } from "@/lib/notes-model";
import type { SubtaskBlock } from "@/lib/notes";
import type { Regel } from "@/lib/invoer-model";
import { opdrachtVan, waarTekst } from "@/lib/invoer-tekst";
import { t } from "@/lib/teksten";
import { offerUndo } from "./UndoLayer";
import type { Terug } from "./Invoerregel";
import { openItem } from "./ItemPanel";

/**
 * De subtaken van een to-do in het itempaneel (Mijn werk) en op de losse pagina (#51). Het blok zelf is dat van
 * Notities & taken (SubtaskList); hier zit alleen het laden en opslaan, want die schermen hebben de database niet in
 * de browser.
 */
export function TodoSubtasks({ parentId, initial, inPanel = false }: { parentId: string; initial: SubtaskBlock; inPanel?: boolean }) {
  const router = useRouter();
  const [block, setBlock] = useState(initial);
  const loadNo = useRef(0);

  const load = useCallback(async () => {
    const no = ++loadNo.current;
    const fresh = await getSubtasks(parentId).catch(() => null);
    // Een ouder antwoord mag een nieuwer niet overschrijven.
    if (fresh && no === loadNo.current) setBlock(fresh);
  }, [parentId]);

  // Ergens anders op het scherm iets veranderd (bijvoorbeeld afgevinkt in de lijst van Mijn werk), of hier zelf.
  useEffect(() => {
    const onChange = () => void load();
    window.addEventListener(ROWS_CHANGED, onChange);
    return () => window.removeEventListener(ROWS_CHANGED, onChange);
  }, [load]);

  const toggle = async (i: NoteItem) => {
    const before = block;
    loadNo.current++;
    setBlock((b) => ({ ...b, items: b.items.map((x) => (x.id === i.id ? { ...x, done: !i.done } : x)) }));
    try {
      if (i.done) {
        const r = await setTaskDone(i.id, false);
        if (!r.ok) throw new Error(r.error);
      } else {
        const r = await completeNoteTask(i.id);
        if (r.next) {
          showToast(t("subtaken.volgendeKeer", { titel: i.title || t("item.naamloos") }), {
            action: { label: t("ongedaan"), run: () => void undoCompleteNoteTask(i.id, r.undo).then(announceRowsChanged) },
          });
        }
      }
    } catch {
      setBlock(before);
      showToast(t("subtaken.nietGelukt"), { error: true });
    }
    announceRowsChanged();
  };

  /** Lukt het niet, dan komt de tekst terug in het veld; typte je al door, dan bewaart Opnieuw deze alsnog. */
  const add = async (regel: Regel, terug: Terug) => {
    const r = await addSubtaskAction(parentId, opdrachtVan(regel)).catch(() => null);
    if (!r?.ok) {
      terug.herstel();
      showToast(r?.error ?? t("subtaken.toevoegenMislukt"), { error: true, actions: [{ label: t("invoer.opnieuw"), run: () => { terug.haalWeg(); void add(regel, terug); } }] });
      return;
    }
    const id = r.id;
    announceRowsChanged();
    // Dezelfde terugkoppeling als elke invoer (F5): waar hij staat, Openen en Ongedaan maken.
    const waar = regel.deadline ? waarTekst({ deadline: regel.deadline }, dayKey(new Date())) : t("bordInvoer.toegevoegd");
    offerUndo(waar, {
      label: t("invoer.weggehaald", { titel: regel.titel }),
      run: async () => {
        await deleteDatabaseRow(id);
        announceRowsChanged();
        return { restored: 1, skipped: 0 };
      },
    }, { actions: [{ label: t("invoer.openen"), run: () => (inPanel ? openItem(id) : router.push(`/p/${id}`)) }] });
  };

  return (
    <SubtaskList
      items={block.items}
      canAdd={block.canEdit}
      editable={() => block.canEdit}
      today={dayKey(new Date())}
      onAdd={add}
      onToggle={(i) => void toggle(i)}
      onOpen={(i) => (inPanel ? openItem(i.id) : router.push(`/p/${i.id}`))}
    />
  );
}
