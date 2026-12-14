"use client";

import { useDeferredValue, useId, useMemo, useState } from "react";
import { CopyCheck } from "lucide-react";
import { openItem } from "@/components/ItemPanel";
import { similarTitles, type SimilarCandidate } from "@/lib/similar-titles";
import { t } from "@/lib/teksten";

export type SimilarItem = SimilarCandidate & { hint?: string };

/**
 * Nieuw item of subitem. Laat de browser het concept bewaren; pas bij bevestigen verandert de tabel. Met `similar`
 * (1.60) zie je tijdens het typen welke items er al op lijken, zodat er geen dubbele ontstaan; klik om dat item te
 * openen. Enter voegt gewoon toe.
 */
export function AddItemInput({ label, placeholder, autoFocus, onAdd, similar }: {
  label: string;
  placeholder: string;
  autoFocus?: boolean;
  onAdd: (title: string) => void;
  similar?: SimilarItem[];
}) {
  const [text, setText] = useState("");
  const boxId = useId();
  const deferred = useDeferredValue(text);
  const matches = useMemo(() => (similar?.length ? similarTitles(deferred, similar) : []), [deferred, similar]);
  const submit = (input: HTMLInputElement) => {
    const title = input.value.trim();
    input.value = "";
    setText("");
    if (title) onAdd(title);
  };
  return (
    <span className="mb-add-wrap">
      <input
        autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
        className="mb-add-input"
        placeholder={placeholder}
        aria-label={label}
        autoFocus={autoFocus}
        aria-describedby={matches.length ? boxId : undefined}
        onInput={(e) => setText(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") submit(e.currentTarget);
          if (e.key === "Escape") {
            e.currentTarget.value = "";
            setText("");
          }
        }}
        onBlur={(e) => submit(e.currentTarget)}
      />
      {matches.length > 0 && (
        <span className="mb-similar" id={boxId} role="status">
          <span className="mb-similar-head"><CopyCheck aria-hidden /> {matches.length === 1 ? t("dubbel.eenLijktOp") : t("dubbel.lijkenOp", { n: matches.length })}</span>
          {matches.map((m) => (
            <button
              key={m.id}
              type="button"
              className="mb-similar-item"
              // Niet de focus pakken: anders voegt het verlaten van het veld het item alsnog toe.
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                const input = (e.currentTarget.closest(".mb-add-wrap")?.querySelector("input") as HTMLInputElement | null);
                if (input) input.value = "";
                setText("");
                openItem(m.id);
              }}
            >
              <b>{m.title}</b>
              {m.hint && <span className="muted">{m.hint}</span>}
            </button>
          ))}
          <span className="muted mb-similar-tip">{t("dubbel.tip")}</span>
        </span>
      )}
    </span>
  );
}
