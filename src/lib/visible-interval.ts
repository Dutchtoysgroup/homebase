/**
 * Ververs alleen een zichtbaar scherm. Een kort uitstapje verschuift de
 * volgende beurt niet. Komt iemand terug na een gemiste beurt, haal dan één
 * keer de laatste stand op. Bij een eigen focusactie hoort daar hooguit één
 * verversing bij, ook als zowel visibilitychange als focus binnenkomt.
 */
export function visibleInterval(ms: number, tick: () => void, onFocus?: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let due = Date.now() + ms;
  let last = -Infinity;
  let active = true;

  function schedule() {
    clearTimeout(timer);
    if (!active || document.visibilityState === "hidden") return;
    timer = setTimeout(() => {
      if (!active || document.visibilityState === "hidden") return;
      last = Date.now();
      due = last + ms;
      schedule();
      tick();
    }, Math.max(0, due - Date.now()));
  }

  function resume() {
    const now = Date.now();
    if (onFocus && now - last >= Math.min(ms, 1000) && document.visibilityState !== "hidden") {
      last = now;
      due = now + ms;
      schedule();
      onFocus();
    } else schedule();
  }

  schedule();
  document.addEventListener("visibilitychange", resume);
  if (onFocus) window.addEventListener("focus", resume);
  return () => {
    active = false;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", resume);
    if (onFocus) window.removeEventListener("focus", resume);
  };
}

// Voor de zichtbare looptijden van alle cellen en focusknoppen samen.
// De echte starttijd, de titel van het tabblad en alarmen lopen onafhankelijk door.
const clocks = new Set<() => void>();
let stopClock: (() => void) | undefined;
export function watchClock(tick: () => void) {
  clocks.add(tick);
  stopClock ??= visibleInterval(1000, () => { for (const refresh of clocks) refresh(); });
  return () => {
    clocks.delete(tick);
    if (clocks.size === 0) {
      stopClock?.();
      stopClock = undefined;
    }
  };
}
