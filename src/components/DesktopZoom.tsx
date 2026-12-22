"use client";

import { useEffect, useState } from "react";
import { desktop } from "@/lib/desktop-client";
import { parseZoom, rememberZoom, setDesktopZoom, storedZoom, ZOOM_MAX, ZOOM_MIN, ZOOM_PRESETS } from "@/lib/desktop-zoom";
import { t } from "@/lib/teksten";

/**
 * Zet bij het openen van Homebase in de desktop-app de bewaarde zoom terug (#63), en onthoudt een nieuwe zoom, ook als
 * die via het menu Weergave of een sneltoets komt (dan verandert de breedte van het venster in CSS-pixels).
 */
export function KeepDesktopZoom() {
  useEffect(() => {
    const app = desktop();
    if (!app?.getZoom || !app.setZoom) return;
    const want = storedZoom();
    if (want === null) rememberZoom(app.getZoom());
    else if (app.getZoom() !== want) app.setZoom(want);
    const sync = () => rememberZoom(app.getZoom!());
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);
  return null;
}

/** Instelling op /instellingen: vaste standen en een exact percentage (in plaats van een schuifje). */
export function DesktopZoomSetting() {
  const [percent, setPercent] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  useEffect(() => {
    const app = desktop();
    if (!app?.getZoom || !app.setZoom) return;
    const sync = () => {
      const p = app.getZoom!();
      setPercent(p);
      setDraft(String(p));
    };
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);
  if (percent === null) return null;

  const set = (next: number) => {
    const actual = setDesktopZoom(next);
    if (actual === null) return;
    setPercent(actual);
    setDraft(String(actual));
  };
  const commit = () => {
    const p = parseZoom(draft);
    if (p === null) setDraft(String(percent));
    else if (p !== percent) set(p);
    else setDraft(String(p));
  };

  return (
    <fieldset>
      <legend>{t("uiterlijk.zoom")}</legend>
      <div className="theme-options zoom-options">
        {ZOOM_PRESETS.map((p) => (
          <button key={p} type="button" className={"btn small" + (percent === p ? " primary" : "")} aria-pressed={percent === p} onClick={() => set(p)}>
            {p}%
          </button>
        ))}
        <form
          className="zoom-exact"
          onSubmit={(e) => {
            e.preventDefault();
            commit();
          }}
        >
          <input
            type="number"
            inputMode="numeric"
            className="pop-input"
            min={ZOOM_MIN}
            max={ZOOM_MAX}
            step={1}
            value={draft}
            aria-label={t("uiterlijk.zoomPercentage")}
            onChange={(e) => setDraft(e.currentTarget.value)}
            onBlur={commit}
          />
          <span aria-hidden>%</span>
        </form>
      </div>
      <p className="muted settings-note">{t("uiterlijk.zoomUitleg", { min: ZOOM_MIN, max: ZOOM_MAX })}</p>
    </fieldset>
  );
}
