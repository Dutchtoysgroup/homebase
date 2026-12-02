/**
 * Het rekenwerk achter de focus-timer in de menubalk (src/focus.ts), zonder Electron, zodat het te testen is
 * (tests/focus.test.ts). Hetzelfde formaat als DesktopFocus in src/lib/focus-model.ts van de web-app.
 */

export interface DesktopFocus {
  phase: "focus" | "short" | "long";
  mode: "pomo" | "stopwatch";
  endsAt: number | null;
  startedAt: number | null;
  pausedMs: number | null;
  totalMs: number | null;
  task: string | null;
  /** Systeemmelding als het afloopt (instelling notify; ontbreekt hij, dan aan). */
  notify: boolean;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Wat de web-app stuurt, gecontroleerd (alleen getallen en korte tekst), of null. */
export function parseFocus(raw: unknown): DesktopFocus | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const phase = r.phase === "focus" || r.phase === "short" || r.phase === "long" ? r.phase : null;
  const mode = r.mode === "pomo" || r.mode === "stopwatch" ? r.mode : null;
  if (!phase || !mode) return null;
  const f: DesktopFocus = {
    phase,
    mode,
    endsAt: num(r.endsAt),
    startedAt: num(r.startedAt),
    pausedMs: num(r.pausedMs),
    totalMs: num(r.totalMs),
    task: typeof r.task === "string" ? r.task.slice(0, 200) : null,
    notify: r.notify !== false,
  };
  return f.endsAt !== null || f.startedAt !== null || f.pausedMs !== null ? f : null;
}

/** "24:38", of "1:04:59" boven het uur. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${String(m).padStart(2, "0")}:${s}`;
}

export const LABELS = { focus: "Focus", short: "Korte pauze", long: "Lange pauze" } as const;

/** Wat er te zien is op een moment: de klok, de naam van de fase, of hij stilstaat of al voorbij is, en de voortgang. */
export function focusView(f: DesktopFocus, now: number) {
  const paused = f.pausedMs !== null;
  const ms = paused ? f.pausedMs! : f.endsAt !== null ? Math.max(0, f.endsAt - now) : now - (f.startedAt ?? now);
  const label = f.mode === "stopwatch" ? "Stopwatch" : LABELS[f.phase];
  const done = !paused && f.endsAt !== null && f.endsAt <= now;
  const progress = f.totalMs && f.mode !== "stopwatch" ? Math.min(1, Math.max(0, 1 - ms / f.totalMs)) : null;
  return { clock: formatClock(ms), label, paused, done, progress };
}


/**
 * De melding als een focus of pauze afloopt terwijl er geen venster open is (macOS: venster dicht, Homebase in de
 * menubalk). Met een venster doet de web-app het (geluid, melding, afronden). Null: geen melding.
 */
export function endNotice(f: DesktopFocus, now: number, hasWindow: boolean): { title: string; body: string } | null {
  if (hasWindow || !f.notify || f.pausedMs !== null || f.endsAt === null || f.endsAt > now) return null;
  if (f.phase === "focus")
    return { title: "Focus klaar", body: `${f.task ? `${f.task.slice(0, 60)}: ` : ""}tijd voor een pauze. Open Homebase om verder te gaan.` };
  return { title: "Pauze voorbij", body: "Klaar voor de volgende focus? Open Homebase om te starten." };
}
