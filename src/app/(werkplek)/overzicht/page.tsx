import Link from "next/link";
import { t } from "@/lib/teksten";
import { AlertCircle, ArrowRight, CalendarCheck, CalendarClock, Clock, FileText, Hourglass, Kanban, MessageSquare, Plus, Star, Sun, Table2, UsersRound } from "lucide-react";
import { newPage } from "@/app/actions";
import { getSidebar, recentPages } from "@/lib/access";
import { myTasks } from "@/lib/databases";
import { addDays, dayKey, weekStart } from "@/lib/db-model";
import { withoutCoveredParents } from "@/lib/my-work-model";
import { formatFocusTime } from "@/lib/focus-model";
import { requireUser } from "@/lib/session";
import { OverviewToday } from "./OverviewToday";

export const metadata = { title: "Overzicht" };

/** Het itempaneel opent met ?item= (zie src/components/ItemPanel.tsx; dat is een clientbestand). */
const itemHref = (id: string) => `?item=${id}`;

const TODAY_LIMIT = 8;
const DEADLINE_LIMIT = 8;

function greeting(now: Date) {
  const hour = Number(now.toLocaleString("nl-NL", { hour: "numeric", hour12: false, timeZone: "Europe/Amsterdam" }));
  if (hour < 6) return t("overzicht.goedenacht");
  if (hour < 12) return t("overzicht.goedemorgen");
  if (hour < 18) return t("overzicht.goedemiddag");
  return t("overzicht.goedenavond");
}

function ago(date: Date, now: Date) {
  const min = Math.round((now.getTime() - date.getTime()) / 60000);
  if (min < 1) return t("overzicht.zojuist");
  if (min < 60) return t("overzicht.minGeleden", { n: min });
  const hours = Math.round(min / 60);
  if (hours < 24) return t("overzicht.uurGeleden", { n: hours });
  const days = Math.round(hours / 24);
  if (days === 1) return t("overzicht.gisteren");
  if (days < 7) return t("overzicht.dagenGeleden", { n: days });
  return date.toLocaleDateString("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" });
}

const dayName = (day: string, today: string) =>
  day === addDays(today, 1) ? t("overzicht.morgen") : new Date(`${day}T12:00:00`).toLocaleDateString("nl-NL", { weekday: "short", day: "numeric", month: "short" });

/**
 * Overzicht (plan 4.8): je persoonlijke dashboard. Wat vandaag moet (af te vinken), je deadlines van de komende week,
 * updates op jouw werk en je focustijd; daaronder waar je mee bezig was, je favorieten en je ruimtes.
 */
