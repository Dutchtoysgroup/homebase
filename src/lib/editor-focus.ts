"use client";

/**
 * Van de paginatitel naar de inhoud (PB-2): Enter in de titel zet de cursor aan het begin van de pagina. De titel en
 * de editor staan los van elkaar op de pagina (de editor laadt pas in de browser), dus ze praten via een event. Is
 * er (nog) geen editor voor die pagina, dan geeft `focusEditorStart` false en doet de titel wat hij altijd deed.
 */
const EVENT = "homebase:editor-focus";

type Detail = { pageId: string; handled: boolean };

export function focusEditorStart(pageId: string): boolean {
  const detail: Detail = { pageId, handled: false };
  window.dispatchEvent(new CustomEvent<Detail>(EVENT, { detail }));
  return detail.handled;
}

export function onEditorFocusRequest(pageId: string, focus: () => boolean) {
  const listener = (e: Event) => {
    const detail = (e as CustomEvent<Detail>).detail;
    if (detail.pageId !== pageId || detail.handled) return;
    detail.handled = focus();
  };
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
