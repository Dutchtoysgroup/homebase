/** Alleen voor de vormgeving. Dit geeft geen rechten en start geen Electron-functies. */
export function isBloodMac(userAgent: string | null): boolean {
  return /(?:^|\s)HomebaseBlood\/\d+\.\d+\.\d+ \(darwin\)(?:\s|$)/.test(userAgent ?? "");
}
