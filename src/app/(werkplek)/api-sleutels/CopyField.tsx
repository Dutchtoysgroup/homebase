"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** Een adres om te kopiëren, met één klik. */
export function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="copy-field">
      <input readOnly value={value} aria-label={label} onFocus={(e) => e.target.select()} autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" />
      <button
        type="button"
        className="btn primary"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Gekopieerd" : "Kopiëren"}
      </button>
    </div>
  );
}
