"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import {
  AppWindow,
  ArrowLeft,
  ArrowUpRight,
  Copy,
  CornerUpRight,
  LayoutTemplate,
  Link2,
  PenLine,
  Search,
  Share2,
  Star,
  StarOff,
  Trash2,
} from "lucide-react";
import { getMoveTargets, getPageMenuInfo, movePageAction, setFavoriteAction } from "@/app/actions";
import type { PageMenuInfo } from "@/lib/access";
import { desktop } from "@/lib/desktop-client";
import { t as tx } from "@/lib/teksten";
import { isPlace, pageMoveStep } from "@/lib/undo-steps";
import { SharePanel } from "./ShareMenu";
import { SjabloonBewaren } from "./TeamSjabloon";
import { showToast } from "./Toast";
import { offerUndo } from "./UndoLayer";

export interface MenuPage {
  id: string;
  title: string;
  kind?: string;
  parentId: string | null;
}

/** Wat het menu al mag tonen voordat de server antwoordt (rechten van de ruimte), zodat het meteen staat. */
export interface MenuGuess {
  canEdit: boolean;
  canManage: boolean;
  isFavorite: boolean;
}

/** De acties die ook met een sneltoets op een paginarij werken; de boom voert ze uit. */
export interface PageActions {
  duplicate(page: MenuPage): void;
  rename(page: MenuPage): void;
  trash(page: MenuPage): void;
  /** Na verplaatsen: de nieuwe plek openklappen ("page:<id>" of "space:<id>"). */
  moved(page: MenuPage, target: string): void;
}

/** ⌘ op een Mac, Ctrl elders. */
export function isMac() {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

/** Sneltoetsen voor een paginarij: ⌘D dupliceren, ⌘⇧R naam wijzigen. Geeft true als hij iets deed. */
export function pageShortcut(e: KeyboardEvent | ReactKeyboardEvent, page: MenuPage, actions: PageActions, rights: { canEdit: boolean }) {
  const mod = isMac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!mod || e.altKey) return false;
  const key = e.key.toLowerCase();
  if (key === "d" && !e.shiftKey && page.kind !== "row") {
    e.preventDefault();
    actions.duplicate(page);
    return true;
  }
  if (key === "r" && e.shiftKey && rights.canEdit) {
    e.preventDefault();
    actions.rename(page);
    return true;
  }
  return false;
}

function shortcutLabel(keys: string) {
  return isMac() ? keys.replace("Mod", "⌘").replace("Shift", "⇧").replaceAll("+", "") : keys.replace("Mod", "Ctrl");
}

/** Naar het klembord; valt terug op een tijdelijk tekstveld als de browser de klembord-API weigert. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const prev = document.activeElement as HTMLElement | null;
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;top:-1000px;opacity:0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    prev?.focus();
    return ok;
  }
}

const dateFormat = new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

type Item = {
  key: string;
  label: string;
  icon: React.ReactNode;
  shortcut?: string;
  hint?: string;
  danger?: boolean;
  run: () => void;
};

/**
 * Paginamenu in de zijbalk: via de knop ••• of een rechtermuisklik op de rij. Toont alleen wat je
 * mag; de server bepaalt de rechten (getPageMenuInfo), tot dan gaat het menu uit van de rechten van de ruimte.
 * Met het toetsenbord: pijltjes, Home/End, Enter en Escape.
 */
