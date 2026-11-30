/** Breedte van de zijbalk, in pixels. */
export const SIDEBAR_COOKIE = "hb-sidebar-w";
export const SIDEBAR_DEFAULT = 264;
export const SIDEBAR_MIN = 190;
export const SIDEBAR_MAX = 440;

export function clampSidebarWidth(value: unknown): number {
  const n = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(n)) return SIDEBAR_DEFAULT;
  return Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, n)));
}
