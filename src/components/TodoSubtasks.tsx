"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { addSubtaskAction, completeNoteTask, getSubtasks, setTaskDone, undoCompleteNoteTask } from "@/app/actions";
import { SubtaskList } from "@/components/database/notes-parts";
import { announceRowsChanged, ROWS_CHANGED } from "@/components/database/useDatabase";
import { showToast } from "@/components/Toast";
import { dayKey } from "@/lib/db-model";
import type { NoteItem } from "@/lib/notes-model";
import type { SubtaskBlock } from "@/lib/notes";
import { t } from "@/lib/teksten";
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

  const add = async (title: string) => {
    const r = await addSubtaskAction(parentId, title).catch(() => null);
    if (!r?.ok) showToast(r?.error ?? t("subtaken.toevoegenMislukt"), { error: true });
    announceRowsChanged();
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
