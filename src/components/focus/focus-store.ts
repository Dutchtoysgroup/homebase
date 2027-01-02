"use client";

import { watchClock } from "@/lib/visible-interval";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { FocusResult } from "@/app/focus-actions";
import type { FocusSnapshot } from "@/lib/focus";
import { showToast } from "@/components/Toast";

/**
 * De focus in de browser: één stand voor de hele app (zijbalk, de pagina Focus en het menu in Notities & taken), zodat
 * alles meteen meeloopt. De server is de baas; elke actie geeft de nieuwe stand terug.
 */

interface State {
  focus: FocusSnapshot | null;
  /** Klokverschil: servertijd min browsertijd (ms). */
  offset: number;
}

let state: State = { focus: null, offset: 0 };
const listeners = new Set<() => void>();
const EMPTY: State = { focus: null, offset: 0 };

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/**
 * De andere tabbladen en vensters van Homebase in deze browser (of de desktop-app): een nieuwe stand gaat meteen naar
 * allemaal. Zonder dit tellen ze door, en spelen ze het eindgeluid, na stoppen of pauzeren in een ander tabblad.
 */
const CHANNEL = "homebase:focus";
let channel: BroadcastChannel | null | undefined;
function tabs(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  // Alleen in de browser (niet bij het renderen op de server).
  if (typeof document === "undefined" || typeof BroadcastChannel === "undefined") return (channel = null);
  try {
    channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (e: MessageEvent<FocusSnapshot>) => {
      if (e.data && typeof e.data === "object" && "serverNow" in e.data) setFocusSnapshot(e.data, false);
    };
  } catch {
    channel = null;
  }
  return channel;
}

/** Een nieuwe stand van de server bewaren (en, tenzij hij uit een ander tabblad komt, doorgeven aan de andere). */
export function setFocusSnapshot(focus: FocusSnapshot, share = true) {
  const ch = tabs();
  // Een oudere stand (van een trager antwoord) overschrijft geen nieuwere.
  if (state.focus && Date.parse(state.focus.serverNow) > Date.parse(focus.serverNow)) return;
  state = { focus, offset: Date.parse(focus.serverNow) - Date.now() };
  for (const l of listeners) l();
  if (share) ch?.postMessage(focus);
}

/** Luisteren naar de andere tabbladen, ook voordat dit tabblad zelf iets heeft opgehaald. */
export const listenToOtherTabs = () => void tabs();

export function useFocusState() {
  return useSyncExternalStore(subscribe, () => state, () => EMPTY);
}

/** Alleen voor tests: de stand zoals dit tabblad hem kent. */
export const snapshotForTest = () => state.focus;

/** Nu, op de klok van de server. */
export const serverNow = () => Date.now() + state.offset;

/** Een actie uitvoeren: bij succes de nieuwe stand bewaren, bij een fout de melding tonen. */
export async function runFocus<T extends object>(p: Promise<FocusResult<T>>): Promise<Extract<FocusResult<T>, { ok: true }> | null> {
  try {
    const r = await p;
    if (!r.ok) {
      showToast(r.error, { error: true });
      return null;
    }
    setFocusSnapshot(r.focus);
    return r as Extract<FocusResult<T>, { ok: true }>;
  } catch {
    showToast("Dat lukte niet. Controleer je verbinding en probeer het opnieuw.", { error: true });
    return null;
  }
}

/** Elke seconde opnieuw tekenen zolang `active` (voor de klok). */
export function useTick(active: boolean) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    return watchClock(() => setN((n) => n + 1));
  }, [active]);
  return serverNow();
}
