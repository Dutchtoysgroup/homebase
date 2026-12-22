/**
 * Zoom in de desktop-app (#63). De app zelf onthoudt de zoom alleen zolang hij draait (Chromium-zoom in het geheugen),
 * dus na herladen of herstarten stond hij weer op 100%. Daarom bewaart de web-app de gekozen zoom op deze computer
 * (localStorage) en zet hem bij elke start terug (src/components/DesktopZoom.tsx). Dat werkt ook in oudere apps, die
 * alleen getZoom/setZoom kennen.
 */
import { desktop } from "./desktop-client";

export const ZOOM_MIN = 50;
export const ZOOM_MAX = 200;
export const ZOOM_PRESETS = [50, 75, 100, 125, 150] as const;
const KEY = "homebase:zoom";

/** Een getal (of getypte tekst, ook met komma of %) als geldig zoompercentage, of null. */
export function parseZoom(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(String(value ?? "").replace("%", "").replace(",", ".").trim());
  if (!Number.isFinite(n) || n <= 0 || (typeof value === "string" && !value.trim())) return null;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(n)));
}

export function storedZoom(): number | null {
  try {
    return parseZoom(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function rememberZoom(percent: number) {
  const p = parseZoom(percent);
  if (p === null) return;
  try {
    localStorage.setItem(KEY, String(p));
  } catch {
    /* geen opslag: dan blijft de zoom alleen tot de volgende start */
  }
}

/** Zoom zetten en onthouden. Geeft wat de app echt doet (een oudere app gaat niet onder 70%), of null buiten de app. */
export function setDesktopZoom(percent: number): number | null {
  const app = desktop();
  const p = parseZoom(percent);
  if (!app?.getZoom || !app.setZoom || p === null) return null;
  app.setZoom(p);
  const actual = app.getZoom();
  rememberZoom(actual);
  return actual;
}
