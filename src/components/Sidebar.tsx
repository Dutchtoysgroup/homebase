import { WorkspaceLink } from "@/components/Preload";
import { Archive, BookOpen, Download, ListChecks, LogOut, Plus, SlidersHorizontal, Star, Trash2, Users, UsersRound, Timer, NotebookText, Inbox } from "lucide-react";
import { logout, newPage } from "@/app/actions";
import { LiveTitle } from "@/lib/live-titles";
import { MobileNav } from "./MobileNav";
import { NotificationBell } from "./NotificationBell";
import { InboxCount } from "./InboxCount";
import { FeedbackButton } from "./FeedbackButton";
import { feedbackEnabled } from "@/lib/feedback";
import type { CurrentUser } from "@/lib/access";
import { getSidebar } from "@/lib/access";
import { unreadCountCached } from "@/lib/notifications";
import { gedeeldeNotitieHref } from "@/lib/gedeeld";
import { can } from "@/lib/permissions";
import { AvatarFace } from "./Avatar";
import { NavLink } from "./NavLink";
import { FocusNav } from "./focus/FocusNav";
import { PageTree } from "./PageTree";
import { BoardNav } from "./BoardNav";
import { boardNavFromSidebar } from "@/lib/board-nav-model";
import { SearchButton } from "./CommandPalette";
import { HomebaseMark } from "./Logo";
import { SubmitButton } from "@/components/SubmitButton";
import { t } from "@/lib/teksten";

export function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/**
 * Borden en dashboards staan niet in de paginaboom maar op hun eigen plek (Borden, 4.10). Een bord op een pagina blijft gewoon op die
 * pagina staan. Wat onder een bord hangt (zelden), schuift op naar de pagina erboven.
 */
function withoutBoards<T extends { id: string; parentId: string | null; board?: boolean; dashboard?: boolean }>(items: T[]): T[] {
  const onBoards = (p: T) => p.board || p.dashboard;
  const boards = new Map(items.filter(onBoards).map((p) => [p.id, p.parentId]));
  if (!boards.size) return items;
  const up = (id: string | null): string | null => (id && boards.has(id) ? up(boards.get(id) ?? null) : id);
  return items.filter((p) => !onBoards(p)).map((p) => (p.parentId && boards.has(p.parentId) ? { ...p, parentId: up(p.parentId) } : p));
}

