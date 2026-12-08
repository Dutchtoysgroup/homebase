import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { AccessError, childPages, getPageAccessCached, getSidebar, getUserCached, listColleaguesCached, listGrants } from "@/lib/access";
import { can, LEVEL_LABELS } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { newDatabase, newPage, newPageFromTemplate, restore, share, trash, unshare } from "@/app/actions";
import { LazyBoardView as BoardView, LazyDatabaseView as DatabaseView, LazyRowProperties as RowProperties } from "@/components/database/Lazy";
import { getDatabase, getRowContext } from "@/lib/databases";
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
import { ChevronRight, Eye, FilePlus2, FileText, Kanban, LayoutTemplate, Share2, Table2, Trash2 } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { Comments } from "@/components/Comments";
import { VersionHistory } from "@/components/VersionHistory";
import { FollowButton } from "@/components/FollowButton";
import { SaveAsTemplate } from "@/components/SaveAsTemplate";
import { LogTime } from "@/components/TimeControls";
import { Backlinks } from "@/components/Backlinks";
import { ExportMenu } from "@/components/ExportMenu";
import { boardFollowLevel, isFollowing } from "@/lib/follows";
import { boardOwnerInfo } from "@/lib/board-owner";
import { getBoardChecklist } from "@/lib/board-checklist";

