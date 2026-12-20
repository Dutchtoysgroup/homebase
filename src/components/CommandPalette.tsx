"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { CircleCheckBig, CornerDownLeft, FileText, Search, Trash2, UsersRound, NotebookText, ListChecks, Kanban, Plus, Inbox, Zap, SquareCheck, StickyNote, Table2, CornerDownRight, X } from "lucide-react";
import { addDatabaseRow, boardsForNewItem, quickAddMyWork, quickAddNoteAction, quickSearch } from "@/app/actions";
import { openItem } from "./ItemPanel";
import { showToast } from "@/components/Toast";
import { t } from "@/lib/teksten";
import { dayLabel, parseQuickAdd } from "@/lib/notes-model";
import { opslaan } from "./opslaan";
import { isNetworkError } from "@/lib/sync-queue";
import { recentBoards, type RecentBoard } from "@/lib/recent-boards";
import { matchKnown, mergeHits, type KnownTarget } from "@/lib/palette-local";

interface Item {
  key: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  /** Wat het is (zoekresultaten): pagina, bord, item, to-do, notitie. */
  type?: string;
  status?: { label: string; color: string } | null;
  href?: string;
  run?: () => void;
  /** Kopje in de lijst. */
  group?: "results" | "goto" | "make" | "boards" | "recent";
}

type HitType = "page" | "board" | "database" | "item" | "subitem" | "todo" | "note";
const HIT_ICONS: Record<HitType, React.ReactNode> = {
  page: <FileText aria-hidden />,
  board: <Kanban aria-hidden />,
  database: <Table2 aria-hidden />,
  item: <SquareCheck aria-hidden />,
  subitem: <CornerDownRight aria-hidden />,
  todo: <CircleCheckBig aria-hidden />,
  note: <StickyNote aria-hidden />,
};

const COMMANDS: Item[] = [
  { key: "c-product", label: t("product.titel"), icon: <FileText aria-hidden />, href: "/productcontrole" },
  { key: "c-vastleggen", label: t("snel.titel"), icon: <StickyNote aria-hidden />, href: "/vastleggen" },
  { key: "c-mijn-werk", label: "Mijn werk", icon: <ListChecks aria-hidden />, href: "/mijn-werk" },
  { key: "c-inbox", label: "Inbox", icon: <Inbox aria-hidden />, href: "/inbox" },
  { key: "c-borden", label: "Borden", icon: <Kanban aria-hidden />, href: "/borden" },
  { key: "c-nieuw-bord", label: "Nieuw bord", icon: <Plus aria-hidden />, href: "/borden?nieuw" },
  { key: "c-recepten", label: "Recepten voor automatiseringen", icon: <Zap aria-hidden />, href: "/automatiseringen" },
  { key: "c-notities", label: "Notities & taken", icon: <NotebookText aria-hidden />, href: "/notities" },
  { key: "c-vandaag", label: "Vandaag (Notities & taken)", icon: <CircleCheckBig aria-hidden />, href: "/notities?lijst=today" },
  { key: "c-ruimte", label: "Nieuw team", icon: <UsersRound aria-hidden />, href: "/ruimte/nieuw" },
  { key: "c-prullenbak", label: "Prullenbak", icon: <Trash2 aria-hidden />, href: "/prullenbak" },
];

/** Waar het palet mee bezig is: zoeken, of een van de maak-acties (4.10). */
type Mode = { kind: "search" } | { kind: "todo" } | { kind: "note" } | { kind: "pickBoard"; title: string } | { kind: "item"; board: { id: string; title: string } };
type Board = { id: string; title: string; spaceName: string; favorite: boolean; updatedAt: string };

/**
 * Snelzoeken en snel maken: Ctrl+K (Cmd+K op een Mac) of de zoekknop in de zijbalk. Zoekt terwijl je typt in titels en
 * tekst en toont wat elk resultaat is (pagina, bord, item, to-do, notitie) met de status. Maakt ook een to-do, een
 * notitie of een item op een bord (plan 4.10). Met pijltjes en Enter te bedienen; Backspace in een leeg veld gaat terug.
 */
