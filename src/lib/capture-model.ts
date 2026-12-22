import type { Opties } from "./invoer-model";

/**
 * Wat Snel vastleggen en quick_capture lezen (dezelfde regel voor de chips op het scherm en het opslaan). Kies je
 * Notitie, dan telt een losse tijd niet: "Idee van 14:00" blijft een notitie; "Bellen morgen 14:00" wordt een to-do.
 */
export const captureOpties = (doel: "note" | "todo", letterlijk?: string[]): Opties => ({
  tijd: doel === "todo" ? true : "metDag",
  weg: (letterlijk ?? []).map((tekst) => ({ tekst })),
});
