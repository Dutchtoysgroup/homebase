"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** Een tekstveld met een knop om de inhoud te kopiëren (bijvoorbeeld een link). */
export function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="copy-field">
      <input readOnly value={value} aria-label={label} onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button"
        className="btn small"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            /* kopiëren mag niet: het veld is te selecteren */
          }
        }}
      >
        {copied ? <Check aria-hidden size={14} /> : <Copy aria-hidden size={14} />} {copied ? "Gekopieerd" : "Kopiëren"}
      </button>
    </div>
  );
}
