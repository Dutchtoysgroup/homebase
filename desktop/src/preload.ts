/**
 * Wat de web-app van de app mag weten en vragen, via window.homebaseDesktop. Niets anders: geen Node, geen bestanden.
 * De web-app gebruikt dit voor de versiemelding en de knop "Nu bijwerken" (src/components/DesktopUpdate.tsx).
 */
import { contextBridge, ipcRenderer } from "electron";

type UpdateState = { status: string; version?: string; percent?: number; message?: string };

const ua = navigator.userAgent.match(/HomebaseDesktop\/([\d.]+)/);

contextBridge.exposeInMainWorld("homebaseDesktop", {
  version: ua?.[1] ?? "",
  platform: process.platform,
  getUpdateState: (): Promise<UpdateState> => ipcRenderer.invoke("homebase:update-state"),
  checkForUpdates: (): Promise<UpdateState> => ipcRenderer.invoke("homebase:check-updates"),
  installUpdate: (): Promise<UpdateState> => ipcRenderer.invoke("homebase:install-update"),
  onUpdate: (cb: (s: UpdateState) => void) => {
    const handler = (_e: unknown, s: UpdateState) => cb(s);
    ipcRenderer.on("homebase:update", handler);
    return () => ipcRenderer.removeListener("homebase:update", handler);
  },
});
