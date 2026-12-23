"use client";

import { useEffect, useRef, useState } from "react";
import { revertFieldsAction, saveTitle } from "@/app/actions";
import { opslaan } from "@/components/opslaan";
import { rememberUndo, useUndoScope } from "@/components/UndoLayer";
import { publishTitle, useDocumentTitle } from "@/lib/live-titles";
import { focusEditorStart } from "@/lib/editor-focus";
import { onKop } from "@/lib/pagina-kop";
import { t } from "@/lib/teksten";
import type { CellChange } from "@/lib/undo-model";
import { undoStack } from "@/lib/undo-stack";

/** Wat een open titel aan zijn stap meegeeft (`live`): de teruggezette naam meteen tonen. */
interface LiveTitel {
  toon: (titel: string) => void;
}

/**
 * Paginatitel die automatisch wordt opgeslagen (R29). Een keer bewerken (tot je het veld verlaat) is één stap voor
 * Ongedaan maken; lukt opslaan niet, dan springt de titel terug met "Niet opgeslagen · Opnieuw" (F3, F6).
 *
 * `autoSize`: zo breed als de titel zelf (de titelregel van een bord), met de opmaak van `className` op de buitenkant.
 */
export function TitleEditor({ pageId, initial, editable, className = "title-input", autoSize = false }: { pageId: string; initial: string; editable: boolean; className?: string; autoSize?: boolean }) {
  const [value, setValue] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Wat er staat, wat we het laatst verstuurden en wat de server zeker heeft. */
  const shown = useRef(initial);
  const saved = useRef(initial);
  const confirmed = useRef(initial);
  const typing = useRef(false);
  /** De stap van deze keer bewerken: groeit mee tot je het veld verlaat. */
  const session = useRef<CellChange | null>(null);

  const show = (next: string) => {
    shown.current = next;
    setValue(next);
    publishTitle(pageId, next);
  };

  const page = useRef(pageId);
  useEffect(() => {
    saved.current = initial;
    confirmed.current = initial;
    // Midden in het typen komt de vorige versie terug van de server: wat je nu typt, blijft staan.
    if (typing.current && page.current === pageId) return;
    page.current = pageId;
    shown.current = initial;
    setValue(initial);
  }, [pageId, initial]);
  useDocumentTitle(pageId, initial);
  const live: LiveTitel = {
    toon: (titel) => {
      saved.current = confirmed.current = titel;
      show(titel);
    },
  };
  useUndoScope(`titel:${pageId}`, { live });

  // Een sjabloon vulde de titel in (al opgeslagen, zonder de spatie waar je achter verder typt).
  const veld = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => onKop(pageId, (kop) => {
    if (kop.titel === undefined) return;
    saved.current = confirmed.current = kop.titel.trim();
    show(kop.titel);
    if (kop.cursor) requestAnimationFrame(() => {
      const el = veld.current;
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [pageId]);

  /** Eén stap per keer bewerken: de titel van vóór het typen, en wat er het laatst is opgeslagen. */
  const remember = (before: string, after: string) => {
    if (session.current) return void (session.current.after.title = after);
    const change: CellChange = { rowId: pageId, before: { title: before, props: {} }, after: { title: after, props: {} } };
    session.current = change;
    rememberUndo({
      label: t("ongedaanBord.naam"),
      scope: `titel:${pageId}`,
      cells: [change],
      // De server vergelijkt met wat er nu staat, dus dit kan ook als je intussen op een andere pagina bent.
      run: async (step, open) => {
        const c = step.cells?.[0];
        if (!c) return { restored: 0, skipped: 0 };
        const r = await revertFieldsAction(c);
        if (r.patch?.title !== undefined) {
          if (open) (open as LiveTitel).toon(r.patch.title);
          else publishTitle(c.rowId, r.patch.title);
        }
        return r;
      },
    });
  };

  function save(raw: string) {
    const next = raw.trim();
    if (next === saved.current.trim()) return;
    void opslaan({
      key: `titel:${pageId}`,
      queue: { key: `titel:${pageId}`, label: t("opslaan.naamVan", { titel: next || t("item.naamloos") }) },
      apply: () => {
        remember(saved.current, next);
        saved.current = next;
        if (shown.current.trim() !== next) show(next);
      },
      send: () => saveTitle(pageId, next),
      commit: () => void (confirmed.current = next),
      revert: () => {
        undoStack().forget(pageId, "title", next, confirmed.current);
        session.current = null;
        saved.current = confirmed.current;
        // Typte je intussen verder, dan blijft dat staan: die versie wordt zo opnieuw bewaard.
        if (shown.current.trim() === next) show(confirmed.current);
      },
    });
  }

  if (!editable) return <h1 className={className}>{initial || "Naamloos"}</h1>;

  const field = {
    autoComplete: "off",
    "data-1p-ignore": true,
    "data-lpignore": "true",
    "data-bwignore": true,
    "data-form-type": "other",
    id: "page-title",
    value,
    placeholder: "Naamloos",
    "aria-label": "Paginatitel",
    autoFocus: !initial,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      // Een titel is één regel tekst; geplakte regeleinden worden spaties.
      const next = e.target.value.replace(/\s*[\r\n]+\s*/g, " ");
      show(next);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => save(next), 600);
    },
    onFocus: () => void (typing.current = true),
    onBlur: () => {
      if (timer.current) clearTimeout(timer.current);
      typing.current = false;
      save(shown.current);
      session.current = null;
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
      e.preventDefault();
      // Naar het begin van de inhoud (PB-2), zoals in Notion; zonder editor (bord, nog aan het laden) alleen klaar.
      // Beide halen de focus uit de titel, en onBlur slaat hem op.
      const input = e.currentTarget;
      if (!focusEditorStart(pageId)) input.blur();
    },
  };
  return (
    <div>
      {autoSize ? (
        <span className={className + " title-sizer"} data-value={value || "Naamloos"}>
          <input {...field} size={1} />
        </span>
      ) : (
        // Een tekstvak, zodat een lange titel over meerdere regels loopt; de kopie in data-value bepaalt de hoogte.
        <div className={className + " title-wrap"} data-value={value || "Naamloos"}>
          <textarea {...field} ref={veld} rows={1} />
        </div>
      )}
    </div>
  );
}
