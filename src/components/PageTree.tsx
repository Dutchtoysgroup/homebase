"use client";

import { WorkspaceLink } from "@/components/Preload";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ChevronRight, FileText, Folder, Kanban, LayoutDashboard, MoreHorizontal, Plus, Table2 } from "lucide-react";
import { duplicatePageAction, renamePageAction, trashPageAction } from "@/app/actions";
import { offerUndo } from "@/components/UndoLayer";
import { trashPageWithUndo } from "@/components/PageUndo";
import { pageDuplicateStep } from "@/lib/undo-steps";
import { t } from "@/lib/teksten";
import { publishTitle, useLiveTitles } from "@/lib/live-titles";
import { NewPageButton, usePendingPages } from "@/components/NewPageButton";
import { PageMenu, pageShortcut, type MenuPage, type PageActions } from "./PageMenu";
import { showToast } from "./Toast";
import { useOpenDicht, useZijbalkStand } from "./zijbalk-stand";

export interface TreeItem {
  id: string;
  title: string;
  icon: string | null;
  parentId: string | null;
  kind?: string;
  /** Database die een bord is. */
  board?: boolean;
  /** Pagina die borden verbindt. */
  dashboard?: boolean;
  /** Pagina met borden erop, in de zijbalk per team: een map, open tenzij je hem dichtklapte. */
  map?: boolean;
}

type OpenMenu = { page: MenuPage; anchor: { x: number; y: number }; returnFocus: HTMLElement | null };

/**
 * Paginaboom in de zijbalk, met open- en dichtklappen dat onthouden wordt in een cookie (NAV-9). Per rij bij aanwijzen (en
 * bij focus) een + voor een subpagina en ••• voor het paginamenu; een rechtermuisklik opent hetzelfde menu.
 *
 * `canEdit` en `canManage` zijn de rechten in deze ruimte; het menu vraagt de precieze rechten per pagina op.
 */
