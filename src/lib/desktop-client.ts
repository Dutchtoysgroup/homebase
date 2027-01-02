"use client";

/** De brug die de desktop-app geeft (desktop/src/preload.ts, desktop-blood/bridge.ts). Afwezig in de browser. */
export type UpdateState = { status: "idle" | "checking" | "available" | "downloading" | "ready" | "none" | "error"; version?: string; percent?: number; message?: string };
export interface HomebaseDesktop {
  version: string;
  platform: string;
  /** Homebase Blood, de opvolger van de Electron-app. */
  blood?: boolean;
  captureKey?(key?: string): Promise<{ ok: boolean; current: string; options: string[] } | null>;
  /** Zoom in procenten. De app onthoudt hem niet na herstarten: dat doet src/lib/desktop-zoom.ts. */
  getZoom?(): number;
  /** Vanaf 1.70.1 50–200%, oudere apps 70–200%. */
  setZoom?(percent: number): void;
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
  /**
   * Vanaf 1.5.0: inloggen via de gewone browser (src/lib/desktop-login.ts). Opent de browser en geeft meteen antwoord;
   * na het inloggen laadt de app zelf de werkplek. Ontbreekt in oudere apps: die loggen in het venster in.
   */
  loginInBrowser?(opts?: { via?: "microsoft" }): Promise<{ ok: boolean; message?: string }>;
  /** Vanaf 1.9.0: hoe vaak de app een systeemmelding geeft over een update (instelling). Ontbreekt in oudere apps. */
  setUpdateReminder?(reminder: "elke" | "tien" | "dagelijks"): void;
  /** Vanaf 1.63.0: licht, donker of zoals het systeem, voor het venster en de menu's van de app. Ontbreekt in oudere apps. */
  setTheme?(theme: "systeem" | "licht" | "donker"): void;
  /**
   * Vanaf 1.33.0: de focus-timer in de menubalk (macOS) of de taakbalk (Windows) tonen, of weghalen met null.
   * Ontbreekt in oudere apps: daar staat de tijd alleen in de titel van het venster.
   */
  setFocus?(focus: import("./focus-model").DesktopFocus | null): void;
  /** Vanaf 1.33.0: een knop in het menu van het menubalk-icoon (pauzeren, doorgaan, stoppen, pauze overslaan). */
  onFocusCommand?(cb: (command: "pause" | "resume" | "stop" | "skip") => void): () => void;
  /**
   * Vanaf de versie na 1.69.0 (batch 3, besluit 48): Bewerk › Herstel en Opnieuw in het menu van de app vragen eerst
   * de web-app. De functie geeft true als de web-app het afhandelde (buiten een tekstveld: je laatste stap terug, zie
   * src/components/UndoLayer.tsx); bij false doet de app het oude (tekst-undo van het venster). Eén functie tegelijk;
   * geeft de functie om hem weer af te melden. Ontbreekt in oudere apps: daar werkt Ctrl+Z via de toets in de pagina.
   */
  onEditCommand?(cb: (command: "undo" | "redo") => boolean): () => void;
  /**
   * Vanaf 1.71.0 (batch 4, besluit 48): de commando's voor het Ga-menu en "Sneltoetsen…" in Help, uit
   * het register (src/lib/desktop-menu.ts). De app bouwt er het menu mee; de vaste onderdelen (Nieuwe pagina, Terug,
   * Vooruit) blijven staan. Ontbreekt in oudere apps: die houden hun eigen Ga-menu.
   */
  setCommands?(list: import("./desktop-menu").DesktopMenuCommando[]): void;
  /**
   * Vanaf 1.71.0 (batch 4, besluit 48): een menu-item vraagt de web-app een commando-id uit te voeren.
   * De functie geeft true als dat lukte; bij false valt de app terug op de oude navigatie (het pad laden). Eén functie
   * tegelijk; geeft de functie om hem weer af te melden. Ontbreekt in oudere apps.
   */
  onCommand?(cb: (id: string) => boolean): () => void;
}

export function desktop(): HomebaseDesktop | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { homebaseDesktop?: HomebaseDesktop }).homebaseDesktop ?? null;
}

/** Ook Homebase Blood tot en met 0.2.1: die heeft een eigen venster, maar nog geen brug. */
export function inDesktopShell(): boolean {
  return !!desktop() || (typeof document !== "undefined" && document.documentElement.hasAttribute("data-desktop"));
}

/** Versie van de app uit de user-agent, ook voor oude versies zonder brug. */
export function desktopVersionFromUA(): string | null {
  if (typeof navigator === "undefined") return null;
  return navigator.userAgent.match(/Homebase(?:Desktop|Blood)\/([\d.]+)/)?.[1] ?? null;
}