export function PageMenu({
  page,
  title,
  anchor,
  guess,
  actions,
  onClose,
  returnFocus,
  delen,
  sjabloon,
}: {
  page: MenuPage;
  /** De actuele (live) titel. */
  title: string;
  /** Linksboven van het menu, in schermcoördinaten. */
  anchor: { x: number; y: number };
  guess: MenuGuess;
  actions: PageActions;
  onClose: () => void;
  returnFocus?: HTMLElement | null;
  /** In de topbalk van de pagina: ook delen, met hoeveel dat er nu zijn. */
  delen?: { aantal: number; onAantal: (n: number) => void };
  /** In de topbalk van een gewone pagina (Labs: sjablonen): als sjabloon voor je team bewaren. */
  sjabloon?: boolean;
}) {
  const [info, setInfo] = useState<PageMenuInfo | null>(null);
  const [view, setView] = useState<"main" | "move" | "delen" | "sjabloon">("main");
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const closed = useRef(false);
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    let live = true;
    getPageMenuInfo(page.id).then(
      (i) => live && setInfo(i),
      () => {
        /* dan blijft de schatting staan; de server controleert elke actie toch zelf */
      },
    );
    return () => {
      live = false;
    };
  }, [page.id]);

  const close = (focusBack = true) => {
    if (closed.current) return;
    closed.current = true;
    onClose();
    if (focusBack) returnFocus?.focus();
  };

  // Plaatsen binnen het scherm, ook als het menu van inhoud verandert (rechten geladen, ander scherm).
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.max(8, Math.min(anchor.x, window.innerWidth - w - 8));
    const top = Math.max(8, Math.min(anchor.y, window.innerHeight - h - 8));
    setPos({ top, left });
  }, [anchor.x, anchor.y, view, info]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!panel.current?.contains(e.target as Node)) close(false);
    };
    // De keuzelijsten bij Delen en Sjabloon openen een eigen venster van het systeem: dat is geen weggaan.
    const onResize = () => viewRef.current !== "delen" && viewRef.current !== "sjabloon" && close(false);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("resize", onResize);
    window.addEventListener("blur", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rights = info ?? { ...guess, canDuplicate: page.kind !== "row" };
  const favorite = info?.isFavorite ?? guess.isFavorite;
  const href = `/p/${page.id}`;
  const app = desktop();

  const groups: Item[][] = [
    [
      {
        key: "fav",
        label: favorite ? "Verwijderen uit Favorieten" : "Toevoegen aan Favorieten",
        icon: favorite ? <StarOff aria-hidden /> : <Star aria-hidden />,
        run: () => {
          close();
          setFavoriteAction(page.id, !favorite).then((r) =>
            showToast(r.ok ? (favorite ? "Uit je favorieten gehaald" : "Bij je favorieten gezet") : r.error, { error: !r.ok }),
          );
        },
      },
    ],
    [
      {
        key: "link",
        label: "Link kopiëren",
        icon: <Link2 aria-hidden />,
        run: () => {
          close();
          copyText(new URL(href, location.origin).href).then((ok) =>
            ok ? showToast("Link gekopieerd") : showToast("Kopiëren is niet gelukt. Kopieer de link uit de adresbalk.", { error: true }),
          );
        },
      },
      ...(rights.canDuplicate
        ? [{ key: "dup", label: "Dupliceren", icon: <Copy aria-hidden />, shortcut: "Mod+D", run: () => (close(), actions.duplicate(page)) }]
        : []),
      ...(sjabloon ? [{ key: "sjabloon", label: tx("teamsjabloon.bewaren"), icon: <LayoutTemplate aria-hidden />, run: () => setView("sjabloon") }] : []),
      ...(rights.canEdit
        ? [{ key: "rename", label: "Naam wijzigen", icon: <PenLine aria-hidden />, shortcut: "Mod+Shift+R", run: () => (close(false), actions.rename(page)) }]
        : []),
      ...(rights.canManage && delen
        ? [{ key: "delen", label: tx("delen.menu"), icon: <Share2 aria-hidden />, hint: delen.aantal ? tx("delen.metAantal", { n: delen.aantal }) : undefined, run: () => setView("delen") }]
        : []),
      ...(rights.canManage
        ? [
            ...(page.kind === "row" ? [] : [{ key: "move", label: "Verplaatsen naar…", icon: <CornerUpRight aria-hidden />, run: () => setView("move") }]),
            { key: "trash", label: "Verplaatsen naar prullenbak", icon: <Trash2 aria-hidden />, danger: true, run: () => (close(), actions.trash(page)) },
          ]
        : []),
    ],
    app
      ? app.openWindow
        ? [{ key: "window", label: "Openen in een nieuw venster", icon: <AppWindow aria-hidden />, run: () => (close(), app.openWindow!(href)) }]
        : []
      : [{ key: "tab", label: "Openen in een nieuw tabblad", icon: <ArrowUpRight aria-hidden />, run: () => (close(), void window.open(href, "_blank", "noopener")) }],
  ].filter((g) => g.length);
  const items = groups.flat();

  const [active, setActive] = useState(0);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    if (view === "main") itemRefs.current[Math.min(active, items.length - 1)]?.focus();
    // Bij openen, wisselen van weergave, verplaatsen van de focus en als de rechten binnenkomen (andere knoppen).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, active, items.length]);

  function onMenuKey(e: ReactKeyboardEvent) {
    if (pageShortcut(e, page, { ...actions, duplicate: (p) => (close(), actions.duplicate(p)), rename: (p) => (close(false), actions.rename(p)) }, rights)) return;
    const n = items.length;
    if (e.key === "ArrowDown") setActive((a) => (a + 1) % n);
    else if (e.key === "ArrowUp") setActive((a) => (a - 1 + n) % n);
    else if (e.key === "Home") setActive(0);
    else if (e.key === "End") setActive(n - 1);
    else if (e.key === "Escape") close();
    else if (e.key === "Tab") close();
    else return;
    if (e.key !== "Tab") e.preventDefault();
    e.stopPropagation();
  }

  let index = 0;
  return createPortal(
    <div
      ref={panel}
      className="popover page-menu"
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: view === "delen" || view === "sjabloon" ? "min(360px, calc(100vw - 16px))" : 270 }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {view === "main" ? (
        <div role="menu" aria-label={`Pagina-acties voor ${title || "Naamloos"}`} onKeyDown={onMenuKey}>
          <div className="page-menu-heading" aria-hidden>Pagina</div>
          {groups.map((group, gi) => (
            <div key={gi} role="group" className={gi ? "page-menu-group" : undefined}>
              {group.map((item) => {
                const i = index++;
                return (
                  <button
                    key={item.key}
                    ref={(el) => {
                      itemRefs.current[i] = el;
                    }}
                    type="button"
                    role="menuitem"
                    tabIndex={i === active ? 0 : -1}
                    className={"menu-item" + (item.danger ? " danger" : "")}
                    onClick={item.run}
                    onMouseEnter={() => setActive(i)}
                    aria-keyshortcuts={item.shortcut?.replace("Mod", isMac() ? "Meta" : "Control")}
                  >
                    {item.icon}
                    <span className="menu-label">{item.label}</span>
                    {item.hint && <span className="menu-hint">{item.hint}</span>}
                    {item.shortcut && <span className="menu-hint">{shortcutLabel(item.shortcut)}</span>}
                  </button>
                );
              })}
            </div>
          ))}
          <div className="page-menu-foot" aria-live="polite">
            {info ? (
              <>
                <span>Laatst bewerkt{info.updatedBy ? ` door ${info.updatedBy}` : ""}</span>
                <time dateTime={info.updatedAt}>{dateFormat.format(new Date(info.updatedAt))}</time>
              </>
            ) : (
              <span>Laatst bewerkt…</span>
            )}
          </div>
        </div>
      ) : view === "delen" ? (
        <div
          role="dialog"
          aria-label={tx("delen.titel")}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            e.stopPropagation();
            setView("main");
          }}
        >
          <button type="button" className="menu-back" autoFocus onClick={() => setView("main")}>
            <ArrowLeft aria-hidden /> {tx("delen.titel")}
          </button>
          <SharePanel pageId={page.id} onCount={delen?.onAantal} empty={tx("delen.uitlegPagina")} />
        </div>
      ) : view === "sjabloon" ? (
        <SjabloonBewaren pageId={page.id} terug={() => setView("main")} klaar={() => close()} />
      ) : (
        <MoveView page={page} title={title} onBack={() => setView("main")} onDone={(target) => (close(), actions.moved(page, target))} />
      )}
    </div>,
    document.body,
  );
}

