/**
 * Datums en tijden zoals we ze in Nederland schrijven: dag-maand-jaar en 24 uur. De ingebouwde datumvelden van de
 * browser volgen de taal van het systeem (Engels geeft mm/dd/jjjj en AM/PM); daarom hebben we eigen velden
 * (src/components/DateInput.tsx). Intern blijft alles JJJJ-MM-DD en UU:MM.
 */

const pad = (n: number) => String(n).padStart(2, "0");

/** Bestaat deze dag echt? */
function realDay(y: number, m: number, d: number) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** JJJJ-MM-DD → DD-MM-JJJJ (leeg blijft leeg). */
export function isoToNl(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "";
  return `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
}

/**
 * Wat iemand intypt → JJJJ-MM-DD, of null als het geen datum is. Altijd dag eerst. Werkt met -, /, . of spatie,
 * met of zonder voorloopnullen, met een jaar van twee cijfers (26 → 2026) of zonder jaar (dit jaar), en met alleen
 * cijfers (09122026, 091226). Leeg geeft "".
 */
export function parseNlDate(text: string, thisYear = new Date().getFullYear()): string | null {
  const s = text.trim();
  if (!s) return "";
  // Al JJJJ-MM-DD (geplakt uit een export of de API).
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  let y: number, m: number, d: number;
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (/^\d{8}$/.test(s)) [d, m, y] = [Number(s.slice(0, 2)), Number(s.slice(2, 4)), Number(s.slice(4))];
  else if (/^\d{6}$/.test(s)) [d, m, y] = [Number(s.slice(0, 2)), Number(s.slice(2, 4)), 2000 + Number(s.slice(4))];
  else if (/^\d{4}$/.test(s)) [d, m, y] = [Number(s.slice(0, 2)), Number(s.slice(2, 4)), thisYear];
  else {
    const parts = s.split(/[\s./-]+/).filter(Boolean);
    if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
    d = Number(parts[0]);
    m = Number(parts[1]);
    if (parts.length === 2) y = thisYear;
    else if (parts[2].length <= 2) y = 2000 + Number(parts[2]);
    else if (parts[2].length === 4) y = Number(parts[2]);
    else return null;
  }
  return realDay(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/**
 * Wat iemand intypt → UU:MM (24 uur), of null. "9" → 09:00, "930" → 09:30, "9:30", "9.30", "9u30" en "9u" ook.
 * Leeg geeft "".
 */
export function parseNlTime(text: string): string | null {
  const s = text.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return "";
  let h: number, m: number;
  const sep = /^(\d{1,2})[:.hu](\d{0,2})$/.exec(s);
  if (sep) [h, m] = [Number(sep[1]), sep[2] ? Number(sep[2]) : 0];
  else if (/^\d{1,2}$/.test(s)) [h, m] = [Number(s), 0];
  else if (/^\d{3,4}$/.test(s)) [h, m] = [Number(s.slice(0, -2)), Number(s.slice(-2))];
  else return null;
  if (sep && sep[2] && sep[2].length === 1) m *= 10; // 9:3 → 09:30
  return h < 24 && m < 60 ? `${pad(h)}:${pad(m)}` : null;
}

export const NL_WEEKDAYS = ["ma", "di", "wo", "do", "vr", "za", "zo"];
export const NL_MONTHS = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];

/** De 42 dagen (6 weken, maandag eerst) van de kalender voor maand `month` (1-12) van `year`. */
export function monthGrid(year: number, month: number): { iso: string; inMonth: boolean }[] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7; // maandag = 0
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1, 1 - offset + i));
    return { iso: d.toISOString().slice(0, 10), inMonth: d.getUTCMonth() === month - 1 };
  });
}

/** Dag optellen bij JJJJ-MM-DD. */
export function shiftDay(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Valt de dag binnen min en max (beide JJJJ-MM-DD of leeg)? */
export const withinRange = (iso: string, min?: string, max?: string) => (!min || iso >= min.slice(0, 10)) && (!max || iso <= max.slice(0, 10));
