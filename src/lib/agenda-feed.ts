import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { calendarFeeds } from "@/db/schema";
import { getUser, type CurrentUser } from "./access";
import { myTasks, type Task } from "./databases";
import { dutchMoment } from "./time-tracking";

/**
 * Persoonlijke agendafeed (R42): Mijn werk als ICS, om één keer in Outlook (of een andere agenda) te abonneren.
 * Alleen-lezen. Erin staan je open to-do's en items met een datum, met titel (vraag 36: "Ja, met titels").
 *
 * De link is `/agenda/<feedId>.<geheim>.ics`. Het geheim is een HMAC van het feed-id met AUTH_SECRET, dus de database
 * bevat niets waarmee je de link kunt namaken, en we kunnen de link toch altijd opnieuw tonen. Opnieuw maken geeft een
 * nieuw feed-id; de oude link werkt dan meteen niet meer.
 */

const appUrl = () => (process.env.AUTH_URL ?? "https://homebase.dashboard-exit.com").replace(/\/+$/, "");

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET ontbreekt.");
  return s;
}

const sign = (feedId: string) => createHmac("sha256", secret()).update(`agenda:${feedId}`).digest("base64url").slice(0, 32);

export const feedUrl = (feedId: string) => `${appUrl()}/agenda/${feedId}.${sign(feedId)}.ics`;

/** De link van deze gebruiker, of null als die nog niet gemaakt is. */
export async function getCalendarFeed(user: CurrentUser): Promise<{ url: string; createdAt: Date; lastUsedAt: Date | null } | null> {
  const [row] = await db.select().from(calendarFeeds).where(eq(calendarFeeds.userId, user.id));
  return row ? { url: feedUrl(row.feedId), createdAt: row.createdAt, lastUsedAt: row.lastUsedAt } : null;
}

/** Maak de link, of maak hem opnieuw (de oude werkt dan niet meer). */
export async function resetCalendarFeed(user: CurrentUser): Promise<{ url: string }> {
  const feedId = randomUUID();
  await db
    .insert(calendarFeeds)
    .values({ userId: user.id, feedId })
    .onConflictDoUpdate({ target: calendarFeeds.userId, set: { feedId, createdAt: new Date(), lastUsedAt: null } });
  return { url: feedUrl(feedId) };
}

/** Zet de link uit. */
export async function removeCalendarFeed(user: CurrentUser): Promise<void> {
  await db.delete(calendarFeeds).where(eq(calendarFeeds.userId, user.id));
}

/** Het token uit de link (`<feedId>.<geheim>`) naar de gebruiker, of null. */
export async function userForFeedToken(token: string): Promise<CurrentUser | null> {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{32})$/.exec(token);
  if (!m) return null;
  const [, feedId, given] = m;
  const a = Buffer.from(given);
  const b = Buffer.from(sign(feedId));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const [row] = await db.select().from(calendarFeeds).where(eq(calendarFeeds.feedId, feedId));
  if (!row) return null;
  const user = await getUser(row.userId);
  if (!user?.active) return null;
  // Hoogstens eens per uur bijwerken: Outlook haalt de feed vaak op.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 3_600_000) {
    await db.update(calendarFeeds).set({ lastUsedAt: new Date() }).where(eq(calendarFeeds.userId, row.userId));
  }
  return user;
}

// ---- ICS ----

/** Tekst veilig maken voor ICS (RFC 5545 §3.3.11). */
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Regels langer dan 75 octetten vouwen (RFC 5545 §3.1). */
function fold(line: string): string {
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

const utcStamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const dateOnly = (day: string) => day.replace(/-/g, "");
function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** De feed als ICS-tekst. Taken zonder datum blijven eruit. */
export function buildIcs(tasks: Task[], now = new Date()): string {
  const base = appUrl();
  const stamp = utcStamp(now);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//EXIT Toys//Homebase//NL",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Homebase – Mijn werk",
    "X-WR-TIMEZONE:Europe/Amsterdam",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const t of tasks) {
    if (!t.day || !/^\d{4}-\d{2}-\d{2}$/.test(t.day)) continue;
    const where = t.kind === "item" ? [t.databaseTitle, t.groupName].filter(Boolean).join(" · ") : t.listName ?? "To-do";
    const desc = [t.kind === "item" ? "Item" : "To-do", where, t.statusName ? `Status: ${t.statusName}` : null, `${base}/p/${t.id}`]
      .filter(Boolean)
      .join("\n");
    lines.push("BEGIN:VEVENT", `UID:${t.id}@homebase`, `DTSTAMP:${stamp}`);
    if (t.time && /^\d{2}:\d{2}$/.test(t.time)) {
      const start = dutchMoment(t.day, t.time);
      lines.push(`DTSTART:${utcStamp(start)}`, `DTEND:${utcStamp(new Date(start.getTime() + 30 * 60_000))}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${dateOnly(t.day)}`, `DTEND;VALUE=DATE:${dateOnly(nextDay(t.day))}`, "TRANSP:TRANSPARENT");
    }
    lines.push(`SUMMARY:${esc(t.title || "Naamloos")}`, `DESCRIPTION:${esc(desc)}`, `URL:${base}/p/${t.id}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** De feed van deze gebruiker. */
export async function calendarFeedIcs(user: CurrentUser): Promise<string> {
  return buildIcs(await myTasks(user));
}
