/**
 * Mogelijke dubbelen (1.60): bij een nieuw item meteen laten zien welke items er al op lijken, zodat "Pool StarterKit"
 * en "Pool Starter Kit" niet allebei ontstaan. Puur, zodat het bord, de API en de tests hetzelfde rekenen.
 *
 * Twee namen lijken op elkaar als ze zonder hoofdletters, accenten, spaties en leestekens gelijk zijn, of als ze daarna
 * nog maar een paar tekens schelen (tikfouten), of als (bijna) alle woorden hetzelfde zijn in een andere volgorde.
 */

export interface SimilarCandidate {
  id: string;
  title: string;
}

/** Zonder hoofdletters, accenten en alles wat geen letter of cijfer is. */
export function compactTitle(title: string): string {
  return title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase("nl")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

const words = (title: string) =>
  title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase("nl")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1);

function distance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/** 0 = niets gemeen, 1 = (op spaties en hoofdletters na) dezelfde naam. */
export function titleSimilarity(a: string, b: string): number {
  const ca = compactTitle(a);
  const cb = compactTitle(b);
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  const longest = Math.max(ca.length, cb.length);
  // Tikfouten: bij korte namen telt één teken al zwaar; daarom pas vanaf 6 tekens.
  const typo = Math.min(ca.length, cb.length) >= 6 ? 1 - distance(ca, cb) / longest : 0;
  const wa = new Set(words(a));
  const wb = new Set(words(b));
  const shared = [...wa].filter((w) => wb.has(w)).length;
  const union = new Set([...wa, ...wb]).size;
  const sameWords = wa.size >= 2 && wb.size >= 2 && union ? shared / union : 0;
  return Math.max(typo, sameWords);
}

export const SIMILAR_THRESHOLD = 0.8;

/** De items die op `title` lijken, best passend eerst (hoogstens `limit`). */
export function similarTitles<T extends SimilarCandidate>(title: string, candidates: T[], limit = 3): (T & { score: number })[] {
  if (compactTitle(title).length < 4) return [];
  return candidates
    .map((c) => ({ ...c, score: titleSimilarity(title, c.title) }))
    .filter((c) => c.score >= SIMILAR_THRESHOLD)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, "nl"))
    .slice(0, limit);
}
