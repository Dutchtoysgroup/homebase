import Link from "next/link";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { requireUser } from "@/lib/session";
import { myWeek, runningTimer } from "@/lib/time-tracking";
import { addDays, weekStart } from "@/lib/db-model";
import { formatDuration } from "@/lib/time-format";
import { DeleteTimeEntry, StopRunning } from "@/components/TimeControls";

export const metadata = { title: "Uren" };

const DAY_NAMES = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"];

/** Weekoverzicht van je eigen uren (alleen jij ziet dit), met export voor school of je begeleider. */
export default async function HoursPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const user = await requireUser();
  const { week } = await searchParams;
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
  const start = weekStart(week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? week : today);
  const [{ entries, totalSeconds, perDay }, running] = await Promise.all([myWeek(user, start), runningTimer(user)]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const label = (d: string) => new Date(d + "T12:00").toLocaleDateString("nl-NL", { day: "numeric", month: "long" });
  return (
    <article className="page page-plain hours">
      <header className="page-head">
        <h1>Uren</h1>
        <p className="muted">
          Je eigen tijd, uit de tijdregistratie op items. Alleen jij ziet dit overzicht. Start een timer in een kolom Tijdregistratie, of vul tijd achteraf in op
          de pagina van een item.
        </p>
      </header>

      {running && (
        <div className="banner hours-running" role="status">
          <span className="dot" aria-hidden /> Timer loopt op <Link href={`/p/${running.pageId}`}>{running.title}</Link>
          <StopRunning />
        </div>
      )}

      <div className="hours-bar">
        <Link className="btn ghost small" href={`/uren?week=${addDays(start, -7)}`} aria-label="Vorige week"><ChevronLeft aria-hidden /></Link>
        <strong>{label(start)} – {label(addDays(start, 6))}</strong>
        <Link className="btn ghost small" href={`/uren?week=${addDays(start, 7)}`} aria-label="Volgende week"><ChevronRight aria-hidden /></Link>
        <Link className="btn ghost small" href="/uren">Deze week</Link>
        <span className="spacer" />
        <span className="hours-total">Totaal <b>{formatDuration(totalSeconds)}</b></span>
        <a className="btn small" href={`/api/uren?week=${start}`} download><Download aria-hidden /> CSV</a>
      </div>

      <div className="hours-days">
        {days.map((d, i) => {
          const list = entries.filter((e) => e.day === d);
          return (
            <section key={d} className={"hours-day" + (d === today ? " today" : "")}>
              <h2>
                <span>{DAY_NAMES[i]} <span className="muted">{label(d)}</span></span>
                <span className="num">{perDay[d] ? formatDuration(perDay[d]) : "—"}</span>
              </h2>
              {list.length > 0 && (
                <ul>
                  {list.map((e) => (
                    <li key={e.id}>
                      <Link href={`/p/${e.pageId}`}>{e.title}</Link>
                      <span className="muted">{e.databaseTitle}{e.note ? ` · ${e.note}` : ""}</span>
                      <span className="num">{e.endedAt ? formatDuration(e.seconds) : "loopt"}</span>
                      <DeleteTimeEntry entry={{ id: e.id, pageId: e.pageId, endedAt: e.endedAt, seconds: e.seconds, day: e.day, note: e.note }} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </article>
  );
}
