"use client";

import { useCallback, useRef, useState } from "react";
import type { Task } from "@/lib/databases";
import type { NoteItem } from "@/lib/notes-model";
import type { ListSnapshot } from "@/lib/list-snapshot";
import { unpackList } from "@/lib/list-transfer";

/** Vraag alleen de lijst terug als er iets is veranderd. Een bewerking op
 * het scherm maakt de versie ongeldig, ook als het opslaan straks mislukt. */
export function useListSnapshot<T extends Task | NoteItem>(initial: ListSnapshot<T>) {
  const [items, setItems] = useState(() => unpackList(initial.items));
  const version = useRef<string | undefined>(initial.version);
  const edits = useRef(0);

  const begin = useCallback(() => {
    const atStart = edits.current;
    return {
      version: version.current,
      /** Geeft terug of de verse lijst is overgenomen. */
      apply(fresh: ListSnapshot<T> | null | undefined): boolean {
        // Een eerder gestarte verversing mag een nieuwe lokale wijziging niet terugdraaien.
        if (!fresh || edits.current !== atStart) return false;
        version.current = fresh.version;
        setItems(unpackList(fresh.items));
        return true;
      },
    };
  }, []);

  const edit = (update: (items: T[]) => T[]) => {
    edits.current++;
    version.current = undefined;
    setItems(update);
  };
  return { items, edit, begin };
}
