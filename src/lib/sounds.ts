/**
 * Korte geluidjes als feedback, gemaakt met Web Audio (geen geluidsbestanden nodig, dus ook meteen in de desktop-app).
 * Alleen in de browser. Uit te zetten per browser (localStorage), want niet iedereen wil geluid op kantoor.
 */

export type SoundName = "complete";

const KEY = "homebase:geluid";

/** Staat geluid aan? Standaard ja. */
export function soundsEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== "uit";
  } catch {
    return true;
  }
}

export function setSoundsEnabled(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "uit");
  } catch {
    /* geen opslag beschikbaar */
  }
}

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  // Na een klik mag de browser weer geluid maken; een context die "suspended" is, wekken we op.
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** Eén zachte, heldere toon die snel uitsterft (zoals een glaasje). */
function bell(ac: AudioContext, freq: number, at: number, length: number, volume: number) {
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  gain.connect(ac.destination);
  // Grondtoon plus een zachte boventoon geeft het "pling"-karakter.
  for (const [mult, level] of [
    [1, 1],
    [2.76, 0.18],
  ] as const) {
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq * mult, at);
    g.gain.value = level;
    osc.connect(g).connect(gain);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }
}

/** Speel een geluidje af (doet niets als geluid uit staat of de browser het niet kan). */
export function playSound(name: SoundName) {
  if (!soundsEnabled()) return;
  try {
    const ac = audio();
    if (!ac) return;
    const t = ac.currentTime + 0.01;
    switch (name) {
      case "complete":
        // Twee tonen omhoog (E6, B6): kort en vrolijk.
        bell(ac, 1318.5, t, 0.35, 0.16);
        bell(ac, 1975.5, t + 0.085, 0.5, 0.13);
        break;
    }
  } catch {
    /* geen geluid, geen probleem */
  }
}
