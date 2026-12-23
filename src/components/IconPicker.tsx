"use client";

import { useEffect, useState, useTransition } from "react";
import { SmilePlus } from "lucide-react";
import { savePageIcon } from "@/app/actions";
import { onKop } from "@/lib/pagina-kop";
import { Popover } from "./database/Popover";

export const EMOJI = [
  "📄", "📝", "📌", "📎", "📚", "📖", "🗂️", "📁", "📊", "📈", "🗓️", "⏰",
  "✅", "☑️", "🎯", "🚀", "💡", "🧠", "🔥", "⭐", "❤️", "🎉", "🏆", "🎁",
  "🏠", "🏡", "🛝", "⚽", "🤸", "🌳", "☀️", "🌈", "🧸", "🪁", "🏕️", "🚲",
  "👋", "🤝", "👥", "💬", "📣", "📸", "🎬", "✏️", "🎨", "🛒", "📦", "🚚",
  "💼", "🧾", "💶", "🔧", "⚙️", "🔒", "🌍", "🇳🇱", "🧪", "📍", "🗺️", "🍕",
];

/** Emoji-icoon boven de paginatitel; verschijnt ook in de zijbalk en het overzicht. */
export function IconPicker({ pageId, initial, editable }: { pageId: string; initial: string | null; editable: boolean }) {
  const [icon, setIcon] = useState(initial);
  const [, startTransition] = useTransition();
  const [error, setError] = useState(false);
  useEffect(() => onKop(pageId, (kop) => void (kop.icoon !== undefined && setIcon(kop.icoon))), [pageId]);

  function pick(next: string | null) {
    const before = icon;
    setIcon(next);
    setError(false);
    startTransition(async () => {
      try {
        await savePageIcon(pageId, next);
      } catch {
        setIcon(before);
        setError(true);
      }
    });
  }

  if (!editable) return icon ? <div className="page-icon" aria-hidden>{icon}</div> : null;

  return (
    <div className={"page-icon-row" + (icon ? " has-icon" : "")}>
      <Popover
        label="Icoon kiezen"
        trigger={icon ? <span className="page-icon">{icon}</span> : <span className="add-icon"><SmilePlus aria-hidden /> Icoon toevoegen</span>}
        triggerClassName="icon-trigger"
        width={316}
      >
        {(close: () => void) => (
          <div className="emoji-panel">
            <div className="emoji-grid">
              {EMOJI.map((e) => (
                <button key={e} type="button" className="emoji" aria-label={`Icoon ${e}`} onClick={() => { pick(e); close(); }}>
                  {e}
                </button>
              ))}
            </div>
            {icon && (
              <button type="button" className="btn ghost small" onClick={() => { pick(null); close(); }}>
                Icoon weghalen
              </button>
            )}
          </div>
        )}
      </Popover>
      {error && <span className="title-status">Het icoon is niet opgeslagen.</span>}
    </div>
  );
}
