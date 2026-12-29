import { Suspense } from "react";
import { WorkspaceLink } from "@/components/Preload";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { AccessError, breadcrumbPages, childPages, getPageAccessCached, getSidebar, getUserCached, pageSharePreview } from "@/lib/access";
import { can, LEVEL_LABELS } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { newDatabase, newPageFromTemplate } from "@/app/actions";
import { RestorePageButton } from "@/components/PageUndo";
import { Subpaginas } from "@/components/Subpaginas";
import { PaginaMenu } from "@/components/PaginaMenu";
import { ShareMenu } from "@/components/ShareMenu";
import { t } from "@/lib/teksten";
import { LazyBoardView as BoardView, LazyDatabaseView as DatabaseView, LazyRowProperties as RowProperties } from "@/components/database/Lazy";
import { packBoard, packRelated } from "@/lib/board-transfer";
import { getDatabaseForView, getRowContext } from "@/lib/databases";
import { subtasksForPage } from "@/lib/notes";
import { isBoard as isBoardSchema } from "@/lib/board-model";
import { DB_TEMPLATES, DB_TEMPLATE_LABELS } from "@/lib/db-templates";
import { PAGE_TEMPLATES, PAGE_TEMPLATE_LABELS } from "@/lib/page-templates";
import { labVoor } from "@/lib/labs";
import { fillTemplate, pendingTemplate } from "@/lib/api/content";
import { TitleEditor } from "@/components/TitleEditor";
import { IconPicker } from "@/components/IconPicker";
import { PaginaEditor } from "@/components/editor/PaginaEditor";
import { FavoriteButton } from "@/components/PageToggles";
import { LiveTitle } from "@/lib/live-titles";
import { loadDocWithMeta } from "@/lib/docs";
import { ChevronRight, Eye, FilePlus2, Kanban, LayoutTemplate, Trash2 } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { NewPageButton } from "@/components/NewPageButton";
import { BoardMaterials, Comments } from "@/components/Comments";
import { PageOpened } from "@/components/PageOpened";
import { OpenItemPlek } from "@/components/open-plek";
import { LazyTodoSubtasks as TodoSubtasks } from "@/components/database/Lazy";
import { VersionHistory } from "@/components/VersionHistory";
import { FollowButton } from "@/components/FollowButton";
import { DashboardToggle } from "@/components/DashboardToggle";
import { dashboardOf } from "@/lib/dashboard-model";
import { teamSjabloonVan } from "@/lib/team-sjabloon-model";
import { magTeamSjabloonWeg, teamSjablonen } from "@/lib/team-sjablonen";
import { TeamSjabloonBanner } from "@/components/TeamSjabloon";
import { SaveAsTemplate } from "@/components/SaveAsTemplate";
import { LogTime } from "@/components/TimeControls";
import { Backlinks } from "@/components/Backlinks";
import { ExportMenu } from "@/components/ExportMenu";
import { boardFollowLevel, isFollowing } from "@/lib/follows";
import { boardOwnerInfo } from "@/lib/board-owner";
import { getBoardChecklist } from "@/lib/board-checklist";
import { rowArchiveInfo } from "@/lib/archive";
import { ArchivedBanner } from "@/components/ArchivedBanner";

