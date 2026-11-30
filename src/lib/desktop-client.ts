"use client";

/** De brug die de desktop-app geeft (desktop/src/preload.ts). Afwezig in de browser. */
export type UpdateState = { status: "idle" | "checking" | "available" | "downloading" | "ready" | "none" | "error"; version?: string; percent?: number; message?: string };
export interface HomebaseDesktop {
  version: string;
  platform: string;
  getUpdateState(): Promise<UpdateState>;
  checkForUpdates(): Promise<UpdateState>;
  installUpdate(): Promise<UpdateState>;
  onUpdate(cb: (s: UpdateState) => void): () => void;
  /** Vanaf 1.1.0: de app meteen de meldingen laten ophalen (na gelezen markeren). Ontbreekt in oudere apps. */
  refreshNotifications?(): void;
  /** Vanaf 1.1.0: de app meldt een nieuw aantal ongelezen meldingen. Ontbreekt in oudere apps. */
  onNotifications?(cb: (n: { unread: number }) => void): () => void;
  /** Vanaf 1.4.0: een pad (bijvoorbeeld /p/<id>) in een eigen venster openen. Ontbreekt in oudere apps. */
  openWindow?(path: string): void;
}

export function desktop(): HomebaseDesktop | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { homebaseDesktop?: HomebaseDesktop }).homebaseDesktop ?? null;
}

/** Versie van de app uit de user-agent, ook voor oude versies zonder brug. */
export function desktopVersionFromUA(): string | null {
  if (typeof navigator === "undefined") return null;
  return navigator.userAgent.match(/HomebaseDesktop\/([\d.]+)/)?.[1] ?? null;
}
