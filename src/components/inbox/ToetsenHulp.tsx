"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { t } from "@/lib/teksten";
import { opMac } from "@/components/Toetsen";
import { INBOX_TOETSEN, toonActie } from "./toetsen";

/**
 * Het kleine overzicht onder ?: welke toetsen er in de Inbox werken. Esc of ? sluit. De toetsen en namen komen uit het
 * commandoregister (via ./toetsen.ts); het eigen overzicht blijft, omdat het gezamenlijke ook toetsen van de gewone
 * lijsten toont die hier niet werken (N, T) en de Inbox-uitleg mist.
 */
export function ToetsenHulp({ onSluit }: { onSluit: () => void }) {
  const sluit = useRef<HTMLButtonElement>(null);
  const mac = opMac();
  useEffect(() => {
    sluit.current?.focus();
    const toets = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "?") {
        e.preventDefault();
        e.stopPropagation();
        onSluit();
      }
    };
    document.addEventListener("keydown", toets, true);
    return () => document.removeEventListener("keydown", toets, true);
  }, [onSluit]);

  return createPortal(
    <div className="inul-hulp-achter" onMouseDown={(e) => e.target === e.currentTarget && onSluit()}>
      <div className="inul-hulp" role="dialog" aria-label={t("inboxNul.hulp.titel")}>
        <header>
          <h2>{t("inboxNul.hulp.titel")}</h2>
          <button ref={sluit} type="button" className="icon-btn" aria-label={t("inboxNul.sluiten")} title={t("inboxNul.sluiten")} onClick={onSluit}>
            <X aria-hidden />
          </button>
        </header>
        <dl>
          {INBOX_TOETSEN.map((d) => (
            <div key={d.actie}>
              <dt>
                {toonActie(d, mac).map((k, i) => (
                  <kbd key={i}>{k}</kbd>
                ))}
              </dt>
              <dd>{t(d.label)}</dd>
            </div>
          ))}
          <div>
            <dt><kbd>{mac ? "⌘" : "Ctrl"}</kbd><kbd>Enter</kbd></dt>
            <dd>{t("inboxNul.toets.versturen")}</dd>
          </div>
        </dl>
        <p className="muted">{t("inboxNul.hulp.muis")}</p>
      </div>
    </div>,
    document.body,
  );
}