export function CommandPalette({ known = [] }: { known?: KnownTarget[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<Mode>({ kind: "search" });
  // Treffers van de server, met de zoekvraag waar ze bij horen (NAV-6: pas daarna kan "Niets gevonden." kloppen).
  const [server, setServer] = useState<{ q: string; hits: Item[] }>({ q: "", hits: [] });
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [recent, setRecent] = useState<RecentBoard[]>([]);
  const [active, setActive] = useState(0);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("homebase:search", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("homebase:search", onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) {
      // Recente borden, behalve het bord dat je nu open hebt.
      const here = /^\/p\/([0-9a-f-]{36})/.exec(window.location.pathname)?.[1];
      setRecent(recentBoards().filter((b) => b.id !== here).slice(0, 5));
      setQuery("");
      setServer({ q: "", hits: [] });
      setActive(0);
      setMode({ kind: "search" });
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  // Zoeken alleen in de zoekstand.
  useEffect(() => {
    const q = query.trim();
    if (mode.kind !== "search" || q.length < 2) {
      setServer({ q: "", hits: [] });
      return;
    }
    const mine = ++seq.current;
    const timer = setTimeout(() => {
      startTransition(async () => {
        const result = await quickSearch(q).catch(() => []);
        if (mine !== seq.current) return; // er is intussen verder getypt
        setServer({
          q,
          hits: result.map((h) => ({
            key: h.id,
            label: h.title || "Naamloos",
            hint: h.spaceName,
            type: t(`palet.soort.${h.type}`),
            status: h.status,
            icon: HIT_ICONS[h.type as HitType] ?? <FileText aria-hidden />,
            href: h.href.startsWith("?") ? `${window.location.pathname}${h.href}` : h.href,
          })),
        });
      });
    }, 160);
    return () => clearTimeout(timer);
  }, [query, mode.kind]);

  // Wat de zijbalk al kent meteen tonen, en de treffers van de server eronder aanvullen (NAV-6).
  const searchQ = mode.kind === "search" ? query.trim() : "";
  const searching = searchQ.length >= 2 && server.q !== searchQ;
  const hits = useMemo((): Item[] => {
    if (searchQ.length < 2) return [];
    const local = matchKnown(known, searchQ).map((k): Item => ({
      key: k.id,
      label: k.title,
      hint: k.space,
      type: t(`palet.soort.${k.type}`),
      icon: HIT_ICONS[k.type],
      href: `/p/${k.id}`,
    }));
    return mergeHits(local, server.q === searchQ ? server.hits : []);
  }, [known, searchQ, server]);

  // De borden pas ophalen als iemand "Nieuw item op…" kiest.
  useEffect(() => {
    if (mode.kind === "pickBoard" && !boards) boardsForNewItem().then(setBoards, () => setBoards([]));
  }, [mode.kind, boards]);

  const enter = (next: Mode, text = "") => {
    setMode(next);
    setQuery(text);
    setActive(0);
  };

  // Na het wisselen van stand meteen weer in het invoerveld, zodat wat je typt niet verloren gaat.
  useLayoutEffect(() => {
    if (open) inputRef.current?.focus();
  }, [mode, open]);

  /** Een open bord of Mijn werk haalt het nieuwe item of de nieuwe to-do op (zie ROWS_CHANGED in useDatabase.ts). */
  const announceRowsChanged = () => window.dispatchEvent(new Event("homebase:rows-changed"));

  /**
   * Maken zonder wachten (F6, FU-6): het palet gaat meteen dicht en wat je maakte, staat er (een melding met Openen, of
   * het paneel van het nieuwe item); de server volgt. Lukt het niet, dan "Niet opgeslagen · Opnieuw".
   */
  const addTodo = (text: string) => {
    if (!text.trim()) return;
    setOpen(false);
    // Zonder datum op Mijn dag, net als de invoer op Mijn werk (besluit 42); de dag van de browser.
    const d = new Date();
    const vandaag = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    // Dezelfde ontleding als Mijn werk en de server (MW-17): "12 dec" en "!!" worden herkend; de melding zegt op welke dag.
    const day = parseQuickAdd(text.trim(), vandaag).day;
    void opslaan({
      create: true,
      apply: (temp) => {
        const dag = day ? dayLabel(day, vandaag).toLowerCase() : null;
        showToast(dag ? t("invoer.paletTodoDag", { dag }) : t("invoer.paletTodoMijnDag"), { action: { label: t("palet.openen"), run: () => openItem(temp) } });
      },
      send: () => quickAddMyWork(text.trim(), undefined, false, { myDay: vandaag }),
      failure: (r) => !r.ok && r.error,
      idOf: (r) => (r.ok ? r.id : ""),
      commit: () => announceRowsChanged(),
      revert: () => {},
    });
  };

  const addNote = (text: string) => {
    if (!text.trim()) return;
    setOpen(false);
    router.prefetch("/notities");
    void opslaan({
      apply: () => {},
      send: () => quickAddNoteAction(text.trim()),
      // De notitie opent zodra hij er is; het palet zit dan al lang niet meer in de weg.
      commit: (r) => router.push(r.url),
      revert: () => {},
    });
  };

  const addItem = (board: { id: string; title: string }, text: string) => {
    if (!text.trim()) return;
    setOpen(false);
    void opslaan({
      create: true,
      // Het paneel van het nieuwe item staat meteen open; het laadt zodra het echte id er is.
      apply: (temp) => {
        showToast(t("palet.itemGemaakt", { bord: board.title }));
        openItem(temp);
      },
      send: () =>
        addDatabaseRow(board.id, { title: text.trim() }).then(
          (row) => ({ ok: true as const, id: row.id }),
          (e) => (isNetworkError(e) ? Promise.reject(e) : { ok: false as const, error: t("palet.itemMislukt", { bord: board.title }) }),
        ),
      failure: (r) => !r.ok && r.error,
      idOf: (r) => (r.ok ? r.id : ""),
      // Staat dat bord open, dan komt het item er ook in.
      commit: () => announceRowsChanged(),
      revert: () => {},
    });
  };

  const items = useMemo((): Item[] => {
    const q = query.trim();
    const ql = q.toLowerCase();
    if (mode.kind === "todo") return q ? [{ key: "a-todo", label: t("palet.todoMaken", { titel: q }), icon: <CircleCheckBig aria-hidden />, run: () => void addTodo(q) }] : [];
    if (mode.kind === "note") return q ? [{ key: "a-note", label: t("palet.notitieMaken", { titel: q }), icon: <StickyNote aria-hidden />, run: () => void addNote(q) }] : [];
    if (mode.kind === "item") return q ? [{ key: "a-item", label: t("palet.itemMaken", { titel: q, bord: mode.board.title }), icon: <SquareCheck aria-hidden />, run: () => void addItem(mode.board, q) }] : [];
    if (mode.kind === "pickBoard") {
      const list = (boards ?? [])
        .filter((b) => !ql || b.title.toLowerCase().includes(ql) || b.spaceName.toLowerCase().includes(ql))
        .sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 30);
      return list.map((b) => ({
        group: "boards" as const,
        key: `b-${b.id}`,
        label: b.title,
        hint: b.spaceName,
        icon: <Kanban aria-hidden />,
        run: () => (mode.title ? void addItem(b, mode.title) : enter({ kind: "item", board: b })),
      }));
    }
    const actions: Item[] = q
      ? [
          { key: "a-todo", label: t("palet.todoMaken", { titel: q }), icon: <CircleCheckBig aria-hidden />, run: () => void addTodo(q) },
          { key: "a-note", label: t("palet.notitieMaken", { titel: q }), icon: <StickyNote aria-hidden />, run: () => void addNote(q) },
          { key: "a-item", label: t("palet.itemOpMet", { titel: q }), icon: <SquareCheck aria-hidden />, run: () => enter({ kind: "pickBoard", title: q }) },
        ]
      : [
          { key: "a-todo", label: t("palet.nieuweTodo"), icon: <CircleCheckBig aria-hidden />, run: () => enter({ kind: "todo" }) },
          { key: "a-note", label: t("palet.nieuweNotitie"), icon: <StickyNote aria-hidden />, run: () => enter({ kind: "note" }) },
          { key: "a-item", label: t("palet.nieuwItem"), icon: <SquareCheck aria-hidden />, run: () => enter({ kind: "pickBoard", title: "" }) },
        ];
    const commands = q ? COMMANDS.filter((c) => c.label.toLowerCase().includes(ql)) : COMMANDS;
    const all: Item | null = q.length >= 2 ? { key: "c-alles", label: t("palet.alleResultaten", { q }), icon: <Search aria-hidden />, href: `/zoeken?q=${encodeURIComponent(q)}` } : null;
    const make = actions.map((a) => ({ ...a, group: "make" as const }));
    const goto = [...commands, ...(all ? [all] : [])].map((c) => ({ ...c, group: "goto" as const }));
    const found = hits.map((h) => ({ ...h, group: "results" as const }));
    const recentItems = recent.map((b) => ({ group: "recent" as const, key: `r-${b.id}`, label: b.title || "Naamloos", icon: <Kanban aria-hidden />, href: `/p/${b.id}` }));
    return q ? [...found, ...goto, ...make] : [...recentItems, ...make, ...goto];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- de acties lezen de laatste stand bij het kiezen
  }, [hits, query, mode, boards, recent]);

  // Komen er treffers van de server bij, dan blijft dezelfde regel gekozen en niet hetzelfde regelnummer (NAV-6).
  const anchor = useRef<{ items: Item[]; q: string; key?: string }>({ items: [], q: "" });
  useLayoutEffect(() => {
    const a = anchor.current;
    if (a.items !== items && a.q === query && a.key) {
      const i = items.findIndex((x) => x.key === a.key);
      a.items = items;
      if (i >= 0 && i !== active) return setActive(i);
    }
    anchor.current = { items, q: query, key: items[active]?.key };
  }, [items, active, query]);

  // De gekozen treffer alvast laden, zodat hij na Enter direct opent.
  const activeHref = items[active]?.href;
  useEffect(() => {
    if (open && activeHref?.startsWith("/p/")) router.prefetch(activeHref);
  }, [open, activeHref, router]);

  function go(item: Item | undefined) {
    if (!item) return;
    if (item.run) return item.run();
    if (!item.href) return;
    setOpen(false);
    router.push(item.href, { scroll: !item.href.includes("?item=") });
  }

  if (!open) return null;
  const placeholder =
    mode.kind === "todo"
      ? t("palet.todoPlaceholder")
      : mode.kind === "note"
        ? t("palet.notitiePlaceholder")
        : mode.kind === "pickBoard"
          ? t("palet.bordPlaceholder")
          : mode.kind === "item"
            ? t("palet.itemPlaceholder", { bord: mode.board.title })
            : t("palet.placeholder");
  const modeLabel =
    mode.kind === "todo" ? t("palet.nieuweTodo") : mode.kind === "note" ? t("palet.nieuweNotitie") : mode.kind === "pickBoard" ? t("palet.nieuwItem") : mode.kind === "item" ? mode.board.title : null;
  const heading = (g: Item["group"]) =>
    g === "recent" ? t("palet.recenteBorden") : g === "results" ? t("palet.resultaten") : g === "make" ? t("palet.maken") : g === "boards" ? t("palet.kiesBord") : g === "goto" ? (query.trim() ? t("palet.gaNaar") : t("palet.snelNaar")) : null;
  return (
    <div className="palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={t("palet.titel")}>
        <div className="palette-input">
          <Search aria-hidden />
          {modeLabel && (
            <span className="palette-mode">
              {modeLabel}
              <button type="button" aria-label={t("palet.terug")} onClick={() => enter({ kind: "search" })}>
                <X aria-hidden />
              </button>
            </span>
          )}
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `pal-${items[active].key}` : undefined}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              else if (e.key === "Backspace" && !query && mode.kind !== "search") { e.preventDefault(); enter({ kind: "search" }); }
              else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              else if (e.key === "Enter") { e.preventDefault(); go(items[active]); }
            }}
          />
          {pending && <span className="palette-spinner" aria-hidden />}
          <kbd>Esc</kbd>
        </div>
        <ul className="palette-list" id="palette-list" role="listbox">
          {/* Op de plek van de resultaten: eerst "Zoeken…" (geen valse lege staat), pas na het zoeken "Niets gevonden." (NAV-6). */}
          {searchQ.length >= 2 && hits.length === 0 && (
            <li className="palette-empty" role="presentation" aria-live="polite">{searching ? t("palet.bezig") : t("palet.geenResultaten")}</li>
          )}
          {items.map((item, i) => (
            <li key={item.key} role="presentation">
              {item.group && item.group !== items[i - 1]?.group && <div className="palette-group">{heading(item.group)}</div>}
              <button
                type="button"
                id={`pal-${item.key}`}
                role="option"
                aria-selected={i === active}
                className="palette-item"
                onMouseMove={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(item)}
              >
                {item.icon}
                <span className="grow">{item.label}</span>
                {item.status && <span className={`chip c-${item.status.color} palette-status`}>{item.status.label}</span>}
                {item.type && <span className="palette-type">{item.type}</span>}
                {item.hint && <span className="muted hint">{item.hint}</span>}
                {i === active && <CornerDownLeft className="enter" aria-hidden />}
              </button>
            </li>
          ))}
          {mode.kind === "pickBoard" && boards && items.length === 0 && <li className="palette-empty" role="presentation">{t("palet.geenBorden")}</li>}
          {mode.kind === "todo" && <li className="palette-empty palette-help" role="presentation">{t("palet.todoUitleg")}</li>}
          {mode.kind !== "search" && mode.kind !== "pickBoard" && <li className="palette-empty palette-help" role="presentation">{t("palet.terugUitleg")}</li>}
        </ul>
      </div>
    </div>
  );
}

/** Knop in de zijbalk die het snelzoeken opent. */
export function SearchButton() {
  return (
    <button type="button" className="side-link search-link" onClick={() => window.dispatchEvent(new Event("homebase:search"))}>
      <Search className="icon" aria-hidden /> {t("palet.zoeken")} <kbd>Ctrl K</kbd>
    </button>
  );
}