/** Tabtitel = paginatitel. Gebruikt dezelfde (gecachte) rechtencontrole als de pagina zelf, dus geen extra query's. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { title: t("pagina.nietGevonden") };
  try {
    const { page } = await getPageAccessCached(await requireUser(), id);
    return { title: page.title || t("item.naamloos") };
  } catch {
    return { title: t("pagina.geenToegang") };
  }
}

export default async function PageView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const user = await requireUser();

  let access;
  try {
    access = await getPageAccessCached(user, id);
  } catch (e) {
    if (e instanceof AccessError) {
      return (
        <div className="page">
          <h1 className="title-input">{t("pagina.geenToegang")}</h1>
          <p className="muted">{e.message} {t("pagina.vraagToegang")}</p>
        </div>
      );
    }
    throw e;
  }
  const { page, space, level } = access;
  const editable = can.edit(level) && !page.deletedAt;
  const manageable = can.manage(level);

  const isDatabase = page.kind === "database";
  const isRow = page.kind === "row";
  const isDashboard = page.kind === "page" && Boolean(dashboardOf(page.content));
  const teamSjabloon = page.kind === "page" && space.kind === "team" ? teamSjabloonVan(page.content) : null;
  const canToggleDashboard = editable && page.kind === "page" && !teamSjabloon;
  const boardPage = isDatabase && isBoardSchema(page.dbSchema);
  const canManageBoard = manageable || (page.ownerId ?? page.createdBy) === user.id;
  // Sjabloonpagina die nog niet gevuld is (normaal gebeurt dat al bij aanmaken): nu op de server vullen, vóór het
  // laden van het document. Dan hangt het niet af van hoe lang de browser de pagina open houdt.
  if (editable && !isDatabase && pendingTemplate(page.content)) {
    await fillTemplate(user, page.id).catch((e) => console.error("Sjabloonpagina vullen mislukt", page.id, e));
  }
  const [docMeta, children, share, sidebar, owner, database, rowCtx, me, following, ownerInfo, followLevel, checklist, subtasks, visibleAncestors, archiveInfo] = await Promise.all([
    isDatabase ? Promise.resolve(null) : loadDocWithMeta(user, page.id, canToggleDashboard && !isDashboard),
    childPages(page.id),
    pageSharePreview(access),
    getSidebar(user),
    space.kind === "private" && space.ownerId && space.ownerId !== user.id
      ? db.query.users.findFirst({ where: eq(users.id, space.ownerId), columns: { name: true } })
      : Promise.resolve(null),
    isDatabase ? getDatabaseForView(user, page.id) : Promise.resolve(null),
    isRow ? getRowContext(user, page.id) : Promise.resolve(null),
    getUserCached(user.id),
    isDatabase || page.deletedAt ? Promise.resolve(false) : isFollowing(user.id, page.id),
    boardPage && !page.deletedAt ? boardOwnerInfo(user, page.id).catch(() => null) : Promise.resolve(null),
    boardPage && !page.deletedAt ? boardFollowLevel(user.id, page.id) : Promise.resolve("mentions" as const),
    boardPage && !page.deletedAt && canManageBoard ? getBoardChecklist(user, page.id).catch(() => null) : Promise.resolve(null),
    isRow ? subtasksForPage(user, access).catch(() => null) : Promise.resolve(null),
    breadcrumbPages(user, access),
    isRow && !page.deletedAt ? rowArchiveInfo(page.id).catch(() => null) : Promise.resolve(null),
  ]);
  const dbData = database?.data;
  const docState = docMeta?.doc ?? null;
  const fav = !page.deletedAt && sidebar.favorites.some((f) => f.id === page.id);
  const inTeam = space.kind === "team" && sidebar.teamSpaces.some((s) => s.space.id === space.id);
  const isBoard = Boolean(dbData?.schema.board);
  // Knoppen voor subpagina, sjabloon, bord en database alleen op een lege pagina: staat er al iets, dan heeft de
  // pagina een doel (subpagina's kunnen dan nog via de zijbalk of / in de tekst).
  const isEmptyPage = !isDatabase && !isRow && !teamSjabloon && !docMeta?.hasText && children.length === 0;
  const labSjablonen = page.kind === "page" && (await labVoor(user, "sjablonen").catch(() => false));
  const metSjablonen = isEmptyPage && labSjablonen;
  const eigenSjablonen = metSjablonen && editable ? await teamSjablonen(user).catch(() => []) : [];
  // Standaard over de hele breedte. Met de instelling "Smallere pagina's" de leesbreedte (databases iets breder), behalve
  // pagina's die zelf op volle breedte staan.
  const widthClass = !me?.narrowPages || page.fullWidth ? " page-full" : isDatabase ? " page-wide" : "";

  // Dashboard (1.59): de knop staat op een pagina die al dashboard is, of die borden toont (een kalender, werkblok,
  // grafiek of bord erop). Een lege of gewone tekstpagina krijgt hem niet.
  const showDashboardToggle = canToggleDashboard && (isDashboard || Boolean(docMeta?.hasBoards));

  const spaceLabel = space.kind === "private" ? (space.ownerId === user.id ? "Privé" : `Privé van ${owner?.name ?? "collega"}`) : space.name;

  return (
    <>
      <header className="topbar">
        <nav className="crumbs" aria-label="Kruimelpad">
          {/* Alleen een link als je in dit team zit; een los gedeelde pagina laat alleen de naam zien (NAV-12). */}
          {inTeam ? <WorkspaceLink href={`/ruimte/${space.id}`}>{spaceLabel}</WorkspaceLink> : <span className="root">{spaceLabel}</span>}
          {visibleAncestors.map((a) => (
            <span key={a.id}>
              <ChevronRight className="sep" aria-hidden />
              {a.visible ? <WorkspaceLink href={`/p/${a.id}`}>{a.title || t("item.naamloos")}</WorkspaceLink> : <span className="root" title={t("pagina.geenToegang")}>…</span>}
            </span>
          ))}
          <span>
            <ChevronRight className="sep" aria-hidden />
            <span className="here" aria-current="page"><LiveTitle id={page.id} initial={page.title} /></span>
          </span>
        </nav>
        <span className="spacer" />
        {/* Alleen tonen als je minder mag dan bewerken (lezen of reageren). */}
        {!editable && (
          <span className="tag neutral" title="Jouw rechten op deze pagina">
            <Eye aria-hidden />
            {LEVEL_LABELS[level]}
          </span>
        )}
        {showDashboardToggle && <DashboardToggle key={`d-${page.id}`} pageId={page.id} initial={isDashboard} />}
        {!isDatabase && !page.deletedAt && <FollowButton key={`fo-${page.id}`} pageId={page.id} initial={following} />}
        {!isDatabase && <VersionHistory key={`h-${page.id}`} pageId={page.id} />}
        <ExportMenu key={`e-${page.id}`} pageId={page.id} hasChildren={children.length > 0} isDatabase={isDatabase} />
        {!page.deletedAt && !isBoard && <FavoriteButton key={`f-${page.id}`} pageId={page.id} initial={!!fav} />}
        {/* Op een telefoon staat delen in het menu ernaast. Een bord heeft beide in zijn eigen titelregel. */}
        {!page.deletedAt && !isBoard && manageable && <ShareMenu key={`s-${page.id}`} pageId={page.id} initialCount={share?.count ?? 0} className="btn ghost pagina-delen" />}
        {!page.deletedAt && !isBoard && (
          <PaginaMenu
            key={`m-${page.id}`}
            page={{ id: page.id, title: page.title, kind: page.kind, parentId: page.parentId }}
            rechten={{ canEdit: editable, canManage: manageable, isFavorite: !!fav }}
            gedeeld={share?.count ?? 0}
            sjabloon={labSjablonen && !teamSjabloon}
          />
        )}
      </header>

      <article className={"page" + widthClass + (isBoard ? " page-board" : "")}>
        {page.deletedAt && (
          <div className="banner admin" role="status">
            <Trash2 aria-hidden />
            Deze pagina staat in de prullenbak.
            {manageable && (
              <RestorePageButton pageId={page.id} title={page.title} className="btn" style={{ marginLeft: "auto" }}>{t("ongedaan2.pagina.terugzetten")}</RestorePageButton>
            )}
          </div>
        )}

        {archiveInfo && page.parentId && <ArchivedBanner rowId={page.id} boardId={page.parentId} info={archiveInfo} canRestore={editable} />}

        {teamSjabloon && !page.deletedAt && (
          <TeamSjabloonBanner id={page.id} naam={page.title} team={space.name} kenmerk={teamSjabloon} magAanpassen={editable} magWeg={magTeamSjabloonWeg(user, access)} />
        )}

        {/* Een bord heeft zijn eigen titelregel (BoardHeader), zonder emoji. */}
        {!isRow && !isBoard && <IconPicker key={`icon-${page.id}`} pageId={page.id} initial={page.icon} editable={editable} />}
        {!isBoard && <TitleEditor pageId={page.id} initial={page.title} editable={editable} />}

        {rowCtx && (
          <RowProperties
            rowId={page.id}
            databaseId={rowCtx.databaseId}
            schema={rowCtx.schema}
            props={rowCtx.props}
            people={rowCtx.people}
            readOnly={rowCtx.readOnly}
            related={packRelated(rowCtx.related)}
            time={rowCtx.time}
            canCreateOptions={rowCtx.canCreateOptions}
            editable={editable}
          />
        )}
        {subtasks && <TodoSubtasks key={`s-${page.id}`} parentId={page.id} initial={subtasks} />}

        {isDatabase && !isBoard && !page.deletedAt && <BoardMaterials key={page.id} pageId={page.id} />}
        {dbData?.schema.board ? (
          <BoardView
            key={page.id}
            databaseId={page.id}
            initial={packBoard(dbData)}
            initialTable={database?.table}
            materials={!page.deletedAt && <BoardMaterials key={page.id} pageId={page.id} />}
            me={user.id}
            header={{
              boardId: page.id,
              title: page.title,
              editable,
              favorite: !!fav,
              owner: ownerInfo,
              checklist,
              follow: followLevel,
              share,
            }}
          />
        ) : dbData ? (
          <DatabaseView key={page.id} databaseId={page.id} initial={packBoard(dbData)} me={user.id} />
        ) : (
          <PaginaEditor
            key={page.id}
            pageId={page.id}
            initialState={docState}
            initialUpdatedAt={page.updatedAt.toISOString()}
            editable={editable}
            userName={user.name}
            userId={user.id}
            legePagina={isEmptyPage && editable && metSjablonen ? { titel: page.title, icoon: page.icon, plek: [...visibleAncestors.filter((a) => a.visible).map((a) => a.title).reverse(), ...(space.kind === "team" ? [space.name] : [])], spaceId: space.id, eigen: eigenSjablonen } : undefined}
          />
        )}

        {/* Onder de tekst: in beeld zodra de editor staat, zodat er niets verspringt (PB-1, globals.css). */}
        <div className="na-editor">
          <Suspense fallback={null}><Backlinks key={page.id} user={user} pageId={page.id} /></Suspense>
          {!isDatabase && <Comments key={`c-${page.id}`} pageId={page.id} variant={isRow ? "item" : "page"} />}
          {!page.deletedAt && <PageOpened pageId={page.id} />}
          {!page.deletedAt && rowCtx?.schema.board && <OpenItemPlek id={page.id} naam={page.title || t("item.naamloos")} />}

          {children.length > 0 && !isDatabase && <Subpaginas key={`sp-${page.id}`} pageId={page.id} paginas={children} inTekst={docMeta?.borden ?? []} />}

          {editable && isEmptyPage && (
            <div className="row page-add">
              <NewPageButton parentId={page.id} className="btn ghost small"><FilePlus2 aria-hidden /> Subpagina</NewPageButton>
              {!metSjablonen && (
                <form action={newPageFromTemplate} className="row">
                  <input type="hidden" name="parentId" value={page.id} />
                  <select name="template" aria-label="Sjabloon" id="page-template">
                    {PAGE_TEMPLATES.map((t) => <option key={t} value={t}>{PAGE_TEMPLATE_LABELS[t]}</option>)}
                  </select>
                  <SubmitButton className="btn ghost small"><LayoutTemplate aria-hidden /> Uit sjabloon</SubmitButton>
                </form>
              )}
              {/* V6: één knop voor een bord; een tabel met eigen kolommen is het sjabloon "Leeg bord". */}
              <form action={newDatabase} className="row">
                <input type="hidden" name="parentId" value={page.id} />
                <select name="template" aria-label="Soort bord" id="db-template" defaultValue="bord">
                  {DB_TEMPLATES.map((t) => <option key={t} value={t}>{DB_TEMPLATE_LABELS[t]}</option>)}
                </select>
                <SubmitButton className="btn ghost small"><Kanban aria-hidden /> Bord</SubmitButton>
              </form>
            </div>
          )}

          {isRow && editable && rowCtx && (
            <div className="row page-add">
              <SaveAsTemplate rowId={page.id} title={page.title} />
              {rowCtx.schema.properties.some((p) => p.type === "timeTracking") && <LogTime rowId={page.id} />}
            </div>
          )}
        </div>
      </article>
    </>
  );
}
