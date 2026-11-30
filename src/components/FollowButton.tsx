"use client";

import { useState, useTransition } from "react";
import { Bell, BellOff } from "lucide-react";
import { setFollowAction } from "@/app/actions";
import { showToast } from "./Toast";

/** Volgen: meldingen bij reacties en wijzigingen op deze pagina of dit item. */
export function FollowButton({ pageId, initial }: { pageId: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [, start] = useTransition();
  return (
    <button
      type="button"
      className={"btn ghost" + (on ? " active" : "")}
      aria-pressed={on}
      aria-label="Volgen"
      title={on ? "Je krijgt meldingen bij reacties en wijzigingen. Klik om te stoppen." : "Meldingen krijgen bij reacties en wijzigingen"}
      onClick={() =>
        start(async () => {
          setOn(!on);
          const r = await setFollowAction(pageId, !on);
          if (!r.ok) {
            setOn(on);
            return showToast(r.error, { error: true });
          }
          else showToast(on ? "Je volgt dit niet meer." : "Je volgt dit nu.");
        })
      }
    >
      {on ? <BellOff aria-hidden /> : <Bell aria-hidden />} <span className="btn-label">{on ? "Volgend" : "Volgen"}</span>
    </button>
  );
}