export default async function OverviewPage() {
  const user = await requireUser();
  const now = new Date();
  const today = dayKey(now);
  const [sidebar, recent, tasks, updates, focus] = await Promise.all([
    getSidebar(user),
    recentPages(user),
    myTasks(user),
    import("@/lib/work").then((m) => m.myRecentUpdates(user, 6)).catch(() => []),
    import("@/lib/focus").then((m) => m.focusStatistics(user, "week", today)).catch(() => null),
  ]);
  const open = withoutCoveredParents(tasks);
  const dueToday = open.filter((x) => x.day && x.day <= today).sort((a, b) => (a.day ?? "").localeCompare(b.day ?? "") || (a.time ?? "99").localeCompare(b.time ?? "99"));
  const lateCount = dueToday.filter((x) => x.day! < today).length;
  const until = addDays(today, 7);
  const upcoming = open.filter((x) => x.day && x.day > today && x.day <= until).sort((a, b) => a.day!.localeCompare(b.day!) || (a.time ?? "99").localeCompare(b.time ?? "99"));
  const focusToday = focus?.buckets.find((b) => b.key === today)?.seconds ?? 0;
  const focusMax = Math.max(1, ...(focus?.buckets.map((b) => b.seconds) ?? [0]));
  const firstName = user.name.split(" ")[0];

  return (
    <article className="page page-plain page-wide">
      <header className="page-head">
        <h1>{greeting(now)}, {firstName}</h1>
        <p className="muted">
          {now.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Amsterdam" })}
        </p>
      </header>

      <div className="mw-strip ov-strip" role="list" aria-label={t("overzicht.titel")}>
        <span role="listitem" className={"mw-stat" + (lateCount ? " late" : "")}><AlertCircle aria-hidden /> <strong>{lateCount}</strong> {t("overzicht.teLaat")}</span>
        <span role="listitem" className="mw-stat"><Sun aria-hidden /> <strong>{dueToday.length - lateCount}</strong> {t("overzicht.vandaagAantal")}</span>
        <span role="listitem" className="mw-stat"><CalendarClock aria-hidden /> <strong>{upcoming.filter((x) => x.day! <= addDays(weekStart(today), 6)).length}</strong> {t("overzicht.dezeWeekAantal")}</span>
        <span role="listitem" className="mw-stat"><Hourglass aria-hidden /> <strong>{formatFocusTime(focusToday)}</strong> {t("overzicht.focusVandaag")}</span>
      </div>

      <div className="overview">
        <section className="widget">
          <header className="widget-head">
            <h2><CalendarCheck aria-hidden /> {t("overzicht.vandaag")}</h2>
            <Link href="/mijn-werk" className="btn ghost small">{t("overzicht.naarMijnWerk")} <ArrowRight aria-hidden /></Link>
          </header>
          <OverviewToday tasks={dueToday.slice(0, TODAY_LIMIT)} today={today} more={Math.max(0, dueToday.length - TODAY_LIMIT)} />
        </section>

        <section className="widget">
          <header className="widget-head">
            <h2><CalendarClock aria-hidden /> {t("overzicht.deadlines")}</h2>
            <span className="muted small-note">{t("overzicht.deadlinesUitleg")}</span>
          </header>
          {upcoming.length ? (
            <>
              <ul className="widget-list">
                {upcoming.slice(0, DEADLINE_LIMIT).map((x) => (
                  <li key={x.id}>
                    <Link href={itemHref(x.id)} scroll={false}>
                      <span className="dot" aria-hidden />
                      <span className="grow">
                        {x.title || "Naamloos"}
                        <span className="muted sub">{x.parentTitle ? `${x.parentTitle} · ` : ""}{x.kind === "item" ? x.databaseTitle : x.listName}</span>
                      </span>
                      <span className="muted when">{dayName(x.day!, today)}{x.time ? ` ${x.time}` : ""}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {upcoming.length > DEADLINE_LIMIT && <Link href="/mijn-werk" className="ov-more">{t("overzicht.nogMeer", { n: upcoming.length - DEADLINE_LIMIT })}</Link>}
            </>
          ) : (
            <p className="widget-empty">{t("overzicht.deadlinesLeeg")}</p>
          )}
        </section>

        <section className="widget">
          <header className="widget-head">
            <h2><MessageSquare aria-hidden /> {t("overzicht.updates")}</h2>
            <Link href="/inbox" className="btn ghost small">{t("overzicht.naarInbox")} <ArrowRight aria-hidden /></Link>
          </header>
          {updates.length ? (
            <ul className="widget-list ov-updates">
              {updates.map((u) => (
                <li key={u.id}>
                  <Link href={itemHref(u.rowId)} scroll={false}>
                    <span className="grow">
                      <span className="ov-update-head">
                        <b>{u.automation ? t("overzicht.automatisering", { naam: u.automation }) : u.authorName}</b> <span className="muted">{u.reply ? t("overzicht.antwoordOp") : t("overzicht.op")}</span> {u.rowTitle}
                      </span>
                      {u.excerpt && <span className="muted sub ov-update-body">{u.excerpt}</span>}
                    </span>
                    <span className="muted when">{ago(new Date(u.at), now)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="widget-empty">{t("overzicht.updatesLeeg")}</p>
          )}
        </section>

        <section className="widget">
          <header className="widget-head">
            <h2><Hourglass aria-hidden /> {t("overzicht.focus")}</h2>
            <Link href="/focus" className="btn ghost small">{t("overzicht.naarFocus")} <ArrowRight aria-hidden /></Link>
          </header>
          {focus && focus.totalSeconds > 0 ? (
            <div className="ov-focus">
              <p className="ov-focus-total">
                <strong>{formatFocusTime(focus.totalSeconds)}</strong> <span className="muted">{t("overzicht.focusWeek").toLowerCase()}</span>
              </p>
              <ul className="ov-focus-days" aria-label={t("overzicht.focusWeek")}>
                {focus.buckets.map((b) => (
                  <li key={b.key} className={b.key === today ? "today" : undefined} aria-label={`${b.long}: ${formatFocusTime(b.seconds)}`} title={`${b.long}: ${formatFocusTime(b.seconds)}`}>
                    <span className="ov-focus-track">
                      {b.seconds > 0 && <span className="ov-focus-bar" style={{ height: `${Math.max(4, (b.seconds / focusMax) * 100)}%` }} />}
                    </span>
                    <span className="ov-focus-label" aria-hidden>{b.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="widget-empty">
              {t("overzicht.focusLeeg")} <Link href="/focus">{t("overzicht.focusStarten")}</Link>
            </p>
          )}
        </section>

        <section className="widget">
          <header className="widget-head">
            <h2><Clock aria-hidden /> {t("overzicht.recent")}</h2>
          </header>
          {recent.length ? (
            <ul className="widget-list">
              {recent.map((p) => (
                <li key={p.id}>
                  <Link href={`/p/${p.id}`}>
                    {p.icon ? <span className="page-emoji" aria-hidden>{p.icon}</span> : p.board ? <Kanban className="icon" aria-hidden /> : p.kind === "database" ? <Table2 className="icon" aria-hidden /> : <FileText className="icon" aria-hidden />}
                    <span className="grow">{p.title || "Naamloos"}<span className="muted sub">{p.spaceName}</span></span>
                    <span className="muted when" title={p.editor ? t("overzicht.door", { naam: p.editor }) : undefined}>{ago(p.updatedAt, now)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="widget-empty">{t("overzicht.recentLeeg")}</p>
          )}
        </section>

        <section className="widget">
          <header className="widget-head">
            <h2><Star aria-hidden /> {t("overzicht.favorieten")}</h2>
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
            <p className="widget-empty">{t("overzicht.favorietenLeeg")}</p>
          )}
        </section>

        <section className="widget">
          <header className="widget-head">
            <h2><UsersRound aria-hidden /> {t("overzicht.ruimtes")}</h2>
            <Link href="/ruimte/nieuw" className="btn ghost small"><Plus aria-hidden /> {t("overzicht.nieuw")}</Link>
          </header>
          {sidebar.teamSpaces.length ? (
            <ul className="widget-list">
              {sidebar.teamSpaces.map((s) => (
                <li key={s.space.id}>
                  <Link href={s.pages[0] ? `/p/${s.pages.find((p) => !p.parentId)?.id ?? s.pages[0].id}` : `/ruimte/${s.space.id}`}>
                    {s.space.icon ? <span className="page-emoji" aria-hidden>{s.space.icon}</span> : <UsersRound className="icon" aria-hidden />}
                    <span className="grow">{s.space.name}</span>
                    <span className="muted when">{s.pages.length === 1 ? t("overzicht.pagina") : t("overzicht.paginas", { n: s.pages.length })}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="widget-empty">
              {t("overzicht.geenRuimtes")} <Link href="/ruimte/nieuw" className="btn small">{t("overzicht.geenRuimtesKnop")}</Link>
            </p>
          )}
        </section>
      </div>

      {sidebar.privateSpace && (
        <form action={newPage} style={{ marginTop: 20 }}>
          <input type="hidden" name="spaceId" value={sidebar.privateSpace.space.id} />
          <button className="btn" type="submit"><Plus aria-hidden /> {t("overzicht.nieuwePrive")}</button>
        </form>
      )}
    </article>
  );
}