/** Tabtitel = paginatitel. Gebruikt dezelfde (gecachte) rechtencontrole als de pagina zelf, dus geen extra query's. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { title: "Niet gevonden" };
  try {
    const { page } = await getPageAccessCached(await requireUser(), id);
    return { title: page.title || "Naamloos" };
  } catch {
    return { title: "Geen toegang" };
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
          <h1 className="title-input">Geen toegang</h1>
          <p className="muted">{e.message} Vraag de eigenaar om de pagina met je te delen.</p>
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
  const [docMeta, children, grants, colleagues, sidebar, owner, dbData, rowCtx, me, following, ownerInfo, followLevel, checklist] = await Promise.all([
    isDatabase ? Promise.resolve(null) : loadDocWithMeta(user, page.id),
    childPages(page.id),
    manageable ? listGrants(page.id) : Promise.resolve([]),
    manageable ? listColleaguesCached() : Promise.resolve([]),
    getSidebar(user),
    space.kind === "private" && space.ownerId && space.ownerId !== user.id
      ? db.query.users.findFirst({ where: eq(users.id, space.ownerId), columns: { name: true } })
      : Promise.resolve(null),
    isDatabase ? getDatabase(user, page.id, { lazyArchive: true, omitSelfRelated: true }) : Promise.resolve(null),
    isRow ? getRowContext(user, page.id) : Promise.resolve(null),
    getUserCached(user.id),
    isDatabase || page.deletedAt ? Promise.resolve(false) : isFollowing(user.id, page.id),
    boardPage && !page.deletedAt ? boardOwnerInfo(user, page.id).catch(() => null) : Promise.resolve(null),
    boardPage && !page.deletedAt ? boardFollowLevel(user.id, page.id) : Promise.resolve("mentions" as const),
    boardPage && !page.deletedAt && canManageBoard ? getBoardChecklist(user, page.id).catch(() => null) : Promise.resolve(null),
  ]);
  const docState = docMeta?.doc ?? null;
  const fav = !page.deletedAt && sidebar.favorites.some((f) => f.id === page.id);
  const isBoard = Boolean(dbData?.schema.board);
  // Knoppen voor subpagina, sjabloon, bord en database alleen op een lege pagina: staat er al iets, dan heeft de
  // pagina een doel (subpagina's kunnen dan nog via de zijbalk of / in de tekst).
  const isEmptyPage = !isDatabase && !isRow && !docMeta?.hasText && children.length === 0;
  // Standaard over de hele breedte. Met de instelling "Smallere pagina's" de leesbreedte (databases iets breder), behalve
  // pagina's die zelf op volle breedte staan.
  const widthClass = !me?.narrowPages || page.fullWidth ? " page-full" : isDatabase ? " page-wide" : "";

  // Kruimelpad: titels van bovenliggende pagina's alleen tonen als je die zelf mag lezen
  // (een gedeelde subpagina mag niet verraden hoe de rest van iemands privé-ruimte heet).
  // Toegang via de ruimte (bijna altijd): dan mag je alle bovenliggende pagina's zien, zonder ze stuk voor stuk na te gaan.
  const visibleAncestors = await Promise.all(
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
  const spaceLabel = space.kind === "private" ? (space.ownerId === user.id ? "Privé" : `Privé van ${owner?.name ?? "collega"}`) : space.name;
  const grantedIds = new Set(grants.map((g) => g.userId));

  return (
    <>
      <header className="topbar">
        <nav className="crumbs" aria-label="Kruimelpad">
          <span className="root">{spaceLabel}</span>
          {visibleAncestors.map((a) => (
            <span key={a.id}>
              <ChevronRight className="sep" aria-hidden />
              {a.visible ? <Link href={`/p/${a.id}`}>{a.title || "Naamloos"}</Link> : <span className="root" title="Geen toegang">…</span>}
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
            related={rowCtx.related}
            time={rowCtx.time}
            canCreateOptions={rowCtx.canCreateOptions}
            editable={editable}
          />
        )}

        {dbData?.schema.board ? (
          <BoardView
            key={page.id}
            databaseId={page.id}
            initial={dbData}
            me={user.id}
            header={{
              boardId: page.id,
              title: page.title,
              editable,
              favorite: !!fav,
              owner: ownerInfo,
              checklist,
              follow: followLevel,
              share: manageable && !page.deletedAt ? { grants: grants.map((g) => ({ userId: g.userId, name: g.name, level: g.level })), colleagues: colleagues.filter((c) => c.id !== user.id).map((c) => ({ id: c.id, name: c.name })) } : null,
            }}
          />
        ) : dbData ? (
          <DatabaseView key={page.id} databaseId={page.id} initial={dbData} me={user.id} />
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

        <Backlinks key={`b-${page.id}`} pageId={page.id} />
        {!isDatabase && <Comments key={`c-${page.id}`} pageId={page.id} variant={isRow ? "item" : "page"} />}

        {children.length > 0 && !isDatabase && (
          <section className="subpages" aria-label="Subpagina's">
            {children.map((c) => (
              <Link key={c.id} href={`/p/${c.id}`}>
                {c.board ? <Kanban className="icon" aria-hidden /> : c.kind === "database" ? <Table2 className="icon" aria-hidden /> : <FileText className="icon" aria-hidden />}
                {c.title || "Naamloos"}
              </Link>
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
            <form action={newDatabase}>
              <input type="hidden" name="parentId" value={page.id} />
              <input type="hidden" name="template" value="bord" />
              <SubmitButton className="btn ghost small"><Kanban aria-hidden /> Bord</SubmitButton>
            </form>
            <form action={newDatabase} className="row">
              <input type="hidden" name="parentId" value={page.id} />
              <select name="template" aria-label="Soort database" id="db-template">
                {DB_TEMPLATES.filter((t) => t !== "bord").map((t) => <option key={t} value={t}>{DB_TEMPLATE_LABELS[t]}</option>)}
              </select>
              <SubmitButton className="btn ghost small"><Table2 aria-hidden /> Database</SubmitButton>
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
            <details className="panel">
              <summary><Share2 aria-hidden /> Delen {grants.length > 0 && <span className="tag neutral">{grants.length}</span>}</summary>
              <div>
                {grants.length === 0 && <p className="muted" style={{ margin: 0 }}>Nog met niemand gedeeld. Subpagina&apos;s worden automatisch mee gedeeld.</p>}
                {grants.map((g) => (
                  <form key={g.userId} action={unshare} className="row">
                    <input type="hidden" name="pageId" value={page.id} />
                    <input type="hidden" name="userId" value={g.userId} />
                    <span style={{ flex: 1 }}>{g.name} · <span className="muted">{LEVEL_LABELS[g.level]}</span></span>
                    <SubmitButton className="btn small">Stop delen</SubmitButton>
                  </form>
                ))}
                <form action={share} className="row">
                  <input type="hidden" name="pageId" value={page.id} />
                  <select name="userId" id="share-user" aria-label="Collega" required>
                    {colleagues
                      .filter((c) => c.id !== user.id && !grantedIds.has(c.id))
                      .map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                  </select>
                  <select name="level" id="share-level" aria-label="Rechten" defaultValue="edit">
                    <option value="read">Kan lezen</option>
                    <option value="comment">Kan reageren</option>
                    <option value="edit">Kan bewerken</option>
                    <option value="full">Volledige toegang</option>
                  </select>
                  <SubmitButton className="btn primary">Delen</SubmitButton>
                </form>
              </div>
            </details>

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