export function PageTree({
  items,
  spaceId,
  canAdd,
  canManage = canAdd,
  favoriteIds = [],
  stand: begin,
  leeg = t("paginaboom.leeg"),
  allesOpen = false,
}: {
  items: TreeItem[];
  /** De ruimte van deze boom: een nieuwe pagina zonder ouder (de + in de kop) komt hier bovenaan de boom. */
  spaceId?: string;
  canAdd: boolean;
  canManage?: boolean;
  favoriteIds?: string[];
  /** De cookie met wat open staat, zoals de server hem las. */
  stand: string;
  /** Wat er staat als er niets in de boom zit. */
  leeg?: string;
  /** Tijdens het zoeken: alles wat overblijft is zichtbaar. */
  allesOpen?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const activeId = pathname.startsWith("/p/") ? pathname.slice(3) : null;
  const stand = useZijbalkStand(begin);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const title = useLiveTitles();
  const favorites = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  // Net aangemaakt (F6): "Naamloos" staat er meteen, tot de echte pagina in de boom staat.
  const allPending = usePendingPages();
  const pending = useMemo(() => {
    const ids = new Set(items.map((i) => i.id));
    return allPending.filter((p) => !(p.real && ids.has(p.real)) && (p.parentId ? ids.has(p.parentId) : p.spaceId === spaceId));
  }, [allPending, items, spaceId]);

  const children = useMemo(() => {
    const map = new Map<string | null, TreeItem[]>();
    const ids = new Set(items.map((i) => i.id));
    for (const item of items) {
      // Pagina's waarvan de ouder niet zichtbaar is, tonen we in de wortel.
      const key = item.parentId && ids.has(item.parentId) ? item.parentId : null;
      let list = map.get(key);
      if (!list) map.set(key, (list = []));
      list.push(item);
    }
    return map;
  }, [items]);

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  // De ouders van de open pagina staan open.
  const boven = useMemo(() => {
    const ids = new Set<string>();
    for (let cur = activeId ? byId.get(activeId) : undefined; cur?.parentId && !ids.has(cur.parentId); cur = byId.get(cur.parentId)) ids.add(cur.parentId);
    return ids;
  }, [activeId, byId]);
  const { isOpen: staatOpen, zet } = useOpenDicht(stand, boven, activeId, (id) => Boolean(byId.get(id)?.map));
  const soort = (id: string) => (byId.get(id)?.map ? "map" as const : "pagina" as const);
  const isOpenRij = (id: string) => allesOpen || staatOpen(id, soort(id));

  useEffect(() => {
    for (const p of pending) if (p.parentId && !isOpenRij(p.parentId)) setOpenState(p.parentId, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- alleen als er een nieuwe pagina bij komt
  }, [pending]);

  function setOpenState(id: string, next: boolean | null) {
    zet(id, soort(id), next ?? !isOpenRij(id));
  }

  /** Staat de open pagina in (of onder) deze pagina? Dan moeten we weg als hij naar de prullenbak gaat. */
  function containsActive(pageId: string) {
    for (let cur = activeId ? byId.get(activeId) : undefined; cur; cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
      if (cur.id === pageId) return true;
    }
    return false;
  }

  const actions: PageActions = {
    duplicate(page) {
      startTransition(async () => {
        const r = await duplicatePageAction(page.id);
        if (!r.ok) return showToast(r.error, { error: true });
        if (r.parentId) setOpenState(r.parentId, true);
        // Ongedaan maken (F3): de kopie naar de prullenbak, en terug naar het origineel als je op de kopie staat.
        const copy = `/p/${r.id}`;
        offerUndo(
          r.inPrivateSpace ? "Kopie gemaakt in je privé-ruimte" : "Kopie gemaakt",
          pageDuplicateStep({ id: r.id, title: r.title }, {
            trash: trashPageAction,
            after: () => (window.location.pathname === copy ? router.push(`/p/${page.id}`) : router.refresh()),
          }),
          { actions: [{ label: t("ongedaan2.openen"), run: () => router.push(copy) }] },
        );
      });
    },
    rename(page) {
      setMenu(null);
      setRenaming(page.id);
    },
    moved(_page, target) {
      if (target.startsWith("page:")) setOpenState(target.slice(5), true);
    },
    trash(page) {
      startTransition(async () => {
        // Met Ongedaan maken en Ctrl+Z (F3, PB-9), zoals in de paginavoet.
        await trashPageWithUndo(router, { id: page.id, title: title(page.id, page.title) }, { leave: containsActive(page.id) });
      });
    },
  };

  function rightsFor(item: TreeItem) {
    return { canEdit: canAdd, canManage, isFavorite: favorites.has(item.id) };
  }

  function render(parent: string | null) {
    const list = children.get(parent) ?? [];
    const fresh = pending.filter((p) => (p.parentId ?? null) === parent);
    if (!list.length && !fresh.length) return null;
    return (
      <ul className="tree">
        {list.map((item) => {
          const kids = children.get(item.id)?.length ?? 0;
          const isOpen = isOpenRij(item.id);
          const name = title(item.id, item.title) || "Naamloos";
          const page: MenuPage = { id: item.id, title: item.title, kind: item.kind, parentId: item.parentId };
          const menuOpen = menu?.page.id === item.id;
          return (
            <li key={item.id}>
              <div
                className={"tree-row" + (menuOpen ? " menu-open" : "")}
                onContextMenu={(e) => {
                  if (renaming === item.id) return;
                  e.preventDefault();
                  const link = e.currentTarget.querySelector<HTMLElement>(".side-link");
                  setMenu({ page, anchor: { x: e.clientX, y: e.clientY }, returnFocus: link });
                }}
                onKeyDown={(e) => {
                  if (renaming === item.id) return;
                  pageShortcut(e, page, actions, rightsFor(item));
                }}
              >
                <button
                  type="button"
                  className={"twisty" + (kids ? "" : " empty")}
                  aria-label={isOpen ? "Dichtklappen" : "Openklappen"}
                  aria-expanded={isOpen}
                  onClick={() => setOpenState(item.id, null)}
                >
                  <ChevronRight aria-hidden />
                </button>
                {renaming === item.id ? (
                  <RenameField
                    item={item}
                    current={title(item.id, item.title)}
                    onDone={() => setRenaming(null)}
                  />
                ) : (
                  <WorkspaceLink board={item.board && !item.dashboard} editor={item.kind !== "database"} href={`/p/${item.id}`} className="side-link" aria-current={item.id === activeId ? "page" : undefined}>
                    {item.icon ? (
                      <span className="page-emoji" aria-hidden>{item.icon}</span>
                    ) : item.dashboard ? (
                      <LayoutDashboard className="icon" aria-hidden />
                    ) : item.map ? (
                      <Folder className="icon" aria-hidden />
                    ) : item.board ? (
                      <Kanban className="icon" aria-hidden />
                    ) : item.kind === "database" ? (
                      <Table2 className="icon" aria-hidden />
                    ) : (
                      <FileText className="icon" aria-hidden />
                    )}
                    <span>{name}</span>
                  </WorkspaceLink>
                )}
                <span className="tree-tools">
                  <button
                    type="button"
                    className="add-btn"
                    aria-label={`Meer acties voor ${name}`}
                    title="Verwijderen, dupliceren en meer"
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    onClick={(e) => {
                      if (menuOpen) return setMenu(null);
                      const r = e.currentTarget.getBoundingClientRect();
                      setMenu({ page, anchor: { x: r.left, y: r.bottom + 4 }, returnFocus: e.currentTarget });
                    }}
                  >
                    <MoreHorizontal aria-hidden />
                  </button>
                  {canAdd && item.kind !== "database" && (
                    <NewPageButton parentId={item.id} className="add-btn" aria-label={`Subpagina in ${name}`} title="Subpagina toevoegen">
                      <Plus aria-hidden />
                    </NewPageButton>
                  )}
                </span>
              </div>
              {isOpen && render(item.id)}
            </li>
          );
        })}
        {/* Onderaan, waar de server een nieuwe pagina ook zet. */}
        {fresh.map(pendingRow)}
      </ul>
    );
  }

  /** Een pagina die de server nog maakt: dezelfde regel als de andere, al gemarkeerd als de pagina die opent. */
  function pendingRow(p: { temp: string }) {
    return (
      <li key={p.temp} ref={(el) => el?.scrollIntoView({ block: "nearest" })}>
        <div className="tree-row">
          <button type="button" className="twisty empty" aria-hidden tabIndex={-1}><ChevronRight aria-hidden /></button>
          <span className="side-link" aria-current="page">
            <FileText className="icon" aria-hidden />
            <span>Naamloos</span>
          </span>
        </div>
      </li>
    );
  }

  const menuItem = menu && items.find((i) => i.id === menu.page.id);
  return (
    <>
      {render(null) ?? <p className="muted" style={{ margin: "2px 10px", fontSize: 13 }}>{leeg}</p>}
      {menu && menuItem && (
        <PageMenu
          key={menu.page.id + menu.anchor.x + menu.anchor.y}
          page={menu.page}
          title={title(menuItem.id, menuItem.title)}
          anchor={menu.anchor}
          guess={rightsFor(menuItem)}
          actions={actions}
          returnFocus={menu.returnFocus}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}

/** Naam wijzigen in de zijbalk: Enter of klik ernaast slaat op, Escape zet de oude naam terug. */
function RenameField({ item, current, onDone }: { item: TreeItem; current: string; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  // De naam bij het begin: `current` volgt het typen (live titels), dus daar kunnen we niet mee vergelijken.
  const original = useRef(current);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  function finish(save: boolean) {
    if (done.current) return;
    done.current = true;
    const next = (input.current?.value ?? "").trim().slice(0, 300);
    const row = input.current?.closest(".tree-row");
    onDone();
    // Focus terug naar de rij, zodat je met het toetsenbord verder kunt.
    requestAnimationFrame(() => row?.querySelector<HTMLElement>(".side-link")?.focus());
    const before = original.current;
    if (!save || next === before.trim()) {
      publishTitle(item.id, before);
      return;
    }
    publishTitle(item.id, next);
    renamePageAction(item.id, next).then((r) => {
      if (!r.ok) {
        publishTitle(item.id, before);
        showToast(r.error, { error: true });
      }
    });
  }

  return (
    <input
      ref={input}
      className="tree-rename"
      defaultValue={original.current}
      placeholder="Naamloos"
      aria-label="Nieuwe naam"
      maxLength={300}
      autoComplete="off"
      data-1p-ignore
      data-lpignore="true"
      onChange={(e) => publishTitle(item.id, e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          finish(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
    />
  );
}
