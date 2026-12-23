"use client";

import { useEffect, useRef } from "react";
import { laterChangeAction } from "@/app/actions";
import { openItem } from "@/components/ItemPanel";
import { showToast } from "@/components/Toast";
import { desktop } from "@/lib/desktop-client";
import { t } from "@/lib/teksten";
import { conflictTekst } from "@/lib/undo-conflict";
import type { UndoConflict } from "@/lib/undo-model";
import { isRedoKey, isTextField, isUndoKey, undoStack, type NewUndoStep, type UndoResult, type UndoScopeHandlers, type UndoTarget } from "@/lib/undo-stack";

/**
 * De ongedaan-maken-laag in de browser (bouwsteen F3): de toetsen, de meldingen en de brug met de desktop-app. De
 * stapel zelf en de uitleg van de API staan in `src/lib/undo-stack.ts`.
 *
 * - `<UndoLayer />` staat één keer in de werkplek (layout): Ctrl+Z / Cmd+Z buiten tekstvelden draait je laatste stap
 *   terug, waar je ook bent; in een tekstveld blijft het de gewone tekst-undo.
 * - In de desktop-app gaan Bewerk › Herstel en Opnieuw via de brug (`onEditCommand`, besluit 48): buiten een tekstveld
 *   naar deze laag, anders het oude gedrag. Zonder brug (browser, oude app) werkt alles via de toets.
 */

/** Hoe lang na een toetsaanslag een verzoek uit het desktopmenu nog dezelfde aanslag is (Linux en Windows sturen beide). */
const ECHO_MS = 700;
/** De laatste Ctrl+Z (of opnieuw) die de pagina zag, en of deze laag hem afhandelde. */
let lastKey: { at: number; command: "undo" | "redo"; handled: boolean } | null = null;

/** Eén stap op de stapel. Geeft het id, voor een eigen knop. */
export function rememberUndo(step: NewUndoStep, target?: UndoTarget): string | null {
  return undoStack().push(step, target);
}

/** Meer wijzigingen als één stap (zie `UndoStack.batch`). */
export function undoBatch<T>(label: string | null, fn: () => T, opts?: { keepOpen?: boolean; scope?: string }) {
  return undoStack().batch(label, fn, opts);
}

/**
 * Een stap terugdraaien en zeggen hoe het ging. Zonder `id` de laatste stap (Ctrl+Z), met `id` die van een knop.
 * `quiet`: alleen iets zeggen als het niet (helemaal) lukte; de knop in de melding liet al zien wat er gebeurt.
 */
export async function undoAndTell(id?: string | null, opts: { quiet?: boolean } = {}): Promise<UndoResult | null> {
  if (id === null) return null;
  const r = await undoStack().undo(id);
  if (r.status === "error") {
    const stepId = r.stepId;
    showToast(r.text, { error: true, action: stepId ? { label: t("ongedaan.opnieuw"), run: () => void undoAndTell(stepId) } : undefined });
  } else if (r.conflict) {
    await tellConflict(r, r.conflict);
  } else if (!(opts.quiet && r.status === "done")) {
    showToast(r.text);
  }
  return r;
}

/** Zo lang wachten we op wie het was; daarna de tekst zonder naam. */
const WIE_MS = 1500;

/** "Kim wijzigde dit om 14:10; niet teruggezet · Bekijk". Weten we dat niet (op tijd), dan de tekst zonder naam. */
async function tellConflict(r: UndoResult, conflict: UndoConflict) {
  const who = conflict.who ?? await Promise.race([
    laterChangeAction(conflict.rowId, conflict.property, conflict.left).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), WIE_MS)),
  ]);
  if (!who) return showToast(r.text);
  const zin = conflictTekst(who);
  showToast(r.status === "partial" ? t("ongedaanBord.deelsWie", { stap: r.label ?? "", zin }) : zin, {
    action: { label: t("ongedaanBord.bekijk"), run: () => openItem(conflict.rowId) },
  });
}

