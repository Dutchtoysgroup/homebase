"use client";

import type { ButtonHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";

/**
 * Verzendknop voor serveracties: zodra je klikt, draait er een rondje en is de knop even uit. Zo zie je meteen dat er
 * iets gebeurt (ook als de server even nodig heeft) en kun je niet per ongeluk twee keer verzenden.
 */
export function SubmitButton({ className = "btn", children, disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  return (
    <button {...rest} type="submit" className={className + (pending ? " is-pending" : "")} disabled={disabled || pending} aria-busy={pending || undefined}>
      {children}
    </button>
  );
}
