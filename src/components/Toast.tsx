"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * Korte melding onderin beeld ("Link gekopieerd", "Kopie gemaakt"), met eventueel één link erbij. Verdwijnt vanzelf.
 * Schermlezers lezen hem voor (aria-live).
 */
type Toast = { id: number; text: string; href?: string; linkText?: string; error?: boolean };

let current: Toast | null = null;
let seq = 0;
const listeners = new Set<() => void>();

export function showToast(text: string, opts: { href?: string; linkText?: string; error?: boolean } = {}) {
  current = { id: ++seq, text, ...opts };
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function Toaster() {
  const toast = useSyncExternalStore(subscribe, () => current, () => null);
  const [hidden, setHidden] = useState<number | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setHidden(toast.id), toast.error ? 6000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const visible = toast && hidden !== toast.id;
  return (
    <div className="toast-region" role="status" aria-live="polite">
      {visible && (
        <div className={"toast" + (toast.error ? " toast-error" : "")} key={toast.id}>
          <span>{toast.text}</span>
          {toast.href && (
            <Link href={toast.href} className="toast-link" onClick={() => setHidden(toast.id)}>
              {toast.linkText ?? "Openen"}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
