"use client";

import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Op een bord staan de knoppen van een weergave (zoomen, Vandaag, Planning) rechts in de werkbalk, zoals in Monday.
 * Het bord geeft daarvoor een plek door; een weergave zonder bord eromheen (een gewone database) tekent ze zelf.
 */
const Slot = createContext<HTMLElement | null>(null);

export const ToolbarSlotProvider = Slot.Provider;

/** In de werkbalk van het bord als die er is; anders `fallback` met de knoppen erin. */
export function ViewTools({ children, fallback }: { children: ReactNode; fallback: (tools: ReactNode) => ReactNode }) {
  const slot = useContext(Slot);
  return slot ? createPortal(children, slot) : <>{fallback(children)}</>;
}

/** Of de knoppen in de werkbalk van een bord staan (dan compacter, zoals het zoomen als keuzelijst). */
export function useInToolbar() {
  return useContext(Slot) !== null;
}
