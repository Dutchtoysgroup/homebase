/**
 * Korte geluidjes als feedback, gemaakt met Web Audio (geen geluidsbestanden nodig, dus ook meteen in de desktop-app).
 * Alleen in de browser.
 * - "complete" (afvinken): uit te zetten per browser (localStorage), want niet iedereen wil geluid op kantoor;
 * - "focusEnd" en "breakEnd" (focus, zoals TickTick aan het einde van een focus en van een pauze) en het
 *   achtergrondgeluid volgen de focusinstellingen; wie ze aanroept, heeft dat al gecontroleerd.
 */

export type SoundName = "complete" | "focusEnd" | "breakEnd";
export type AmbientSound = "none" | "klok" | "regen" | "ruis";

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

/** Na een klik aanroepen: dan mag de browser later (aan het einde van een focus) zonder klik geluid maken. */
export function unlockAudio() {
  try {
    audio();
  } catch {
    /* geen geluid */
  }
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
  if (name === "complete" && !soundsEnabled()) return;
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
      case "focusEnd":
        // Focus klaar: drie tonen omhoog (C6, E6, G6), twee keer, zodat je het ook hoort als je even weg bent.
        for (const [i, f] of [1046.5, 1318.5, 1568, 1046.5, 1318.5, 1568].entries()) bell(ac, f, t + i * 0.16 + (i > 2 ? 0.35 : 0), 0.9, 0.16);
        break;
      case "breakEnd":
        // Pauze voorbij: twee tonen omlaag, rustiger.
        bell(ac, 1568, t, 0.8, 0.15);
        bell(ac, 1174.7, t + 0.22, 1.1, 0.15);
        break;
    }
  } catch {
    /* geen geluid, geen probleem */
  }
}

// ---------------------------------------------------------------------------------------------
// Achtergrondgeluid tijdens het focussen (zoals de witte ruis in TickTick)
// ---------------------------------------------------------------------------------------------

let ambient: { kind: AmbientSound; stop: () => void } | null = null;

/** Een buffer die naadloos herhaalt, zodat het geluid ook in een tabblad op de achtergrond gewoon doorloopt. */
function loopBuffer(ac: AudioContext, kind: Exclude<AmbientSound, "none">): AudioBuffer {
  const seconds = kind === "klok" ? 2 : 4;
  const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * seconds), ac.sampleRate);
  const data = buf.getChannelData(0);
  if (kind === "klok") {
    // Tik (hoog) en tak (iets lager), elk een korte, snel uitstervende klik.
    for (const [at, freq] of [
      [0, 2400],
      [1, 1900],
    ] as const) {
      const start = Math.floor(at * ac.sampleRate);
      const len = Math.floor(0.03 * ac.sampleRate);
      for (let i = 0; i < len; i++) data[start + i] = Math.sin((2 * Math.PI * freq * i) / ac.sampleRate) * Math.exp(-i / (0.004 * ac.sampleRate)) * 0.6;
    }
    return buf;
  }
  let last = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    // Bruine ruis: opgetelde witte ruis (diep en zacht); regen: witte ruis die straks gefilterd wordt.
    data[i] = kind === "ruis" ? (last = (last + 0.02 * white) / 1.02) * 3.5 : white;
  }
  // Begin en einde laten aansluiten, zodat er geen tik in de herhaling zit.
  const fade = Math.floor(0.05 * ac.sampleRate);
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    data[i] *= k;
    data[data.length - 1 - i] *= k;
  }
  return buf;
}

/** Achtergrondgeluid aan (of wisselen), of uit met "none". Zacht in- en uitfaden. */
export function setAmbient(kind: AmbientSound) {
  if ((ambient?.kind ?? "none") === kind) return;
  ambient?.stop();
  ambient = null;
  if (kind === "none") return;
  try {
    const ac = audio();
    if (!ac) return;
    const src = ac.createBufferSource();
    src.buffer = loopBuffer(ac, kind);
    src.loop = true;
    const gain = ac.createGain();
    const level = kind === "klok" ? 0.35 : kind === "regen" ? 0.06 : 0.1;
    gain.gain.setValueAtTime(0.0001, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(level, ac.currentTime + 1.2);
    let node: AudioNode = src;
    if (kind === "regen") {
      const band = ac.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = 1400;
      band.Q.value = 0.5;
      const low = ac.createBiquadFilter();
      low.type = "lowpass";
      low.frequency.value = 5000;
      node.connect(band).connect(low);
      node = low;
    }
    node.connect(gain).connect(ac.destination);
    src.start();
    ambient = {
      kind,
      stop: () => {
        const now = ac.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
        src.stop(now + 0.7);
      },
    };
  } catch {
    /* geen geluid, geen probleem */
  }
}
