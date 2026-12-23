"use client";

import type { ButtonHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";

/**
 * Verzendknop voor serveracties: zodra je klikt, draait er een rondje en doet nog eens klikken niets. Zo zie je meteen
 * dat er iets gebeurt (ook als de server even nodig heeft) en kun je niet per ongeluk twee keer verzenden. De knop gaat
 * niet echt uit, zodat hij de focus houdt.
 */
export function SubmitButton({ className = "btn", children, disabled, onClick, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  return (
    <button {...rest} type="submit" className={className + (pending ? " is-pending" : "")} disabled={disabled} aria-disabled={pending || undefined} aria-busy={pending || undefined}
      onClick={(e) => {
        // Enter in een veld gaat ook via deze knop: nog bezig betekent niet nog eens verzenden.
        if (pending) return e.preventDefault();
        onClick?.(e);
      }}>
      {children}
    </button>
  );
}
