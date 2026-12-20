"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { CircleCheck, Undo2 } from "lucide-react";

/**
 * Korte melding onderin beeld ("Link gekopieerd", "Kopie gemaakt"), met eventueel één link erbij. Verdwijnt vanzelf.
 * Schermlezers lezen hem voor (aria-live).
 */
/** `icon: "undo"` toont alleen een klein pijltje terug (met `label` als naam voor schermlezers en tooltip). */
type ToastAction = { label: string; run: () => void; icon?: "undo" };
/** `actions`: meer knoppen na `action`, bijvoorbeeld "Openen · Ongedaan maken" (spelregel: alles ook met de muis). */
type Toast = { id: number; text: string; href?: string; linkText?: string; error?: boolean; success?: boolean; action?: ToastAction; actions?: ToastAction[] };

let current: Toast | null = null;
let seq = 0;
const listeners = new Set<() => void>();

export function showToast(text: string, opts: { href?: string; linkText?: string; error?: boolean; success?: boolean; action?: ToastAction; actions?: ToastAction[] } = {}) {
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
    const t = setTimeout(() => setHidden(toast.id), toast.error || ((toast.action || toast.actions?.length) && !toast.success) ? 8000 : toast.success ? 5000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const visible = toast && hidden !== toast.id;
  return (
    <div className="toast-region" role="status" aria-live="polite">
      {visible && (
        <div className={"toast" + (toast.error ? " toast-error" : "") + (toast.success ? " toast-success" : "")} key={toast.id}>
          {toast.success && <CircleCheck aria-hidden className="toast-icon" />}
          <span>{toast.text}</span>
          {toast.href && (
            <Link href={toast.href} className="toast-link" onClick={() => setHidden(toast.id)}>
              {toast.linkText ?? "Openen"}
            </Link>
          )}
          {toast.actions?.map((a) => (
            <button key={a.label} type="button" className="toast-link toast-action" onClick={() => { setHidden(toast.id); a.run(); }}>
              {a.label}
            </button>
          ))}
          {toast.action &&
            (toast.action.icon === "undo" ? (
              <button
                type="button"
                className="toast-icon-btn"
                aria-label={toast.action.label}
                title={toast.action.label}
                onClick={() => {
                  setHidden(toast.id);
                  toast.action!.run();
                }}
              >
                <Undo2 aria-hidden />
              </button>
            ) : (
              <button type="button" className="toast-link toast-action" onClick={() => { setHidden(toast.id); toast.action!.run(); }}>
                {toast.action.label}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