/**
 * Een stap op de stapel en een melding met "Ongedaan maken" erbij (die knop draait precies deze stap terug). Extra
 * knoppen ervoor (zoals "Openen") in `actions`. Geeft het id van de stap.
 */
export function offerUndo(
  text: string,
  step: NewUndoStep,
  opts: { actions?: { label: string; run: () => void }[]; quiet?: boolean; success?: boolean } = {},
): string | null {
  const id = rememberUndo(step);
  showUndoToast(text, id, opts);
  return id;
}

/** De melding voor een stap die al op de stapel staat (bijvoorbeeld uit `undoBatch`). */
export function showUndoToast(text: string, stepId: string | null, opts: { actions?: { label: string; run: () => void }[]; quiet?: boolean; success?: boolean } = {}) {
  const undo = stepId ? { label: t("ongedaan"), run: () => void undoAndTell(stepId, { quiet: opts.quiet }) } : null;
  const actions = [...(opts.actions ?? []), ...(undo ? [undo] : [])];
  showToast(text, actions.length > 1 ? { actions, success: opts.success } : { action: actions[0], success: opts.success });
}

/** Zolang dit scherm open is: na terugdraaien opnieuw laden, en stappen die het scherm nodig hebben, kunnen terug. */
export function useUndoScope(scope: string, handlers: UndoScopeHandlers) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const proxy: UndoScopeHandlers = {
      reload: () => ref.current.reload?.(),
      onError: () => ref.current.onError?.(),
      get live() {
        return ref.current.live;
      },
    };
    return undoStack().registerScope(scope, proxy);
  }, [scope]);
}

/**
 * Ctrl+Z / Cmd+Z uit een toetsaanslag: buiten tekstvelden je laatste stap terug. Geeft true als hij is afgehandeld.
 * Voor schermen die hun toetsen zelf afvangen (het bord houdt zijn toetsen voor zich, zodat de editor eromheen ze niet
 * krijgt); verder doet `<UndoLayer />` dit voor de hele pagina.
 */
export function undoFromKey(e: Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "key" | "target" | "defaultPrevented" | "preventDefault">): boolean {
  if (!isUndoKey(e) || e.defaultPrevented || isTextField(e.target)) return false;
  e.preventDefault();
  if (lastKey) lastKey.handled = true;
  void undoAndTell();
  return true;
}

/**
 * Bewerk › Herstel of Opnieuw uit het menu van de desktop-app. Geeft true als de web-app het afhandelde; false: de app
 * doet het oude (tekst-undo van het venster).
 */
function onDesktopEdit(command: "undo" | "redo"): boolean {
  // Dezelfde toetsaanslag die de pagina al zag (Linux en Windows sturen hem ook nog naar het menu): niet nog eens.
  if (lastKey && lastKey.command === command && Date.now() - lastKey.at < ECHO_MS) return lastKey.handled;
  // Opnieuw doen kent de laag (nog) niet; in een tekstveld is het de tekst-undo.
  if (command === "redo" || isTextField(document.activeElement)) return false;
  void undoAndTell();
  return true;
}

/** Eén keer in de werkplek: de toetsen en de desktop-brug. Tekent niets. */
export function UndoLayer() {
  useEffect(() => {
    // Eerst (capture): onthouden dat er een Ctrl+Z was, ook als een scherm hem daarna voor zich houdt.
    const note = (e: KeyboardEvent) => {
      if (isUndoKey(e)) lastKey = { at: Date.now(), command: "undo", handled: false };
      else if (isRedoKey(e)) lastKey = { at: Date.now(), command: "redo", handled: false };
    };
    // Daarna (bubble): niemand anders deed er iets mee, dan deze laag.
    const onKey = (e: KeyboardEvent) => void undoFromKey(e);
    window.addEventListener("keydown", note, true);
    document.addEventListener("keydown", onKey);
    const stop = desktop()?.onEditCommand?.(onDesktopEdit);
    return () => {
      window.removeEventListener("keydown", note, true);
      document.removeEventListener("keydown", onKey);
      stop?.();
    };
  }, []);
  return null;
}
