"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

/**
 * Verzendknop voor iets wat je niet per ongeluk wilt doen: de eerste klik vraagt "Zeker weten?", pas de tweede
 * verstuurt het formulier. Na een paar seconden zonder tweede klik gaat de knop terug.
 */
export function ConfirmSubmit({ children, confirm = "Zeker weten? Klik nog eens", className = "btn danger" }: { children: ReactNode; confirm?: string; className?: string }) {
  const [armed, setArmed] = useState(false);
  const { pending } = useFormStatus();
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="submit"
      className={className + (pending ? " is-pending" : "")}
      disabled={pending}
      aria-busy={pending || undefined}
      onClick={(e) => {
        if (!armed) {
          e.preventDefault();
          setArmed(true);
        }
      }}
    >
      {armed ? confirm : children}
    </button>
  );
}
