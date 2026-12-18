import { Suspense } from "react";
import { WorkspaceLink } from "@/components/Preload";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { AccessError, childPages, getPageAccessCached, getSidebar, getUserCached, listColleaguesCached, listGrants, listTeamGrants } from "@/lib/access";
import { can, LEVEL_LABELS } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { newDatabase, newPage, newPageFromTemplate, restore, trash } from "@/app/actions";
import { PageSharePanel } from "@/components/ShareMenu";
import { t } from "@/lib/teksten";
import { LazyBoardView as BoardView, LazyDatabaseView as DatabaseView, LazyRowProperties as RowProperties } from "@/components/database/Lazy";
import { packBoard, packRelated } from "@/lib/board-transfer";
import { getDatabaseForView, getRowContext } from "@/lib/databases";
import { subtasksForPage } from "@/lib/notes";
import { isBoard as isBoardSchema } from "@/lib/board-model";
import { DB_TEMPLATES, DB_TEMPLATE_LABELS } from "@/lib/db-templates";
import { PAGE_TEMPLATES, PAGE_TEMPLATE_LABELS } from "@/lib/page-templates";
import { fillTemplate, pendingTemplate } from "@/lib/api/content";
import { TitleEditor } from "@/components/TitleEditor";
import { IconPicker } from "@/components/IconPicker";
import { EditorLoader } from "@/components/editor/EditorLoader";
import { FavoriteButton } from "@/components/PageToggles";
import { LiveTitle } from "@/lib/live-titles";
import { MovePanel } from "@/components/MovePanel";
import { loadDocWithMeta } from "@/lib/docs";
import { ChevronRight, Eye, FilePlus2, FileText, Kanban, LayoutTemplate, Table2, Trash2 } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { BoardMaterials, Comments } from "@/components/Comments";
import { LazyTodoSubtasks as TodoSubtasks } from "@/components/database/Lazy";
import { VersionHistory } from "@/components/VersionHistory";
import { FollowButton } from "@/components/FollowButton";
import { DashboardToggle } from "@/components/DashboardToggle";
import { dashboardOf } from "@/lib/dashboard-model";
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
  const { page, space, ancestors, level } = access;
  const editable = can.edit(level) && !page.deletedAt;
  const manageable = can.manage(level);

  const isDatabase = page.kind === "database";
  const isRow = page.kind === "row";
  const boardPage = isDatabase && isBoardSchema(page.dbSchema);
  const canManageBoard = manageable || (page.ownerId ?? page.createdBy) === user.id;
  // Sjabloonpagina die nog niet gevuld is (normaal gebeurt dat al bij aanmaken): nu op de server vullen, vóór het
  // laden van het document. Dan hangt het niet af van hoe lang de browser de pagina open houdt.
  if (editable && !isDatabase && pendingTemplate(page.content)) {
    await fillTemplate(user, page.id).catch((e) => console.error("Sjabloonpagina vullen mislukt", page.id, e));
  }
  // Kruimelpad: titels van bovenliggende pagina's alleen tonen als je die zelf mag lezen
  // (een gedeelde subpagina mag niet verraden hoe de rest van iemands privé-ruimte heet).
  // Toegang via de ruimte (bijna altijd): dan mag je alle bovenliggende pagina's zien, zonder ze stuk voor stuk na te gaan.
  const visibleAncestorsPromise = Promise.all(
    ancestors.map(async (a) => {
      if (access.viaSpace) return { id: a.id, title: a.title, visible: true };
      try {
        await getPageAccessCached(user, a.id);
        return { id: a.id, title: a.title, visible: true };
      } catch {
        return { id: a.id, title: "", visible: false };
      }
    }),
  );
  const [docMeta, children, grants, colleagues, sidebar, owner, database, rowCtx, me, following, ownerInfo, followLevel, checklist, teamGrants, subtasks, visibleAncestors, archiveInfo] = await Promise.all([
    isDatabase ? Promise.resolve(null) : loadDocWithMeta(user, page.id),
    childPages(page.id),
    manageable ? listGrants(page.id) : Promise.resolve([]),
    boardPage && manageable && !page.deletedAt ? listColleaguesCached() : Promise.resolve([]),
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
    manageable && !page.deletedAt ? listTeamGrants(page.id) : [],
    isRow ? subtasksForPage(user, access).catch(() => null) : Promise.resolve(null),
    visibleAncestorsPromise,
    isRow && !page.deletedAt ? rowArchiveInfo(page.id).catch(() => null) : Promise.resolve(null),
  ]);
  const dbData = database?.data;
  const docState = docMeta?.doc ?? null;
  const fav = !page.deletedAt && sidebar.favorites.some((f) => f.id === page.id);
  const isBoard = Boolean(dbData?.schema.board);
  // Knoppen voor subpagina, sjabloon, bord en database alleen op een lege pagina: staat er al iets, dan heeft de
  // pagina een doel (subpagina's kunnen dan nog via de zijbalk of / in de tekst).
  const isEmptyPage = !isDatabase && !isRow && !docMeta?.hasText && children.length === 0;
  // Standaard over de hele breedte. Met de instelling "Smallere pagina's" de leesbreedte (databases iets breder), behalve
  // pagina's die zelf op volle breedte staan.
  const widthClass = !me?.narrowPages || page.fullWidth ? " page-full" : isDatabase ? " page-wide" : "";

  // Dashboard (1.59): de knop staat op een pagina die al dashboard is, of die borden toont (een kalender, werkblok,
  // grafiek of bord erop). Een lege of gewone tekstpagina krijgt hem niet.
  const isDashboard = page.kind === "page" && Boolean(dashboardOf(page.content));
  const showDashboardToggle =
    editable && page.kind === "page" && (isDashboard || (docMeta?.doc ? (await import("@/lib/dashboards")).boardsInDoc(Buffer.from(docMeta.doc, "base64")).length > 0 : false));

  const spaceLabel = space.kind === "private" ? (space.ownerId === user.id ? "Privé" : `Privé van ${owner?.name ?? "collega"}`) : space.name;

  return (
    <>
      <header className="topbar">
        <nav className="crumbs" aria-label="Kruimelpad">
          <span className="root">{spaceLabel}</span>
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
      </header>

      <article className={"page" + widthClass + (isBoard ? " page-board" : "")}>
        {page.deletedAt && (
          <div className="banner admin" role="status">
            <Trash2 aria-hidden />
            Deze pagina staat in de prullenbak.
            {manageable && (
              <form action={restore} style={{ marginLeft: "auto" }}>
                <input type="hidden" name="pageId" value={page.id} />
                <SubmitButton className="btn">Terugzetten</SubmitButton>
              </form>
            )}
          </div>
        )}

        {archiveInfo && page.parentId && <ArchivedBanner rowId={page.id} boardId={page.parentId} info={archiveInfo} canRestore={editable} />}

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
              share: manageable && !page.deletedAt ? { grants: grants.map((g) => ({ userId: g.userId, name: g.name, level: g.level })), teamGrants: teamGrants.map((g) => ({ name: g.name, icon: g.icon })), colleagues: colleagues.filter((c) => c.id !== user.id).map((c) => ({ id: c.id, name: c.name })) } : null,
            }}
          />
        ) : dbData ? (
          <DatabaseView key={page.id} databaseId={page.id} initial={packBoard(dbData)} me={user.id} />
        ) : (
          <EditorLoader
            key={page.id}
            pageId={page.id}
            initialState={docState}
            initialUpdatedAt={page.updatedAt.toISOString()}
            editable={editable}
            userName={user.name}
            userId={user.id}
          />
        )}

        <Suspense fallback={null}><Backlinks key={page.id} user={user} pageId={page.id} /></Suspense>
        {!isDatabase && <Comments key={`c-${page.id}`} pageId={page.id} variant={isRow ? "item" : "page"} />}

        {children.length > 0 && !isDatabase && (
          <section className="subpages" aria-label="Subpagina's">
            {children.map((c) => (
              <WorkspaceLink key={c.id} board={c.board} editor={c.kind !== "database"} href={`/p/${c.id}`}>
                {c.board ? <Kanban className="icon" aria-hidden /> : c.kind === "database" ? <Table2 className="icon" aria-hidden /> : <FileText className="icon" aria-hidden />}
                {c.title || t("item.naamloos")}
              </WorkspaceLink>
            ))}
          </section>
        )}

        {editable && isEmptyPage && (
          <div className="row page-add">
            <form action={newPage}>
              <input type="hidden" name="parentId" value={page.id} />
              <SubmitButton className="btn ghost small"><FilePlus2 aria-hidden /> Subpagina</SubmitButton>
            </form>
            <form action={newPageFromTemplate} className="row">
              <input type="hidden" name="parentId" value={page.id} />
              <select name="template" aria-label="Sjabloon" id="page-template">
                {PAGE_TEMPLATES.map((t) => <option key={t} value={t}>{PAGE_TEMPLATE_LABELS[t]}</option>)}
              </select>
              <SubmitButton className="btn ghost small"><LayoutTemplate aria-hidden /> Uit sjabloon</SubmitButton>
            </form>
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

        {manageable && !page.deletedAt && !isBoard && (
          <div className="page-actions">
            <PageSharePanel key={page.id} pageId={page.id} count={grants.length + teamGrants.length} />

            {!isRow && <MovePanel pageId={page.id} />}

            <form action={trash} className="danger-zone">
              <input type="hidden" name="pageId" value={page.id} />
              <SubmitButton className="btn danger small"><Trash2 aria-hidden /> Naar prullenbak</SubmitButton>
            </form>
          </div>
        )}
      </article>
    </>
  );
}
