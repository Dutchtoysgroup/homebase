"use client";

import { desktop } from "./desktop-client";

/**
 * Gelezen volgt wat je doet (besluit 1): zet de server meldingen op gelezen omdat je een item opende of de updates
 * zag, dan laten we de bel, de inbox en het icoon van de desktop-app meteen bijwerken in plaats van bij de volgende
 * ronde.
 */
const EVENT = "homebase:notifications-read";

export function announceNotificationsRead(count: number | undefined) {
  if (!count) return;
  window.dispatchEvent(new Event(EVENT));
  desktop()?.refreshNotifications?.();
}

export function onNotificationsRead(listener: () => void) {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
