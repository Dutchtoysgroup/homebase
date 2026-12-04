import Link from "next/link";
import { t as tx } from "@/lib/teksten";
import { ArrowRight, CalendarCheck, Kanban, Clock, FileText, Plus, Star, Table2, UsersRound } from "lucide-react";
import { newPage } from "@/app/actions";
import { getSidebar, recentPages } from "@/lib/access";
import { myTasks } from "@/lib/databases";
import { dayKey } from "@/lib/db-model";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Overzicht" };

function greeting(now: Date) {
  const hour = Number(now.toLocaleString("nl-NL", { hour: "numeric", hour12: false, timeZone: "Europe/Amsterdam" }));
  if (hour < 6) return "Goedenacht";
  if (hour < 12) return "Goedemorgen";
  if (hour < 18) return "Goedemiddag";
  return "Goedenavond";
}

function ago(date: Date, now: Date) {
  const min = Math.round((now.getTime() - date.getTime()) / 60000);
  if (min < 1) return "zojuist";
  if (min < 60) return `${min} min geleden`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} uur geleden`;
  const days = Math.round(hours / 24);
  if (days === 1) return "gisteren";
  if (days < 7) return `${days} dagen geleden`;
  return date.toLocaleDateString("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" });
}

/** Startpunt van de dag: wat er vandaag moet gebeuren, waar je mee bezig was, en je ruimtes. */
export default async function OverviewPage() {
  const user = await requireUser();
  const [sidebar, recent, tasks] = await Promise.all([getSidebar(user), recentPages(user), myTasks(user)]);
  const now = new Date();
  const today = dayKey(now);
  const dueToday = tasks.filter((t) => t.day && t.day <= today);
  const firstName = user.name.split(" ")[0];

  return (
    <article className="page page-plain page-wide">
      <header className="page-head">
        <h1>{greeting(now)}, {firstName}</h1>
        <p className="muted">
          {now.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Amsterdam" })}
        </p>
      </header>

      <div className="overview">
        <section className="widget">
          <header className="widget-head">
            <h2><CalendarCheck aria-hidden /> Vandaag</h2>
            <Link href="/notities?lijst=today" className="btn ghost small">Notities &amp; taken <ArrowRight aria-hidden /></Link>
          </header>
          {dueToday.length ? (
            <ul className="widget-list">
              {dueToday.slice(0, 8).map((t) => (
                <li key={t.id}>
                  <Link href={`/notities?notitie=${t.id}`}>
                    <span className="dot" aria-hidden />
                    <span className="grow">{t.title || "Naamloos"}</span>
                    {t.day && t.day < today && <span className="chip c-red">Te laat</span>}
                    {t.time && <span className="muted num">{t.time}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="widget-empty">Niets gepland voor vandaag. <Link href="/notities?lijst=today">Taak toevoegen</Link></p>
          )}
        </section>

        <section className="widget">
          <header className="widget-head">
            <h2><Clock aria-hidden /> Recent bewerkt</h2>
          </header>
          {recent.length ? (
            <ul className="widget-list">
              {recent.map((p) => (
                <li key={p.id}>
                  <Link href={`/p/${p.id}`}>
                    {p.icon ? <span className="page-emoji" aria-hidden>{p.icon}</span> : p.board ? <Kanban className="icon" aria-hidden /> : p.kind === "database" ? <Table2 className="icon" aria-hidden /> : <FileText className="icon" aria-hidden />}
                    <span className="grow">{p.title || "Naamloos"}<span className="muted sub">{p.spaceName}</span></span>
                    <span className="muted when" title={p.editor ? `Door ${p.editor}` : undefined}>{ago(p.updatedAt, now)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="widget-empty">Nog niets bewerkt.</p>
          )}
        </section>

        <section className="widget">
          <header className="widget-head">
            <h2><Star aria-hidden /> Favorieten</h2>
          </header>
          {sidebar.favorites.length ? (
            <ul className="widget-list">
              {sidebar.favorites.map((p) => (
                <li key={p.id}>
                  <Link href={`/p/${p.id}`}>
                    {p.icon ? <span className="page-emoji" aria-hidden>{p.icon}</span> : <FileText className="icon" aria-hidden />}
                    <span className="grow">{p.title || "Naamloos"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="widget-empty">Markeer een pagina met de ster bovenaan als favoriet, dan staat hij hier.</p>
          )}
        </section>

        <section className="widget">
          <header className="widget-head">
            <h2><UsersRound aria-hidden /> Gedeelde ruimtes</h2>
            <Link href="/ruimte/nieuw" className="btn ghost small"><Plus aria-hidden /> Nieuw</Link>
          </header>
          {sidebar.teamSpaces.length ? (
            <ul className="widget-list">
              {sidebar.teamSpaces.map((t) => (
                <li key={t.space.id}>
                  <Link href={t.pages[0] ? `/p/${t.pages.find((p) => !p.parentId)?.id ?? t.pages[0].id}` : `/ruimte/${t.space.id}`}>
                    {t.space.icon ? <span className="page-emoji" aria-hidden>{t.space.icon}</span> : <UsersRound className="icon" aria-hidden />}
                    <span className="grow">{t.space.name}</span>
                    <span className="muted when">{t.pages.length} {t.pages.length === 1 ? "pagina" : "pagina's"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="widget-empty">
              {tx("overzicht.geenRuimtes")} <Link href="/ruimte/nieuw" className="btn small">{tx("overzicht.geenRuimtesKnop")}</Link>
            </p>
          )}
        </section>
      </div>

      {sidebar.privateSpace && (
        <form action={newPage} style={{ marginTop: 20 }}>
          <input type="hidden" name="spaceId" value={sidebar.privateSpace.space.id} />
          <button className="btn" type="submit"><Plus aria-hidden /> Nieuwe privé-pagina</button>
        </form>
      )}
    </article>
  );
}
