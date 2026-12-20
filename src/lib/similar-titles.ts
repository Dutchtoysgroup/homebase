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

const normalize = (title: string) => title.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("nl");
const split = /[^\p{L}\p{N}]+/gu;

/** Zonder hoofdletters, accenten en alles wat geen letter of cijfer is. */
export function compactTitle(title: string): string {
  return normalize(title).replace(split, "");
}

function prepare(title: string) {
  const lower = normalize(title);
  return { compact: lower.replace(split, ""), words: new Set(lower.split(split).filter((w) => w.length > 1)) };
}

/** Boven de grens volstaat 'te ver'. Dan hoeft Levenshtein alleen de band
 * rond de diagonaal te berekenen waarbinnen een treffer nog mogelijk is. */
function distance(a: string, b: string, limit: number): number {
  const tooFar = limit + 1;
  if (Math.abs(a.length - b.length) > limit) return tooFar;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  const n = a.length - start, m = b.length - start;
  if (!n || !m) return n + m;

  let prev = new Uint32Array(m + 1), cur = new Uint32Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    const first = Math.max(1, i - limit), last = Math.min(m, i + limit);
    cur[first - 1] = first === 1 ? i : tooFar;
    if (last < m) cur[last + 1] = tooFar;
    let best = tooFar;
    for (let j = first; j <= last; j++) {
      const substitution = a[start + i - 1] === b[start + j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + substitution);
      best = Math.min(best, cur[j]!);
    }
    if (best > limit) return tooFar;
    [prev, cur] = [cur, prev];
  }
  return prev[m]!;
}

type Prepared = ReturnType<typeof prepare>;

function similarity(a: Prepared, b: Prepared, min: number): number {
  const ca = a.compact, cb = b.compact;
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  const longest = Math.max(ca.length, cb.length);
  const limit = Math.ceil(longest * (1 - min));
  // Tikfouten: bij korte namen telt één teken al zwaar; daarom pas vanaf 6 tekens.
  const typo = Math.min(ca.length, cb.length) >= 6 ? 1 - distance(ca, cb, limit) / longest : 0;
  const wa = a.words, wb = b.words;
  if (wa.size < 2 || wb.size < 2) return Math.max(0, typo);
  let shared = 0;
  for (const word of wa) if (wb.has(word)) shared++;
  return Math.max(typo, shared / (wa.size + wb.size - shared));
}

/** 0 = niets gemeen, 1 = (op spaties en hoofdletters na) dezelfde naam. */
export function titleSimilarity(a: string, b: string): number {
  return similarity(prepare(a), prepare(b), 0);
}

export const SIMILAR_THRESHOLD = 0.8;
export const MIN_TITLE_CHARS = 4;

/** De items die op `title` lijken, best passend eerst (hoogstens `limit`). */
export function similarTitles<T extends SimilarCandidate>(title: string, candidates: T[], limit = 3): (T & { score: number })[] {
  const query = prepare(title);
  if (query.compact.length < MIN_TITLE_CHARS) return [];
  const matches = [];
  for (const candidate of candidates) {
    const score = similarity(query, prepare(candidate.title), SIMILAR_THRESHOLD);
    if (score >= SIMILAR_THRESHOLD) matches.push({ ...candidate, score });
  }
  return matches.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, "nl")).slice(0, limit);
}
