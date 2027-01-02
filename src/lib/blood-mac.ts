/** Alleen voor de vormgeving. Dit geeft geen rechten. */
export function isBloodMac(userAgent: string | null): boolean {
  return /(?:^|\s)HomebaseBlood\/\d+\.\d+\.\d+ \(darwin\)(?:\s|$)/.test(userAgent ?? "");
}
