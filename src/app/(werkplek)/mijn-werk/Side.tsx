import { WorkspaceLink } from "@/components/Preload";
import { ItemLink } from "@/components/ItemPanel";
import { ArrowRight, Clock, FileText, Kanban, MessageSquare, Plus, Star, Table2, UsersRound } from "lucide-react";
import { t } from "@/lib/teksten";
import { TeamKiezer, type TeamKeuze } from "@/components/TeamKiezer";
import type { getSidebar, recentPages } from "@/lib/access";
import type { myRecentUpdates } from "@/lib/work";

type Sidebar = Awaited<ReturnType<typeof getSidebar>>;
type Recent = Awaited<ReturnType<typeof recentPages>>;
type Updates = Awaited<ReturnType<typeof myRecentUpdates>>;

export function ago(date: Date, now: Date) {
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

/**
 * De rechterkolom van Mijn werk (V4, sinds 1.53 het enige startscherm): updates op jouw werk, waar je mee bezig was,
 * je favorieten en je teams. Focus en Uren staan hier bewust niet: die blijven op hun eigen scherm.
 */
export function MyWorkSide({ sidebar, recent, updates, now, keuze, beheerder }: { sidebar: Sidebar; recent: Recent; updates: Updates; now: Date; keuze: TeamKeuze | null; beheerder: boolean }) {
  return (
    <aside className="mw-side" aria-label={t("mijnWerk.zijkolom")}>
      <section className="widget">
        <header className="widget-head">
          <h2><MessageSquare aria-hidden /> {t("overzicht.updates")}</h2>
          <WorkspaceLink href="/inbox" className="btn ghost small">{t("overzicht.naarInbox")} <ArrowRight aria-hidden /></WorkspaceLink>
        </header>
        {updates.length ? (
          <ul className="widget-list ov-updates">
            {updates.map((u) => (
              <li key={u.id}>
                <ItemLink id={u.rowId} updates>
                  <span className="grow">
                    <span className="ov-update-head">
                      <b>{u.automation ? t("overzicht.automatisering", { naam: u.automation }) : u.authorName}</b> <span className="muted">{u.reply ? t("overzicht.antwoordOp") : t("overzicht.op")}</span> {u.rowTitle}
                    </span>
                    {u.excerpt && <span className="muted sub ov-update-body">{u.excerpt}</span>}
                  </span>
                  <span className="muted when">{ago(new Date(u.at), now)}</span>
                </ItemLink>
              </li>
            ))}
          </ul>
        ) : (
          <p className="widget-empty">{t("overzicht.updatesLeeg")}</p>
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
                <WorkspaceLink editor={p.kind !== "database"} href={`/p/${p.id}`}>
                  {p.icon ? <span className="page-emoji" aria-hidden>{p.icon}</span> : p.board ? <Kanban className="icon" aria-hidden /> : p.kind === "database" ? <Table2 className="icon" aria-hidden /> : <FileText className="icon" aria-hidden />}
                  <span className="grow">{p.title || t("item.naamloos")}<span className="muted sub">{p.spaceName}</span></span>
                  <span className="muted when" title={p.editor ? t("overzicht.door", { naam: p.editor }) : undefined}>{ago(p.updatedAt, now)}</span>
                </WorkspaceLink>
              </li>
            ))}
          </ul>
        ) : (
          <p className="widget-empty">{t("overzicht.recentLeeg")}</p>
        )}
      </section>

      {sidebar.favorites.length > 0 && (
        <section className="widget">
          <header className="widget-head">
            <h2><Star aria-hidden /> {t("overzicht.favorieten")}</h2>
          </header>
          <ul className="widget-list">
            {sidebar.favorites.map((p) => (
              <li key={p.id}>
                <WorkspaceLink href={`/p/${p.id}`}>
                  {p.icon ? <span className="page-emoji" aria-hidden>{p.icon}</span> : <FileText className="icon" aria-hidden />}
                  <span className="grow">{p.title || t("item.naamloos")}</span>
                </WorkspaceLink>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="widget">
        <header className="widget-head">
          <h2><UsersRound aria-hidden /> {t("overzicht.ruimtes")}</h2>
          {beheerder && <WorkspaceLink href="/ruimte/nieuw" className="btn ghost small"><Plus aria-hidden /> {t("overzicht.nieuw")}</WorkspaceLink>}
        </header>
        {sidebar.teamSpaces.length ? (
          <ul className="widget-list">
            {sidebar.teamSpaces.map((s) => (
              <li key={s.space.id}>
                <WorkspaceLink href={`/ruimte/${s.space.id}`}>
                  {s.space.icon ? <span className="page-emoji" aria-hidden>{s.space.icon}</span> : <UsersRound className="icon" aria-hidden />}
                  <span className="grow">{s.space.name}</span>
                </WorkspaceLink>
              </li>
            ))}
          </ul>
        ) : (
          <div className="widget-empty">{keuze ? <TeamKiezer keuze={keuze} /> : t("teamVerzoek.hiernaast")}</div>
        )}
      </section>
    </aside>
  );
}