type Target = { value: string; label: string; space: string; name: string; depth: number };

function parseTarget(t: { value: string; label: string }): Target {
  if (t.value.startsWith("space:")) {
    const space = t.label.replace(/ \(bovenaan\)$/, "");
    return { ...t, space, name: space, depth: -1 };
  }
  const cut = t.label.indexOf(" / ");
  const rest = cut >= 0 ? t.label.slice(cut + 3) : t.label;
  const name = rest.trimStart();
  return { ...t, space: cut >= 0 ? t.label.slice(0, cut) : "", name, depth: (rest.length - name.length) / 2 };
}

/** "Verplaatsen naar…": zoeken in de plekken waar je de pagina mag neerzetten. */
function MoveView({ page, title, onBack, onDone }: { page: MenuPage; title: string; onBack: () => void; onDone: (target: string) => void }) {
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    input.current?.focus();
    getMoveTargets(page.id).then(
      (t) => setTargets(t.map(parseTarget)),
      () => setError("De plekken konden niet geladen worden."),
    );
  }, [page.id]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (targets ?? []).filter((t) => !q || t.name.toLowerCase().includes(q) || t.space.toLowerCase().includes(q)).slice(0, 200);
  }, [targets, query]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  async function choose(t: Target) {
    if (busy) return;
    setBusy(true);
    const r = await movePageAction(page.id, t.value);
    setBusy(false);
    if (r.ok) {
      const text = tx("ongedaan2.pagina.verplaatst", { titel: title || tx("item.naamloos"), plek: t.depth < 0 ? t.space : t.name });
      // Ongedaan maken (F3): terug naar de oude plek. De server ververst de zijbalk zelf (revalidatePath).
      if (isPlace(r.from)) offerUndo(text, pageMoveStep({ id: page.id, title }, r.from, { move: movePageAction }));
      else showToast(text);
      onDone(t.value);
    } else setError(r.error);
  }

  function onKey(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, shown.length - 1));
    else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
    else if (e.key === "Enter" && shown[active]) void choose(shown[active]);
    else if (e.key === "Escape") onBack();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  const listId = `move-${page.id}`;
  return (
    <div role="dialog" aria-label={`${title || "Naamloos"} verplaatsen`}>
      <button type="button" className="menu-back" onClick={onBack}>
        <ArrowLeft aria-hidden /> Verplaatsen naar
      </button>
      <div className="pop-search">
        <Search aria-hidden />
        <input
          ref={input}
          className="pop-input"
          placeholder="Zoek een pagina of ruimte"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
          aria-label="Zoek een plek"
          autoComplete="off"
          data-1p-ignore
        />
      </div>
      {error && <p className="db-error">{error}</p>}
      {!targets && !error && <p className="muted page-menu-note">Plekken laden…</p>}
      {targets && !shown.length && <p className="muted page-menu-note">Niets gevonden.</p>}
      <ul ref={list} id={listId} role="listbox" aria-label="Plekken" className="move-list" aria-busy={busy}>
        {shown.map((t, i) => (
          <li
            key={t.value}
            id={`${listId}-${i}`}
            data-index={i}
            role="option"
            aria-selected={i === active}
            className="move-option"
            style={{ paddingLeft: 8 + Math.max(0, t.depth) * 12 }}
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void choose(t)}
          >
            <span className="menu-label">{t.depth < 0 ? `${t.space} (bovenaan)` : t.name || "Naamloos"}</span>
            {t.depth >= 0 && <span className="menu-hint">{t.space}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
