"use client";

import { useRef, useState } from "react";
import { SIDEBAR_COOKIE, SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN, clampSidebarWidth } from "@/lib/sidebar-width";

/** Sleepgreep op de rand van de zijbalk. De breedte blijft bewaard in een cookie, zodat de server hem meteen goed tekent. */
export function SidebarResizer({ initial }: { initial: number }) {
  const [width, setWidth] = useState(initial);
  const [dragging, setDragging] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  function apply(w: number, save: boolean) {
    const next = clampSidebarWidth(w);
    setWidth(next);
    ref.current?.parentElement?.style.setProperty("--sidebar-w", `${next}px`);
    if (save) document.cookie = `${SIDEBAR_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <div
      ref={ref}
      className="sidebar-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Breedte van de zijbalk"
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      aria-valuenow={width}
      tabIndex={0}
      title="Sleep om de zijbalk breder of smaller te maken. Dubbelklik om terug te zetten."
      data-dragging={dragging ? "" : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        document.documentElement.dataset.resizing = "";
      }}
      onPointerMove={(e) => {
        if (dragging) apply(e.clientX, false);
      }}
      onPointerUp={(e) => {
        if (!dragging) return;
        setDragging(false);
        delete document.documentElement.dataset.resizing;
        apply(e.clientX, true);
      }}
      onPointerCancel={() => {
        setDragging(false);
        delete document.documentElement.dataset.resizing;
        apply(width, true);
      }}
      onDoubleClick={() => apply(SIDEBAR_DEFAULT, true)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 48 : 16;
        if (e.key === "ArrowLeft") apply(width - step, true);
        else if (e.key === "ArrowRight") apply(width + step, true);
        else if (e.key === "Home") apply(SIDEBAR_MIN, true);
        else if (e.key === "End") apply(SIDEBAR_MAX, true);
        else return;
        e.preventDefault();
      }}
    />
  );
}
