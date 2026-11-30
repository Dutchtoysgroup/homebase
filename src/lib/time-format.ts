/** "1u 25m", of met seconden als een timer loopt ("0:04:12"). */
export function formatDuration(seconds: number, live = false): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (live) return `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  if (h && m) return `${h}u ${m}m`;
  if (h) return `${h}u`;
  return `${m}m`;
}
