import { WorkspaceLink } from "@/components/Preload";
import { Archive, BookOpen, Download, Kanban, ListChecks, LogOut, Plus, SlidersHorizontal, Star, Trash2, Users, UsersRound, Timer, NotebookText, Inbox } from "lucide-react";
import { logout } from "@/app/actions";
import { LiveTitle } from "@/lib/live-titles";
import { MobileNav } from "./MobileNav";
import { NotificationBell } from "./NotificationBell";
import { InboxCount } from "./InboxCount";
import { FeedbackButton } from "./FeedbackButton";
import { feedbackEnabled } from "@/lib/feedback";
import type { SessionUser } from "@/lib/session";
import { LEEG_GEBRUIK, zijbalkGebruik } from "@/lib/zijbalk-gebruik";
import { getSidebar } from "@/lib/access";
import { unreadCountCached } from "@/lib/notifications";
import { gedeeldeNotitieHref } from "@/lib/gedeeld";
import { lijstenMetMij } from "@/lib/lijst-delen";
import { can } from "@/lib/permissions";
import { AvatarFace } from "./Avatar";
import { NavLink } from "./NavLink";
import { NotitiesNaam } from "./NotitiesNaam";
import { FocusNav } from "./focus/FocusNav";
import { PageTree } from "./PageTree";
import { BoardNav } from "./BoardNav";
import { boardNavFromSidebar, teamBoom } from "@/lib/board-nav-model";
import { cookies } from "next/headers";
import { labVoor } from "@/lib/labs";
import { ZIJBALK_COOKIE } from "@/lib/zijbalk-stand";
import { ActiefInBeeld } from "./ActiefInBeeld";
import { GedeeldRegel, NotitiesRegel, TeamNav, type TeamSectie } from "./TeamNav";
import { TeamNaam } from "./TeamNaam";
import { SearchButton } from "./CommandPalette";
import { HomebaseMark } from "./Logo";
import { SubmitButton } from "@/components/SubmitButton";
import { NewPageButton } from "@/components/NewPageButton";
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

