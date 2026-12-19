"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { saveTitle } from "@/app/actions";
import { publishTitle, useDocumentTitle } from "@/lib/live-titles";
import { focusEditorStart } from "@/lib/editor-focus";

/** Paginatitel die automatisch wordt opgeslagen (R29). */
/** `autoSize`: zo breed als de titel zelf (de titelregel van een bord), met de opmaak van `className` op de buitenkant. */
export function TitleEditor({ pageId, initial, editable, className = "title-input", autoSize = false }: { pageId: string; initial: string; editable: boolean; className?: string; autoSize?: boolean }) {
  const [value, setValue] = useState(initial);
  const [status, setStatus] = useState<"" | "bezig" | "opgeslagen" | "fout">("");
  const [, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saved = useRef(initial);

  useEffect(() => {
    setValue(initial);
    saved.current = initial;
  }, [pageId, initial]);
  useDocumentTitle(pageId, initial);

  function save(next: string) {
    if (next === saved.current) return;
    setStatus("bezig");
    startTransition(async () => {
      try {
        await saveTitle(pageId, next);
        saved.current = next;
        setStatus("opgeslagen");
      } catch {
        setStatus("fout");
      }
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
      setValue(next);
      publishTitle(pageId, next);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => save(next), 600);
    },
    onBlur: () => {
      if (timer.current) clearTimeout(timer.current);
      save(value);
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
          <textarea {...field} rows={1} />
        </div>
      )}
      {/* De editor toont al "Opgeslagen"; hier alleen een melding als de titel niet is opgeslagen. */}
      <div className="title-status" aria-live="polite">
        {status === "fout" && "De titel is niet opgeslagen. Controleer je verbinding en probeer het opnieuw."}
      </div>
    </div>
  );
}
