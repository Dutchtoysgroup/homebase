"use client";

import { useState, useTransition } from "react";
import { SmilePlus } from "lucide-react";
import { saveSharedSpaceIcon } from "@/app/actions";
import { Popover } from "./database/Popover";
import { EMOJI } from "./IconPicker";

/** Emoji-icoon van een teamruimte, in de zijbalk en op het overzicht. */
export function SpaceIconPicker({ spaceId, initial, name }: { spaceId: string; initial: string | null; name: string }) {
  const [icon, setIcon] = useState(initial);
  const [, startTransition] = useTransition();
  const [error, setError] = useState(false);

  function pick(next: string | null) {
    const before = icon;
    setIcon(next);
    setError(false);
    startTransition(async () => {
      try {
        await saveSharedSpaceIcon(spaceId, next);
      } catch {
        setIcon(before);
        setError(true);
      }
    });
  }

  return (
    <span className="space-icon-picker">
      <Popover
        label={`Icoon van ${name} kiezen`}
        trigger={icon ? <span className="space-icon" aria-label={`Icoon ${icon}, wijzigen`}>{icon}</span> : <span className="btn small"><SmilePlus aria-hidden /> Icoon</span>}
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
      {error && <span className="title-status" role="alert">Het icoon is niet opgeslagen.</span>}
    </span>
  );
}