export async function Sidebar({ user }: { user: SessionUser }) {
  const [data, unread, perTeam, jar] = await Promise.all([
    getSidebar(user),
    unreadCountCached(user),
    labVoor(user, "zijbalk-per-team").catch(() => false),
    cookies(),
  ]);
  const stand = jar.get(ZIJBALK_COOKIE)?.value ?? "";
  // Een hele lijst van een collega is hier één regel. Per team ingedeeld staan ze alleen in Notities.
  const lijsten = perTeam ? [] : await lijstenMetMij(user).catch(() => []);
  const favoriteIds = data.favorites.map((f) => f.id);
  // Gedeelde pagina's die geen bord zijn; gedeelde borden staan op Borden.
  const sharedPages = data.sharedWithMe.filter((p) => !p.board && !p.dashboard);
  const sectie = (s: (typeof data.teamSpaces)[number], name = s.space.name): TeamSectie => ({
    id: s.space.id,
    name,
    icon: s.space.icon,
    canEdit: can.edit(s.level),
    canManage: can.manage(s.level),
    items: teamBoom(s.pages),
  });
  const teams = perTeam ? data.teamSpaces.map((s) => sectie(s)) : [];
  const prive = perTeam && data.privateSpace ? { ...sectie(data.privateSpace, "Privé"), icon: null } : null;
  const gebruik = perTeam ? await zijbalkGebruik(user.id, teams.map((s) => s.id)).catch(() => LEEG_GEBRUIK) : LEEG_GEBRUIK;
  // Per team staan favorieten bovenaan in hun eigen team. Hier blijft over wat in geen team staat (een los item of iets
  // wat met je gedeeld is), anders zou alles er dubbel staan.
  const inTeam = new Set([...teams, ...(prive ? [prive] : [])].flatMap((s) => s.items.map((i) => i.id)));
  const favorieten = data.favorites.filter((f) => !inTeam.has(f.id));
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
        {perTeam ? (
          <NavLink href="/borden">
            <Kanban className="icon" aria-hidden /> <span>{t("borden.titel")}</span>
          </NavLink>
        ) : (
          <BoardNav groups={boardNavFromSidebar(data)} stand={stand} />
        )}
        {perTeam ? (
          <>
            <NotitiesRegel>
              <NotebookText className="icon" aria-hidden /> <NotitiesNaam />
            </NotitiesRegel>
            <GedeeldRegel items={data.sharedWithMe.filter((p) => !p.note && !p.archived)} stand={stand} />
          </>
        ) : (
          <NavLink href="/notities">
            <NotebookText className="icon" aria-hidden /> <NotitiesNaam />
          </NavLink>
        )}
        <NavLink href="/inbox">
          <Inbox className="icon" aria-hidden /> {t("inbox.titel")}
          <InboxCount initial={unread} />
        </NavLink>
        <FocusNav />
        <NavLink href="/uren">
          <Timer className="icon" aria-hidden /> Uren
        </NavLink>
      </div>

      {favorieten.length > 0 && (
        <section className="side-section">
          <h4>Favorieten</h4>
          {favorieten.map((p) => (
            <NavLink key={p.id} href={`/p/${p.id}`}>
              <Star className="icon" aria-hidden /> <span><LiveTitle id={p.id} initial={p.title} /></span>
            </NavLink>
          ))}
        </section>
      )}

      {perTeam && (
        <TeamNav
          teams={teams}
          prive={prive}
          favoriteIds={favoriteIds}
          stand={stand}
          gebruik={gebruik}
          noteer={!user.viewedBy}
        />
      )}

      {!perTeam && data.privateSpace && (
        <section className="side-section">
          <h4>
            Privé
            <NewPageButton spaceId={data.privateSpace.space.id} className="add-btn" aria-label="Nieuwe privé-pagina" title="Nieuwe pagina"><Plus aria-hidden /></NewPageButton>
          </h4>
          <PageTree items={withoutBoards(data.privateSpace.pages)} spaceId={data.privateSpace.space.id} canAdd favoriteIds={favoriteIds} stand={stand} />
        </section>
      )}

      {!perTeam && data.teamSpaces.map(({ space, level, pages }) => (
        <section className="side-section" key={space.id}>
          <h4>
            {/* V3: de naam opent het teamoverzicht. */}
            <TeamNaam id={space.id} name={space.name} icon={space.icon} />
            <span className="side-section-tools">
              <WorkspaceLink href={`/ruimte/${space.id}`} className="add-btn" aria-label={`Teamoverzicht en leden van ${space.name}`} title="Teamoverzicht en leden"><Users aria-hidden /></WorkspaceLink>
              {can.edit(level) && (
                <NewPageButton spaceId={space.id} className="add-btn" aria-label={`Nieuwe pagina in ${space.name}`} title="Nieuwe pagina"><Plus aria-hidden /></NewPageButton>
              )}
            </span>
          </h4>
          <PageTree items={withoutBoards(pages)} spaceId={space.id} canAdd={can.edit(level)} canManage={can.manage(level)} favoriteIds={favoriteIds} stand={stand} />
        </section>
      ))}

      {/* Teams maken doet een beheerder (besluit 21). */}
      {user.isAdmin && (
        <div className="side-group">
          <NavLink href="/ruimte/nieuw" className="muted-link"><UsersRound className="icon" aria-hidden /> <span>{t("zijbalk.nieuwTeam")}</span></NavLink>
        </div>
      )}

      {!perTeam && sharedPages.length + lijsten.length > 0 && (
        <section className="side-section">
          <h4>Gedeeld met mij</h4>
          {lijsten.map((l) => (
            <NavLink key={l.key} href={`/notities?lijst=${encodeURIComponent(l.key)}`}>
              <NotebookText className="icon" aria-hidden /> <span title={t("lijstDelen.regel", { lijst: l.name, naam: l.owner.name })}>{l.name}</span>
            </NavLink>
          ))}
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
      <ActiefInBeeld />
    </nav>
  );
  return (
    <>
      <MobileNav initialUnread={unread} />
      {sidebar}
    </>
  );
}
