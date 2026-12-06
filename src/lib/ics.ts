/**
 * iCalendar (RFC 5545): de agendafeed (src/lib/agenda-feed.ts) en de uitnodiging voor Outlook uit een automatisering
 * (plan 4.7). Pure functies, zonder database.
 */
import { localParts } from "./automation-model";

/** Tekst veilig maken voor ICS (RFC 5545 §3.3.11). */
export const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Regels langer dan 75 octetten vouwen (RFC 5545 §3.1). */
export function fold(line: string): string {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let cur = "";
  let len = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch, "utf8");
    if (len + n > (parts.length ? 74 : 75)) {
      parts.push(cur);
      cur = "";
      len = 0;
    }
    cur += ch;
    len += n;
  }
  parts.push(cur);
  return parts.join("\r\n ");
}

export const utcStamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
export const dateOnly = (day: string) => day.replace(/-/g, "");
export function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Een dag en tijd in Nederlandse tijd als moment (ook rond de omschakeling naar zomer- en wintertijd). */
export function amsterdamMoment(day: string, time: string): Date {
  const guess = Date.parse(`${day}T${time}:00Z`);
  const p = localParts(new Date(guess));
  const shown = Date.parse(`${p.day}T${p.time}:00Z`);
  return new Date(guess - (shown - guess));
}

/** Een datum uit Homebase ("2026-12-08" of "2026-12-08T14:30"), als dag en (misschien) tijd. */
function split(v: string): { day: string; time: string | null } {
  return { day: v.slice(0, 10), time: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) ? v.slice(11, 16) : null };
}

const mailto = (p: { name: string; email: string }) => `CN="${p.name.replace(/["\r\n\\]/g, "")}":mailto:${p.email}`;

export interface InviteInput {
  /** Vast per automatisering en item: opnieuw versturen werkt dezelfde afspraak bij in plaats van een nieuwe te maken. */
  uid: string;
  /** Moet bij elke nieuwe versie hoger zijn. */
  sequence: number;
  organizer: { name: string; email: string };
  attendees: { name: string; email: string }[];
  title: string;
  description: string;
  url: string;
  /** Begin en (optioneel) eind uit een datumkolom. */
  start: string;
  end?: string | null;
  /** Duur als er een begintijd is maar geen eindtijd. */
  minutes: number;
  now?: Date;
}

/**
 * Een uitnodiging (METHOD:REQUEST) die Outlook toont als afspraak met *Accepteren*. Zonder tijd wordt het een
 * afspraak voor de hele dag (of meer dagen bij een periode), als *vrij* in de agenda.
 */
export function buildInvite(i: InviteInput): string {
  const now = i.now ?? new Date();
  const s = split(i.start);
  const e = i.end ? split(i.end) : null;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//EXIT Toys//Homebase//NL", "CALSCALE:GREGORIAN", "METHOD:REQUEST", "BEGIN:VEVENT"];
  lines.push(`UID:${i.uid}`, `SEQUENCE:${i.sequence}`, `DTSTAMP:${utcStamp(now)}`);
  if (s.time) {
    const start = amsterdamMoment(s.day, s.time);
    let end = e?.time ? amsterdamMoment(e.day, e.time) : new Date(start.getTime() + i.minutes * 60_000);
    if (end.getTime() <= start.getTime()) end = new Date(start.getTime() + i.minutes * 60_000);
    lines.push(`DTSTART:${utcStamp(start)}`, `DTEND:${utcStamp(end)}`, "TRANSP:OPAQUE");
  } else {
    const last = e && e.day > s.day ? e.day : s.day;
    lines.push(`DTSTART;VALUE=DATE:${dateOnly(s.day)}`, `DTEND;VALUE=DATE:${dateOnly(nextDay(last))}`, "TRANSP:TRANSPARENT", "X-MICROSOFT-CDO-BUSYSTATUS:FREE", "X-MICROSOFT-CDO-ALLDAYEVENT:TRUE");
  }
  lines.push(`SUMMARY:${esc(i.title || "Afspraak")}`, `DESCRIPTION:${esc(i.description)}`, `URL:${i.url}`);
  lines.push(`ORGANIZER;${mailto(i.organizer)}`);
  for (const a of i.attendees) lines.push(`ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE;${mailto(a)}`);
  lines.push("STATUS:CONFIRMED", "END:VEVENT", "END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
