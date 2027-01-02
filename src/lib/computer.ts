"use client";

import { useEffect, useState } from "react";

export type Os = "mac" | "windows" | "other";
/** `fits`: kan Homebase Blood hier draaien? null als de browser dat niet vertelt (Safari en Firefox). */
export interface Computer { os: Os; fits: boolean | null }

interface UaData { getHighEntropyValues?(hints: string[]): Promise<{ architecture?: string; platformVersion?: string }> }

export function osOf(platform: string, userAgent: string, touchPoints = 0): Os {
  const p = `${platform} ${userAgent}`.toLowerCase();
  if (/iphone|ipad|android/.test(p) || (p.includes("mac") && touchPoints > 1)) return "other"; // een iPad noemt zich Mac
  return p.includes("mac") ? "mac" : p.includes("win") ? "windows" : "other";
}

/** Blood op de Mac: een Apple-chip en macOS 15 of nieuwer. */
export function bloodFits(os: Os, info: { architecture?: string; platformVersion?: string }, gpu = ""): boolean | null {
  if (os !== "mac") return os === "windows" ? true : null;
  const major = Number(info.platformVersion?.split(".")[0]);
  // 10 is de vaste waarde waarmee browsers de echte versie verbergen.
  if (info.architecture === "x86" || (major > 10 && major < 15)) return false;
  if (info.architecture === "arm") return true;
  // Safari en de Electron-app noemen de processor niet; een videokaart van een ander merk zit alleen in een Intel-Mac.
  return /intel|amd|radeon|nvidia/i.test(gpu) ? false : null;
}

function gpuName(): string {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  } catch {
    return "";
  }
}

/** Het besturingssysteem van deze computer; null tot dat bekend is (na het laden). */
export function useComputer(): Computer | null {
  const [computer, setComputer] = useState<Computer | null>(null);
  useEffect(() => {
    let on = true;
    const os = osOf(navigator.platform, navigator.userAgent, navigator.maxTouchPoints);
    const data = (navigator as Navigator & { userAgentData?: UaData }).userAgentData;
    void Promise.resolve(data?.getHighEntropyValues?.(["architecture", "platformVersion"]))
      .catch(() => undefined)
      .then((info) => on && setComputer({ os, fits: bloodFits(os, info ?? {}, os === "mac" && !info?.architecture ? gpuName() : "") }));
    return () => { on = false; };
  }, []);
  return computer;
}
