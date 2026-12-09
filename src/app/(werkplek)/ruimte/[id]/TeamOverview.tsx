import Link from "next/link";
import { AlertCircle, CalendarClock, Kanban, ListTodo, MessageSquare, Share2, Users } from "lucide-react";
import { t } from "@/lib/teksten";
import type { TeamItem, TeamOverview } from "@/lib/team-overview";
import { ago } from "../../mijn-werk/Side";

const itemHref = (id: string) => `?item=${id}`;
const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("nl-NL", { weekday: "short", day: "numeric", month: "short" });

function ItemList({ items, late }: { items: TeamItem[]; late?: boolean }) {
  return (
    <ul className="widget-list">
      {items.map((i) => (
        <li key={i.rowId}>
          <Link href={itemHref(i.rowId)} scroll={false}>
            <span className="grow">
              {i.title}
              <span className="muted sub">{i.parent ? `${i.parent} · ` : ""}{i.board}{i.people.length ? ` · ${i.people.join(", ")}` : ""}</span>
            </span>
            {i.due && <span className={"muted when" + (late ? " to-late" : "")}>{shortDay(i.due)}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * Teamoverzicht (V3) bovenaan de teampagina: alleen gedeelde borden, met de rechten van wie kijkt. Geen gebruik per
 * persoon, alleen open werk; wat niet gedeeld is, telt nergens mee.
 */
export function TeamOverviewView({ data, now }: { data: TeamOverview; now: Date }) {
  const open = data.boards.reduce((n, b) => n + b.open, 0);
  const late = data.boards.reduce((n, b) => n + b.late, 0);
  if (!data.boards.length) {
    return (
      <section className="section team-ov">
        <div className="empty-state">{t("teamOverzicht.leeg")}</div>
      </section>
    );
  }
  return (
    <section className="section team-ov" aria-label={t("teamOverzicht.titel")}>
      <div className="mw-strip" role="list" aria-label={t("teamOverzicht.titel")}>
        <span role="listitem" className="mw-stat"><ListTodo aria-hidden /> <strong>{open}</strong> {t("teamOverzicht.open")}</span>
        <span role="listitem" className={"mw-stat" + (late ? " late" : "")}><AlertCircle aria-hidden /> <strong>{late}</strong> {t("teamOverzicht.teLaat")}</span>
        <span role="listitem" className="mw-stat"><CalendarClock aria-hidden /> <strong>{data.weekCount}</strong> {t("teamOverzicht.dezeWeek")}</span>
        <span role="listitem" className="mw-stat"><Kanban aria-hidden /> <strong>{data.boards.length}</strong> {data.boards.length === 1 ? t("teamOverzicht.bord") : t("teamOverzicht.borden")}</span>
      </div>
      <p className="muted small-note">{t("teamOverzicht.uitleg")}</p>

      <div className="team-ov-grid">
        <section className="widget">
          <header className="widget-head"><h2><Kanban aria-hidden /> {t("teamOverzicht.bordenTitel")}</h2></header>
          <ul className="widget-list">
            {data.boards.map((b) => (
              <li key={b.id}>
                <Link href={`/p/${b.id}`}>
                  <span className="grow">
                    {b.title} {b.shared && <Share2 className="inline-icon muted" aria-label={t("teamOverzicht.gedeeldBord")} />}
                    <span className="muted sub">
                      {t("teamOverzicht.bordRegel", { open: b.open, klaar: b.done })}
                      {b.late > 0 && <> · <span className="to-late">{t("teamOverzicht.bordTeLaat", { n: b.late })}</span></>}
                    </span>
                  </span>
                  <span className="team-ov-bar" aria-hidden><span style={{ width: `${b.done}%` }} /></span>
                </Link>
              </li>
            ))}
          </ul>
          {data.notCounted > 0 && <p className="widget-empty">{t("teamOverzicht.nietGeteld", { n: data.notCounted })}</p>}
        </section>

        <section className="widget">
          <header className="widget-head"><h2><Users aria-hidden /> {t("teamOverzicht.werkTitel")}</h2></header>
          {data.workload.length ? (
            <table className="team-ov-load">
              <thead><tr><th>{t("teamOverzicht.wie")}</th><th>{t("teamOverzicht.open")}</th><th>{t("teamOverzicht.teLaat")}</th><th>{t("teamOverzicht.dezeWeek")}</th></tr></thead>
              <tbody>
                {data.workload.map((r) => (
                  <tr key={r.id}><td>{r.name}</td><td>{r.open}</td><td className={r.late ? "to-late" : undefined}>{r.late}</td><td>{r.week}</td></tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="widget-empty">{t("teamOverzicht.werkLeeg")}</p>
          )}
        </section>

        <section className="widget">
          <header className="widget-head"><h2><AlertCircle aria-hidden /> {t("teamOverzicht.teLaatTitel")}</h2></header>
          {data.overdue.length ? <ItemList items={data.overdue} late /> : <p className="widget-empty">{t("teamOverzicht.teLaatLeeg")}</p>}
        </section>

        <section className="widget">
          <header className="widget-head"><h2><CalendarClock aria-hidden /> {t("teamOverzicht.dezeWeekTitel")}</h2></header>
          {data.week.length ? <ItemList items={data.week} /> : <p className="widget-empty">{t("teamOverzicht.dezeWeekLeeg")}</p>}
        </section>

        <section className="widget">
          <header className="widget-head"><h2><MessageSquare aria-hidden /> {t("teamOverzicht.updates")}</h2></header>
          {data.updates.length ? (
            <ul className="widget-list ov-updates">
              {data.updates.map((u) => (
                <li key={u.id}>
                  <Link href={itemHref(u.rowId)} scroll={false}>
                    <span className="grow">
                      <span className="ov-update-head"><b>{u.automation ? t("overzicht.automatisering", { naam: u.automation }) : u.authorName}</b> <span className="muted">{u.reply ? t("overzicht.antwoordOp") : t("overzicht.op")}</span> {u.rowTitle}</span>
                      {u.excerpt && <span className="muted sub ov-update-body">{u.excerpt}</span>}
                    </span>
                    <span className="muted when">{ago(new Date(u.at), now)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="widget-empty">{t("teamOverzicht.updatesLeeg")}</p>
          )}
        </section>
      </div>
    </section>
  );
}
