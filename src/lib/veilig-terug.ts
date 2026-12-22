/**
 * De weg terug na Snel vastleggen (BO-10): `?terug=/p/…?item=…`. Puur, zodat het te testen is.
 *
 * Alleen een pad binnen Homebase. Browsers halen tabs en regeleindes uit een adres, dus "/\t/evil.com" wordt
 * "//evil.com": stuurtekens en backslashes weigeren we, en het pad lossen we op tegen een vaste basis en vergelijken
 * de origin. Een lijst (?terug=a&terug=b) of iets anders dan tekst geeft niets; dan gaat Annuleren naar Mijn werk.
 */
const BASIS = "https://homebase.invalid";

export function veiligTerug(terug: unknown): string | undefined {
  if (typeof terug !== "string" || !terug || terug.length > 2000) return undefined;
  // Stuurtekens (tab, regeleinde, NUL, DEL …) en backslashes: nooit in een pad dat we zelf maakten.
  if (/[\u0000-\u001f\u007f-\u009f\\]/.test(terug)) return undefined;
  if (!terug.startsWith("/") || terug.startsWith("//")) return undefined;
  let url: URL;
  try {
    url = new URL(terug, BASIS);
  } catch {
    return undefined;
  }
  if (url.origin !== BASIS) return undefined;
  // Niet terug naar het vastleggen zelf.
  if (url.pathname === "/vastleggen" || url.pathname.startsWith("/vastleggen/")) return undefined;
  // "/.//evil.com" en "/a/..//evil.com" worden bij het oplossen "//evil.com": het resultaat telt, niet de invoer.
  if (url.pathname.startsWith("//")) return undefined;
  return url.pathname + url.search + url.hash;
}

/** Eén waarde uit searchParams: bij een lijst (?item=a&item=b) niets, zodat er niets geraden wordt. */
export function eenParam(waarde: string | string[] | undefined): string | undefined {
  return typeof waarde === "string" ? waarde : undefined;
}
