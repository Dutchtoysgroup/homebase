"use client";

import { useEffect, useSyncExternalStore } from "react";
import { getUnreadNotificationCount } from "@/app/actions";
import { desktop } from "./desktop-client";
import { onNotificationsRead } from "./notification-events";

/**
 * Eén ongelezen-teller (F7; IB-8, besluit 35). De bel, Inbox in de zijbalk, "ongelezen meldingen" op Mijn werk en het
 * icoon van de desktop-app tonen hetzelfde getal. De server telt (`unreadCount` in src/lib/notifications.ts, met Inbox
 * naar nul per item); hier staat het laatst bekende getal, voor alle plekken tegelijk.
 *
 * Bijgewerkt: elke 45 seconden en bij terugkomen in het venster, meteen als de app meldingen op gelezen zet (een item
 * openen, updates zien: `announceNotificationsRead`), als je in de bel of de Inbox iets leest of ongelezen maakt
 * (`unreadChanged`), en als de desktop-app een nieuw getal doorgeeft.
 */

const POLL_MS = 45_000;

let value: number | null = null;
const listeners = new Set<() => void>();
let inflight: Promise<number> | null = null;
let stop: (() => void) | null = null;

function emit() {
  for (const l of listeners) l();
}

/** Een getal dat we zeker weten (zelf alles gelezen, of van de desktop-app). */
export function setUnread(n: number) {
  if (n === value) return;
  value = n;
  emit();
}

/** Opnieuw tellen op de server. Lopende verzoeken worden gedeeld. */
export function refreshUnread(): Promise<number | null> {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return Promise.resolve(value);
  inflight ??= getUnreadNotificationCount().finally(() => {
    inflight = null;
  });
  return inflight.then(
    (n) => {
      setUnread(n);
      return n;
    },
    () => value,
  );
}

/** Na lezen of ongelezen maken in deze app: de tellers hier en op het icoon van de desktop-app meteen bijwerken. */
export function unreadChanged() {
  void refreshUnread();
  desktop()?.refreshNotifications?.();
}

function watch() {
  const again = () => void refreshUnread();
  const timer = setInterval(again, POLL_MS);
  window.addEventListener("focus", again);
  // De desktop-app ziet nieuwe meldingen soms eerder (of heeft er een gelezen gemarkeerd).
  const offDesktop = desktop()?.onNotifications?.((n) => setUnread(n.unread));
  // De server zette meldingen op gelezen omdat je een item opende of de updates zag (besluit 1).
  const offRead = onNotificationsRead(again);
  return () => {
    clearInterval(timer);
    window.removeEventListener("focus", again);
    offDesktop?.();
    offRead();
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) stop = watch();
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      stop?.();
      stop = null;
    }
  };
}

/**
 * Het aantal ongelezen meldingen (met Inbox naar nul: items). `initial` komt van de server bij het eerste tekenen; een
 * later scherm met een ouder getal (uit de cache van de router) overschrijft het bekende getal niet.
 */
export function useUnreadCount(initial: number): number {
  useEffect(() => {
    if (value === null) setUnread(initial);
  }, [initial]);
  return useSyncExternalStore(subscribe, () => value ?? initial, () => initial);
}
