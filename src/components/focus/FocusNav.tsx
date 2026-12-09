"use client";

import { Hourglass } from "lucide-react";
import { NavLink } from "@/components/NavLink";
import { elapsedMs, formatClock, isRunning, remainingMs } from "@/lib/focus-model";
import { useFocusState, useTick } from "./focus-store";

/** "Focus" in de zijbalk, boven Uren. Loopt er iets, dan staat de resterende tijd erachter (groen in de pauze). */
export function FocusNav() {
  const { focus } = useFocusState();
  const t = focus?.timer ?? null;
  const live = Boolean(t && isRunning(t));
  const now = useTick(live && !t?.pausedAt);
  const ms = t && live ? (t.minutes === null ? elapsedMs(t, now) : (remainingMs(t, now) ?? 0)) : null;
  return (
    <NavLink href="/focus">
      <Hourglass className="icon" aria-hidden /> Focus
      {ms !== null && t && (
        <span className={"focus-nav-time" + (t.phase !== "focus" ? " break" : "") + (t.pausedAt ? " paused" : "")} aria-label={t.pausedAt ? "Focus staat op pauze" : "Focus loopt"}>
          {formatClock(ms)}
        </span>
      )}
    </NavLink>
  );
}
