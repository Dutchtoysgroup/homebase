"use client";

import { desktop } from "@/lib/desktop-client";
import { useEffect, useRef, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { saveAppearanceAction } from "@/app/actions";
import { COLOR_SCHEMES, THEMES, type Appearance } from "@/lib/theme";
import { t } from "@/lib/teksten";
import { applyAppearance } from "./ThemeSync";
import { showToast } from "./Toast";

const ICONS = { systeem: Monitor, licht: Sun, donker: Moon };

/** Instellingen: licht of donker en je kleurschema (#49). Meteen zichtbaar en meteen opgeslagen. */
export function ThemeSettings({ initial }: { initial: Appearance }) {
  const [value, setValue] = useState(initial);
  const saved = useRef(initial);
  const last = useRef(0);

  const choose = async (patch: Partial<Appearance>) => {
    const next = { ...value, ...patch };
    const no = ++last.current;
    setValue(next);
    applyAppearance(next);
    try {
      await saveAppearanceAction(patch);
      saved.current = { ...saved.current, ...patch };
    } catch {
      // Alleen terugzetten als er daarna niets anders is gekozen.
      if (no !== last.current) return;
      setValue(saved.current);
      applyAppearance(saved.current);
      showToast(t("uiterlijk.mislukt"), { error: true });
    }
  };

  return (
    <div className="theme-settings">
      <DesktopZoom />
      <CaptureKey />
      <fieldset>
        <legend>{t("uiterlijk.thema")}</legend>
        <div className="theme-options">
          {THEMES.map((x) => {
            const Icon = ICONS[x];
            return (
              <label key={x} className="theme-option">
                <input type="radio" name="theme" value={x} checked={value.theme === x} onChange={() => void choose({ theme: x })} />
                <Icon aria-hidden />
                <span>{t(`uiterlijk.thema.${x}`)}</span>
              </label>
            );
          })}
        </div>
        <p className="muted settings-note">{t("uiterlijk.themaUitleg")}</p>
      </fieldset>
      <fieldset>
        <legend>{t("uiterlijk.kleur")}</legend>
        <div className="theme-options">
          {COLOR_SCHEMES.map((x) => (
            <label key={x} className="theme-option">
              <input type="radio" name="colorScheme" value={x} checked={value.colorScheme === x} onChange={() => void choose({ colorScheme: x })} />
              <span className="theme-swatch" data-staal={x} aria-hidden />
              <span>{t(`uiterlijk.kleur.${x}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

/** De menuknoppen en sneltoetsen kunnen de zoom ook wijzigen. */
function DesktopZoom() {
  const [percent, setPercent] = useState<number | null>(null);
  useEffect(() => {
    const app = desktop();
    if (!app?.getZoom || !app.setZoom) return;
    const sync = () => setPercent(app.getZoom!());
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);
  if (percent === null) return null;
  const set = (next: number) => {
    desktop()?.setZoom?.(next);
    setPercent(next);
  };
  return (
    <fieldset>
      <legend>{t("uiterlijk.zoom")}</legend>
      <div className="theme-options">
        <input type="range" min={70} max={200} step={5} value={percent}
          aria-label={t("uiterlijk.zoom")} aria-valuetext={percent + "%"}
          onChange={e => set(Number(e.currentTarget.value))} />
        <output style={{ alignSelf: "center", minWidth: "5ch" }}>{percent}%</output>
        <button type="button" className="btn small" disabled={percent === 100} onClick={() => set(100)}>
          {t("uiterlijk.zoomHerstel")}
        </button>
      </div>
    </fieldset>
  );
}

function CaptureKey() {
  const [settings, setSettings] = useState<{ ok: boolean; current: string; options: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { desktop()?.captureKey?.().then(setSettings).catch(() => {}); }, []);
  if (!settings) return null;
  return <fieldset>
    <legend>{t("snel.sneltoets")}</legend>
    <select aria-label={t("snel.sneltoets")} className="pop-input" disabled={busy} value={settings.current}
      onChange={async e => {
        setBusy(true);
        try { setSettings(await desktop()?.captureKey?.(e.target.value) ?? null); }
        catch { showToast(t("snel.bezet"), { error: true }); }
        finally { setBusy(false); }
      }}>
      <option value="">{t("snel.uit")}</option>
      {settings.options.map(k => <option key={k} value={k}>{k.replace("CommandOrControl", desktop()?.platform === "darwin" ? "⌘" : "Ctrl").replace("Space", t("snel.spatie"))}</option>)}
    </select>
    <p className="muted">{t("snel.uitleg")}</p>
    {!settings.ok && <p role="alert">{t("snel.bezet")}</p>}
  </fieldset>;
}