export async function Sidebar({ user }: { user: CurrentUser }) {
  const [data, unread] = await Promise.all([getSidebar(user), unreadCountCached(user)]);
  const favoriteIds = data.favorites.map((f) => f.id);
  // Gedeelde pagina's die geen bord zijn; gedeelde borden staan op Borden.
  const sharedPages = data.sharedWithMe.filter((p) => !p.board && !p.dashboard);
  const boardGroups = boardNavFromSidebar(data);
  const sidebar = (
    <nav className="sidebar" aria-label="Werkplek">
      <div className="brand-row">
        <WorkspaceLink href="/mijn-werk" className="brand" aria-label={t("navigatie.home")}>
          <HomebaseMark size={26} title="" />
          <span>Homebase</span>
        </WorkspaceLink>
        <NotificationBell initialUnread={unread} />
      </div>

      <div className="side-group">
        <SearchButton />
        {/* Volgorde (1.50): van het grote geheel naar je eigen werk, dan wat binnenkomt, dan je tijd. */}
        <NavLink href="/mijn-werk">
          <ListChecks className="icon" aria-hidden /> Mijn werk
        </NavLink>
        <BoardNav groups={boardGroups} />
        <NavLink href="/notities">
          <NotebookText className="icon" aria-hidden /> Notities &amp; taken
        </NavLink>
        <NavLink href="/inbox">
          <Inbox className="icon" aria-hidden /> {t("inbox.titel")}
          <InboxCount initial={unread} />
        </NavLink>
        <FocusNav />
        <NavLink href="/uren">
          <Timer className="icon" aria-hidden /> Uren
        </NavLink>
      </div>

      {data.favorites.length > 0 && (
        <section className="side-section">
          <h4>Favorieten</h4>
          {data.favorites.map((p) => (
            <NavLink key={p.id} href={`/p/${p.id}`}>
              <Star className="icon" aria-hidden /> <span><LiveTitle id={p.id} initial={p.title} /></span>
            </NavLink>
          ))}
        </section>
      )}

      {data.privateSpace && (
        <section className="side-section">
          <h4>
            Privé
            <form action={newPage}>
              <input type="hidden" name="spaceId" value={data.privateSpace.space.id} />
              <SubmitButton className="add-btn" aria-label="Nieuwe privé-pagina" title="Nieuwe pagina"><Plus aria-hidden /></SubmitButton>
            </form>
          </h4>
          <PageTree items={withoutBoards(data.privateSpace.pages)} canAdd favoriteIds={favoriteIds} />
        </section>
      )}

      {data.teamSpaces.map(({ space, level, pages }) => (
        <section className="side-section" key={space.id}>
          <h4>
            {/* V3: de naam opent het teamoverzicht. */}
            <WorkspaceLink href={`/ruimte/${space.id}`} className="side-section-name" title={t("teamOverzicht.titel")}>{space.icon && <span className="side-section-icon" aria-hidden>{space.icon}</span>}{space.name}</WorkspaceLink>
            <span className="side-section-tools">
              <WorkspaceLink href={`/ruimte/${space.id}`} className="add-btn" aria-label={`Teamoverzicht en leden van ${space.name}`} title="Teamoverzicht en leden"><Users aria-hidden /></WorkspaceLink>
              {can.edit(level) && (
                <form action={newPage}>
                  <input type="hidden" name="spaceId" value={space.id} />
                  <SubmitButton className="add-btn" aria-label={`Nieuwe pagina in ${space.name}`} title="Nieuwe pagina"><Plus aria-hidden /></SubmitButton>
                </form>
              )}
            </span>
          </h4>
          <PageTree items={withoutBoards(pages)} canAdd={can.edit(level)} canManage={can.manage(level)} favoriteIds={favoriteIds} />
        </section>
      ))}

      <div className="side-group">
        <NavLink href="/ruimte/nieuw" className="muted-link"><UsersRound className="icon" aria-hidden /> <span>Nieuw team</span></NavLink>
      </div>

      {sharedPages.length > 0 && (
        <section className="side-section">
          <h4>Gedeeld met mij</h4>
          {sharedPages.map((p) => (
            // Een gedeelde notitie of to-do opent in Notities & taken (als pagina kan daar via ⋯).
            <NavLink key={p.id} href={p.note ? gedeeldeNotitieHref(p.id) : `/p/${p.id}`}>
              <Users className="icon" aria-hidden /> <span><LiveTitle id={p.id} initial={p.title} /></span>
            </NavLink>
          ))}
        </section>
      )}

      <div className="side-foot">
        <NavLink href="/archief"><Archive className="icon" aria-hidden /> {t("archief.titel")}</NavLink>
        <NavLink href="/prullenbak"><Trash2 className="icon" aria-hidden /> Prullenbak</NavLink>
        <span className="web-only"><NavLink href="/download"><Download className="icon" aria-hidden /> App downloaden</NavLink></span>
        <NavLink href="/gids"><BookOpen className="icon" aria-hidden /> {t("gids.titel")}</NavLink>
        <NavLink href="/instellingen"><SlidersHorizontal className="icon" aria-hidden /> Instellingen</NavLink>
        <FeedbackButton enabled={feedbackEnabled()} />
        <div className="who">
          <span className="avatar" aria-hidden><AvatarFace userId={user.id}>{initials(user.name)}</AvatarFace></span>
          <span className="who-name" title={user.email}>{user.name}</span>
          <form action={logout}>
            <SubmitButton className="logout" aria-label="Uitloggen" title="Uitloggen"><LogOut aria-hidden /></SubmitButton>
          </form>
        </div>
      </div>
    </nav>
  );
  return (
    <>
      <MobileNav initialUnread={unread} />
      {sidebar}
    </>
  );
}
