"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { CircleCheck, Undo2 } from "lucide-react";
import { volgToetsenbord } from "@/lib/toetsenbord";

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

/** Een venster dat met showModal() open staat (oudere browsers zonder :modal: elk open venster). */
function isModal(d: HTMLDialogElement) {
  try {
    return d.matches(":modal");
  } catch {
    return true;
  }
}

export function Toaster() {
  const toast = useSyncExternalStore(subscribe, () => current, () => null);
  const [hidden, setHidden] = useState<number | null>(null);
  // Boven het toetsenbord van een telefoon (MOB-14); het blad van Vastleggen gebruikt dezelfde maat.
  useEffect(volgToetsenbord, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setHidden(toast.id), toast.error || ((toast.action || toast.actions?.length) && !toast.success) ? 8000 : toast.success ? 5000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // Een open venster (modale dialog) maakt de rest van de pagina onklikbaar. Verschijnt de melding terwijl er een
  // venster open is, dan staat hij in dat venster, zodat "Ongedaan maken" ook met de muis werkt (spelregel 1.4).
  const [host, setHost] = useState<HTMLDialogElement | null>(null);
  useEffect(() => {
    if (!toast) return;
    const open = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].filter(isModal).at(-1) ?? null;
    setHost(open);
    if (!open) return;
    const back = () => setHost(null);
    open.addEventListener("close", back);
    return () => open.removeEventListener("close", back);
  }, [toast]);

  const visible = toast && hidden !== toast.id;
  // Op een smal scherm staat zo'n korte bevestiging op één regel, zodat de knoppen ernaast passen. Een fout, of een
  // melding die alleen uit tekst bestaat, mag er twee nemen: daar is de zin zelf het bericht.
  const kort = toast && !toast.error && Boolean(toast.href || toast.action || toast.actions?.length);
  const region = (
    <div className="toast-region" role="status" aria-live="polite">
      {visible && (
        <div className={"toast" + (toast.error ? " toast-error" : "") + (toast.success ? " toast-success" : "") + (kort ? " toast-kort" : "")} key={toast.id}>
          {toast.success && <CircleCheck aria-hidden className="toast-icon" />}
          <span title={kort ? toast.text : undefined}>{toast.text}</span>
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
  return host && host.isConnected ? createPortal(region, host) : region;
}
