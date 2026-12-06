"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { saveTitle } from "@/app/actions";
import { publishTitle, useDocumentTitle } from "@/lib/live-titles";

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

  const input = (
      <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
        id="page-title"
        className={autoSize ? undefined : className}
        size={autoSize ? 1 : undefined}
        value={value}
        placeholder="Naamloos"
        aria-label="Paginatitel"
        autoFocus={!initial}
        onChange={(e) => {
          const next = e.target.value;
          setValue(next);
          publishTitle(pageId, next);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => save(next), 600);
        }}
        onBlur={() => {
          if (timer.current) clearTimeout(timer.current);
          save(value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
      />
  );
  return (
    <div>
      {autoSize ? (
        <span className={className + " title-sizer"} data-value={value || "Naamloos"}>
          {input}
        </span>
      ) : (
        input
      )}
      {/* De editor toont al "Opgeslagen"; hier alleen een melding als de titel niet is opgeslagen. */}
      <div className="title-status" aria-live="polite">
        {status === "fout" && "De titel is niet opgeslagen. Controleer je verbinding en probeer het opnieuw."}
      </div>
    </div>
  );
}
