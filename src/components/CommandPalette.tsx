"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { Archive, BookOpen, CalendarClock, CircleCheckBig, Clock, CornerDownLeft, Download, FileText, Hourglass, Keyboard, LogOut, TreePalm, Reply, Search, SlidersHorizontal, Sun, Timer, Trash2, Undo2, UserRound, UsersRound, NotebookText, ListChecks, Kanban, Plus, Inbox, Zap, SquareCheck, StickyNote, Table2, CornerDownRight, X } from "lucide-react";
import { addDatabaseRow, boardsForNewItem, deleteDatabaseRow, logout, maakRegelItemAction, quickAddMyWork, quickAddNoteAction, quickSearch, undoQuickAddMyWork } from "@/app/actions";
import { closeItem, openItem } from "./ItemPanel";
import { showToast } from "@/components/Toast";
import { useLabs } from "@/components/Labs";
import { t } from "@/lib/teksten";
import { parseLine, type Plek, type Regel } from "@/lib/invoer-model";
import { opdrachtVan, waarTekst, wordtTekst } from "@/lib/invoer-tekst";
import { amsterdam } from "@/lib/datum";
import { Chips, ChipsGelezen, useInvoer } from "./Invoerregel";
import { offerUndo } from "./UndoLayer";
import { itemOpdracht, useEenRegel, useRegelBron } from "./EenRegel";
import { isEenRegel, type RegelBord } from "@/lib/een-regel-model";
import { opslaan } from "./opslaan";
import { isNetworkError } from "@/lib/sync-queue";
import { recentBoards, type RecentBoard } from "@/lib/recent-boards";
import { actiesHier, bevatWoorden, knownHref, matchKnown, mergeHits, paletCommandos, zoekCommandos, type KnownTarget } from "@/lib/palette-local";
import { commando, metLabs, toonToets, type Commando } from "@/lib/commandos";
import { kanNu, opMac, useCommando, voerUit } from "./Toetsen";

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
  /** De sneltoets uit het register, rechts als <kbd> (F4: je leert de toets waar je de actie vindt). */
  keys?: string;
  /** Kopje in de lijst. */
  group?: "results" | "goto" | "make" | "boards" | "recent" | "hier" | "hulp" | "regelBord" | "regelPersoon" | "regelWelk" | "regelFout" | "regelZin";
}

type HitType = "page" | "board" | "database" | "item" | "subitem" | "todo" | "note" | "team";
const HIT_ICONS: Record<HitType, React.ReactNode> = {
  team: <UsersRound aria-hidden />,
  page: <FileText aria-hidden />,
  board: <Kanban aria-hidden />,
  database: <Table2 aria-hidden />,
  item: <SquareCheck aria-hidden />,
  subitem: <CornerDownRight aria-hidden />,
  todo: <CircleCheckBig aria-hidden />,
  note: <StickyNote aria-hidden />,
};

/** Iconen bij de acties uit het register (src/lib/commandos.ts); dezelfde als in de zijbalk waar die er een heeft. */
const COMMANDO_ICONS: Record<string, React.ReactNode> = {
  "ga.mijn-werk": <ListChecks aria-hidden />,
  "ga.inbox": <Inbox aria-hidden />,
  "ga.notities": <NotebookText aria-hidden />,
  "ga.borden": <Kanban aria-hidden />,
  "ga.focus": <Hourglass aria-hidden />,
  "ga.vandaag": <CircleCheckBig aria-hidden />,
  "ga.uren": <Timer aria-hidden />,
  "ga.instellingen": <SlidersHorizontal aria-hidden />,
  "ga.afwezig": <TreePalm aria-hidden />,
  "ga.archief": <Archive aria-hidden />,
  "ga.prullenbak": <Trash2 aria-hidden />,
  "ga.gids": <BookOpen aria-hidden />,
  "ga.automatiseringen": <Zap aria-hidden />,
  "ga.productcontrole": <FileText aria-hidden />,
  "ga.download": <Download aria-hidden />,
  "maak.vastleggen": <StickyNote aria-hidden />,
  "maak.bord": <Plus aria-hidden />,
  "maak.team": <UsersRound aria-hidden />,
  "lijst.afhandelen": <CircleCheckBig aria-hidden />,
  "lijst.later": <Clock aria-hidden />,
  "lijst.deadline": <CalendarClock aria-hidden />,
  "lijst.mijnDag": <Sun aria-hidden />,
  "lijst.antwoorden": <Reply aria-hidden />,
  "lijst.nieuw": <Plus aria-hidden />,
  "lijst.zoeken": <Search aria-hidden />,
  "bewerk.ongedaan": <Undo2 aria-hidden />,
  "hulp.toetsen": <Keyboard aria-hidden />,
  "hulp.uitloggen": <LogOut aria-hidden />,
};

/** Waar Snel vastleggen heen gaat: met het open item als context en de weg terug (BO-10). */
function vastleggenHref(): string {
  const params = new URLSearchParams();
  const item = new URLSearchParams(window.location.search).get("item");
  if (item) params.set("item", item);
  params.set("terug", window.location.pathname + window.location.search);
  return `/vastleggen?${params}`;
}

const hoverNone = () => window.matchMedia("(hover: none)");
function abonneerHover(l: () => void) {
  const m = hoverNone();
  m.addEventListener("change", l);
  return () => m.removeEventListener("change", l);
}

/**
 * Hoe we toetsen tonen (NAV-10): "mac" (⌘), "pc" (Ctrl) of null op een touchscherm zonder toetsenbord. Op de server
 * en bij de eerste weergave null, zodat de HTML van server en browser gelijk is.
 */
function useToetsWeergave(): "mac" | "pc" | null {
  return useSyncExternalStore(abonneerHover, () => (hoverNone().matches ? null : opMac() ? "mac" : "pc"), () => null);
}

function Toets({ toets, mac }: { toets: string; mac: boolean }) {
  return (
    <span className="palette-keys" aria-hidden>
      {toonToets(toets, mac).map((d, i) => (
        <span key={i}>{i > 0 && " "}<kbd>{d}</kbd></span>
      ))}
    </span>
  );
}


/** Waar het palet mee bezig is: zoeken, of een van de maak-acties (4.10). */
type Mode = { kind: "search" } | { kind: "todo" } | { kind: "note" } | { kind: "pickBoard"; title: string } | { kind: "item"; board: { id: string; title: string } };
type Board = { id: string; title: string; spaceName: string; favorite: boolean; updatedAt: string };

/**
 * Snelzoeken en snel maken: Ctrl+K (Cmd+K op een Mac) of de zoekknop in de zijbalk. Zoekt terwijl je typt in titels en
 * tekst en toont wat elk resultaat is (pagina, bord, item, to-do, notitie) met de status. Maakt ook een to-do, een
 * notitie of een item op een bord (plan 4.10). Met pijltjes en Enter te bedienen; Backspace in een leeg veld gaat terug.
 */
export function CommandPalette({ known = [], beheerder = false }: { known?: KnownTarget[]; beheerder?: boolean }) {
  const router = useRouter();
  const labs = useLabs();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<Mode>({ kind: "search" });
  // Treffers van de server, met de zoekvraag waar ze bij horen (NAV-6: pas daarna kan "Niets gevonden." kloppen).
  const [server, setServer] = useState<{ q: string; hits: Item[] }>({ q: "", hits: [] });
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [recent, setRecent] = useState<RecentBoard[]>([]);
  const [active, setActive] = useState(0);
  // Waar je was toen Ctrl+K openging (NAV-4, BO-10): het bord, het open item en de acties van dit scherm.
  const [ctx, setCtx] = useState<{ boardId?: string; itemId?: string; hier: Commando[] }>({ hier: [] });
  const [pending, startTransition] = useTransition();
  const weergave = useToetsWeergave();
  const mac = weergave === "mac";
  const inputRef = useRef<HTMLInputElement>(null);
  // "To-do maken" leest dezelfde gewone taal als Mijn werk (F5), met chips in de stand "Nieuwe to-do".
  const { day: vandaag, time: nuTijd } = amsterdam(Date.now());
  // Eén regel (Labs): # voor een bord en @ voor een collega, in de zoekstand en bij "Nieuwe to-do".
  const eenRegel = labs.has("een-regel");
  const stand = useRegelBron(eenRegel);
  const invoer = useInvoer({ vandaag, mijnDag: true }, stand.opties());
  const er = useEenRegel({
    stand, invoer, vandaag,
    el: () => inputRef.current,
    zetTekst: (tekst, cursor) => {
      setQuery(tekst);
      invoer.typ(tekst);
      setActive(0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.setSelectionRange(cursor, cursor);
      });
    },
  });
  const leesTodo = (text: string) => parseLine(text, { vandaag, nu: nuTijd, mijnDag: true } satisfies Plek);
  // Vastgelegd vóór het palet de focus neemt: waar je stond, en wat je daar kon.
  const van = useRef<{ focus: HTMLElement | null; hier: Commando[] }>({ focus: null, hier: [] });
  const seq = useRef(0);

  useEffect(() => {
    const onthoud = () => {
      const a = document.activeElement as HTMLElement | null;
      if (a?.closest(".palette")) return;
      van.current = { focus: a && a !== document.body ? a : null, hier: actiesHier(kanNu) };
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onthoud();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => {
      onthoud();
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("homebase:search", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("homebase:search", onOpen);
    };
  }, []);

  // T, het desktopmenu en Ctrl+K: Snel vastleggen neemt het open item en de weg terug mee (BO-10). Een scherm met een
  // eigen invoerregel (Notities) meldt zich later aan en gaat dus voor.
  useCommando("maak.vastleggen", () => router.push(vastleggenHref()));

  useEffect(() => {
    if (open) {
      // Recente borden, behalve het bord dat je nu open hebt.
      const here = /^\/p\/([0-9a-f-]{36})/.exec(window.location.pathname)?.[1];
      const itemId = new URLSearchParams(window.location.search).get("item") ?? undefined;
      setRecent(recentBoards().filter((b) => b.id !== here).slice(0, 5));
      // Alleen wat dit scherm echt kan. Snel vastleggen heeft altijd een uitvoering (hierboven); als actie van dit
      // scherm telt hij alleen met een open item.
      setCtx({ boardId: here, itemId, hier: van.current.hier.filter((c) => c.id !== "maak.vastleggen" || itemId) });
      setQuery("");
      setServer({ q: "", hits: [] });
      setActive(0);
      setMode({ kind: "search" });
      invoer.zet({ tekst: "", weg: [], plekWeg: false });
      stand.laad();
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
      href: knownHref(k),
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
    invoer.zet({ tekst: text, weg: [], plekWeg: false });
    setActive(0);
  };

  // Na het wisselen van stand meteen weer in het invoerveld, zodat wat je typt niet verloren gaat.
  useLayoutEffect(() => {
    if (open) inputRef.current?.focus();
  }, [mode, open]);

  // Palet dicht: de focus terug naar waar je stond (de regel in de lijst, de cel op het bord), zodat Esc je niet je plek
  // kost en een actie uit Ctrl+K op dezelfde regel werkt.
  useLayoutEffect(() => {
    if (open) return;
    const terug = van.current.focus;
    van.current.focus = null;
    if (terug?.isConnected && (!document.activeElement || document.activeElement === document.body)) terug.focus({ preventScroll: true });
  }, [open]);

  /** Een open bord of Mijn werk haalt het nieuwe item of de nieuwe to-do op (zie ROWS_CHANGED in useDatabase.ts). */
  const announceRowsChanged = () => window.dispatchEvent(new Event("homebase:rows-changed"));

  /**
   * Maken zonder wachten (F6, FU-6): het palet gaat meteen dicht en wat je maakte, staat er (een melding met Openen, of
   * het paneel van het nieuwe item); de server volgt. Lukt het niet, dan "Niet opgeslagen · Opnieuw".
   */
  const addTodo = (regel: Regel) => {
    if (!regel.titel) return;
    setOpen(false);
    const waar = waarTekst(regel, vandaag);
    void opslaan({
      create: true,
      apply: (temp) => showToast(waar, { action: { label: t("invoer.openen"), run: () => openItem(temp) } }),
      // Zonder datum op Mijn dag, net als de invoer op Mijn werk (besluit 42).
      send: () => quickAddMyWork(opdrachtVan(regel), undefined, false, { myDay: regel.mijnDag ? vandaag : null }),
      failure: (r) => !r.ok && r.error,
      idOf: (r) => (r.ok ? r.id : ""),
      commit: (r) => {
        announceRowsChanged();
        if (r.ok) terugkoppeling(waar, regel.titel, r.id, () => undoQuickAddMyWork(r.id, r.planned ? vandaag : undefined), true);
      },
      revert: () => {},
    });
  };

  /**
   * Eén terugkoppeling na het maken (F5): waar het staat, Openen en Ongedaan maken. Pas als de server het id gaf; tot die
   * tijd staat dezelfde melding er zonder Ongedaan maken.
   */
  const terugkoppeling = (tekst: string, titel: string, id: string, weg: () => Promise<{ ok: boolean; error?: string } | void>, openen: boolean) =>
    offerUndo(tekst, {
      label: t("invoer.weggehaald", { titel }),
      run: async () => {
        const r = await weg();
        if (r && !r.ok) throw new Error(r.error);
        // Staat het paneel van wat je weghaalt nog open, dan gaat dat dicht.
        if (new URLSearchParams(window.location.search).get("item") === id) closeItem();
        announceRowsChanged();
        return { restored: 1, skipped: 0 };
      },
    }, openen ? { actions: [{ label: t("invoer.openen"), run: () => openItem(id) }] } : {});

  const addNote = (text: string) => {
    if (!text.trim()) return;
    setOpen(false);
    router.prefetch("/notities");
    void opslaan({
      apply: () => {},
      send: () => quickAddNoteAction(text.trim()),
      // De notitie opent zodra hij er is; het palet zit dan al lang niet meer in de weg.
      commit: (r) => {
        router.push(r.url);
        terugkoppeling(t("vastgelegd.notitie"), text.trim(), r.id, async () => {
          await deleteDatabaseRow(r.id);
          if (window.location.search.includes(r.id)) router.push("/notities");
        }, false);
      },
      revert: () => {},
    });
  };

  /** Eén regel (Labs): het item staat op het bord; de melding brengt je er met Openen heen. */
  const addRegelItem = (regel: Regel, bord: RegelBord) => {
    setOpen(false);
    const tekst = t("eenRegel.gemaakt", { bord: bord.title });
    void opslaan({
      create: true,
      apply: (temp) => showToast(tekst, { action: { label: t("invoer.openen"), run: () => openItem(temp) } }),
      send: () => maakRegelItemAction(itemOpdracht(regel, bord)),
      failure: (r) => !r.ok && r.error,
      idOf: (r) => (r.ok ? r.id : ""),
      commit: (r) => {
        announceRowsChanged();
        if (r.ok) terugkoppeling(tekst, r.title, r.id, () => undoQuickAddMyWork(r.id), true);
      },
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
      commit: (r) => {
        announceRowsChanged();
        if (r.ok) terugkoppeling(t("palet.itemGemaakt", { bord: board.title }), text.trim(), r.id, () => deleteDatabaseRow(r.id), false);
      },
      revert: () => {},
    });
  };

  /** Een actie uit het register: dicht, en dan uitvoeren zoals de toets het zou doen. */
  const runCommando = (id: string) => {
    setOpen(false);
    if (id === "hulp.uitloggen") return void logout();
    // Eerst het palet weg, zodat een actie van het scherm de focus en de gekozen regel van dat scherm terugvindt.
    requestAnimationFrame(() => voerUit(id, (href) => router.push(href)));
  };

  const commandoItem = (c: Commando, group: Item["group"]): Item => ({
    key: `c-${c.id}`,
    label: c.id === "maak.vastleggen" && ctx.itemId ? t("palet.vastleggenBijItem") : t(c.label),
    icon: COMMANDO_ICONS[c.id] ?? <Zap aria-hidden />,
    keys: c.toetsen?.[0],
    group,
    run: () => runCommando(c.id),
  });

  // Het bord waar je op staat, als de zijbalk het kent (NAV-4): "Nieuw item op Contentkalender" bovenaan.
  const board = known.find((k) => k.id === ctx.boardId && k.type === "board");

  /** Wat er naast de naam herkend is, rechts in de regel "To-do maken". */
  const todoHint = (r: Regel) => {
    const w = r.stukken.length ? wordtTekst({ ...r, titel: "" }, vandaag) : "";
    return w ? w.replace(/^[^:]*: /, "") : undefined;
  };

  const { items, statusAt, commandHits } = useMemo((): { items: Item[]; statusAt: number; commandHits: number } => {
    const q = query.trim();
    const ql = q.toLowerCase();
    const only = (list: Item[]) => ({ items: list, statusAt: -1, commandHits: 0 });
    if (eenRegel && (mode.kind === "todo" || mode.kind === "search")) {
      if (er.open && !er.klaar)
        return only(er.lijst.map((k) => ({
          key: `k-${k.id}`, group: k.soort === "bord" ? "regelBord" as const : "regelPersoon" as const, label: k.naam, hint: k.hint,
          icon: k.soort === "bord" ? <Kanban aria-hidden /> : <UserRound aria-hidden />, run: () => er.kies(k),
        })));
      if (er.wat && isEenRegel(er.regel)) {
        const { wat, bord, regel } = er;
        if (wat.mist === "bord") return only([
          ...er.voorstel.map((k) => ({ key: `k-${k.id}`, group: "regelWelk" as const, label: k.naam, hint: k.hint, icon: <Kanban aria-hidden />, run: () => er.zetBord(k) })),
          { key: "k-ander", group: "regelWelk" as const, label: t("eenRegel.anderBord"), icon: <Kanban aria-hidden />, run: () => er.zetTeken("#") },
        ]);
        if (wat.mist === "titel") return only([]);
        if (wat.mist) return only([{ key: "k-ander", group: "regelFout" as const, label: t("eenRegel.anderBord"), icon: <Kanban aria-hidden />, run: () => er.zetTeken("#") }]);
        return only([{ key: "a-regel", group: "regelZin" as const, label: bord ? t("eenRegel.maakItem", { titel: regel.titel }) : t("palet.todoMaken", { titel: regel.titel }), icon: bord ? <SquareCheck aria-hidden /> : <CircleCheckBig aria-hidden />, run: () => (bord ? addRegelItem(regel, bord) : addTodo(regel)) }]);
      }
    }
    if (mode.kind === "todo") return only(q ? [{ key: "a-todo", label: t("palet.todoMaken", { titel: invoer.regel.titel }), hint: todoHint(invoer.regel), icon: <CircleCheckBig aria-hidden />, run: () => addTodo(invoer.regel) }] : []);
    if (mode.kind === "note") return only(q ? [{ key: "a-note", label: t("palet.notitieMaken", { titel: q }), icon: <StickyNote aria-hidden />, run: () => void addNote(q) }] : []);
    if (mode.kind === "item") return only(q ? [{ key: "a-item", label: t("palet.itemMaken", { titel: q, bord: mode.board.title }), icon: <SquareCheck aria-hidden />, run: () => void addItem(mode.board, q) }] : []);
    if (mode.kind === "pickBoard") {
      // Het bord waar je op staat eerst (BO-10), dan favorieten, dan wat het laatst bijgewerkt is.
      const list = (boards ?? [])
        .filter((b) => !ql || b.title.toLowerCase().includes(ql) || b.spaceName.toLowerCase().includes(ql))
        .sort((a, b) => Number(b.id === ctx.boardId) - Number(a.id === ctx.boardId) || Number(b.favorite) - Number(a.favorite) || b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 30);
      return only(list.map((b) => ({
        group: "boards" as const,
        key: `b-${b.id}`,
        label: b.title,
        hint: b.spaceName,
        icon: <Kanban aria-hidden />,
        run: () => (mode.title ? void addItem(b, mode.title) : enter({ kind: "item", board: b })),
      })));
    }

    // Op dit scherm (NAV-4): het bord waar je staat en wat het scherm zelf kan.
    const hierIds = new Set(ctx.hier.map((c) => c.id));
    const nieuwOpBord: Item | null = board
      ? { key: "h-item", group: "hier", label: t("palet.nieuwItemOp", { bord: board.title }), icon: <SquareCheck aria-hidden />, run: () => enter({ kind: "item", board: { id: board.id, title: board.title } }) }
      : null;
    // Eerst wat het scherm zelf kan (met een open item: Snel vastleggen bij dit item), dan een item op dit bord:
    // "Nieuw item op <bord>" zegt meer dan "Nieuw in deze lijst" en vraagt meteen de naam, dus niet allebei.
    const hier = [
      ...(q ? zoekCommandos(ctx.hier, q) : ctx.hier).filter((c) => !nieuwOpBord || c.id !== "lijst.nieuw").map((c) => commandoItem(c, "hier")),
      ...(nieuwOpBord && bevatWoorden(nieuwOpBord.label, q) ? [nieuwOpBord] : []),
    ];
    // De rest van het register, zonder wat al bij "Op dit scherm" staat.
    const rest = metLabs(paletCommandos(undefined, beheerder), labs).filter((c) => !hierIds.has(c.id));
    const recentItems = recent.map((b) => ({ group: "recent" as const, key: `r-${b.id}`, label: b.title || "Naamloos", icon: <Kanban aria-hidden />, href: `/p/${b.id}` }));

    if (!q) {
      // NAV-11: bovenaan recente borden, de acties van dit scherm en Ga naar; maken en hulp daaronder.
      const make: Item[] = [
        { key: "a-todo", group: "make", label: t("palet.nieuweTodo"), icon: <CircleCheckBig aria-hidden />, run: () => enter({ kind: "todo" }) },
        { key: "a-note", group: "make", label: t("palet.nieuweNotitie"), icon: <StickyNote aria-hidden />, run: () => enter({ kind: "note" }) },
        { key: "a-item", group: "make", label: t("palet.nieuwItem"), icon: <SquareCheck aria-hidden />, run: () => enter({ kind: "pickBoard", title: "" }) },
      ];
      return {
        items: [
          ...recentItems,
          ...hier,
          ...rest.filter((c) => c.groep === "ga").map((c) => commandoItem(c, "goto")),
          ...make,
          ...rest.filter((c) => c.groep === "maak").map((c) => commandoItem(c, "make")),
          ...rest.filter((c) => c.groep !== "ga" && c.groep !== "maak").map((c) => commandoItem(c, "hulp")),
        ],
        statusAt: -1,
        commandHits: 0,
      };
    }

    // Met een zoekvraag: dit scherm, dan de treffers (een bekend bord meteen, NAV-5), dan de acties, dan zoeken en maken.
    const todo = leesTodo(q);
    const commands = zoekCommandos(rest, q).map((c) => commandoItem(c, "goto"));
    const all: Item | null = q.length >= 2 ? { key: "c-alles", group: "goto", label: t("palet.alleResultaten", { q }), icon: <Search aria-hidden />, href: `/zoeken?q=${encodeURIComponent(q)}` } : null;
    const make: Item[] = [
      ...(board ? [{ key: "a-item-hier", label: t("palet.itemMaken", { titel: q, bord: board.title }), icon: <SquareCheck aria-hidden />, run: () => void addItem({ id: board.id, title: board.title }, q) }] : []),
      { key: "a-todo", label: t("palet.todoMaken", { titel: todo.titel }), hint: todoHint(todo), icon: <CircleCheckBig aria-hidden />, run: () => addTodo(todo) },
      { key: "a-note", label: t("palet.notitieMaken", { titel: q }), icon: <StickyNote aria-hidden />, run: () => void addNote(q) },
      { key: "a-item", label: t("palet.itemOpMet", { titel: q }), icon: <SquareCheck aria-hidden />, run: () => enter({ kind: "pickBoard", title: q }) },
    ].map((a) => ({ ...a, group: "make" as const }));
    const found = hits.map((h) => ({ ...h, group: "results" as const }));
    // Eén regel (Labs): past er niets bij wat je typte en is het een hele zin of staat er een dag in, dan maakt Enter er
    // een to-do van in plaats van een zoekopdracht.
    if (eenRegel && !hier.length && !found.length && !commands.length && (todo.stukken.length > 0 || q.split(/\s+/).length >= 3))
      return { items: [...make, ...(all ? [all] : [])], statusAt: -1, commandHits: 1 };
    return {
      items: [...hier, ...found, ...commands, ...(all ? [all] : []), ...make],
      statusAt: hier.length,
      commandHits: hier.length + commands.length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- de acties lezen de laatste stand bij het kiezen
  }, [hits, query, mode, boards, recent, ctx, board, invoer.weg, labs, beheerder, er.open, er.klaar, er.wat?.zin, er.lijst.map((k) => k.id + (k.hint ?? "")).join(), er.voorstel.length]);

  // Komen er treffers van de server bij, dan blijft dezelfde regel gekozen en niet hetzelfde regelnummer (NAV-6).
  // Alleen binnen één keer openen: een nieuwe context (ander scherm) begint weer bovenaan.
  const anchor = useRef<{ items: Item[]; q: string; ctx?: typeof ctx; key?: string }>({ items: [], q: "" });
  useLayoutEffect(() => {
    const a = anchor.current;
    if (a.items !== items && a.q === query && a.ctx === ctx && a.key) {
      const i = items.findIndex((x) => x.key === a.key);
      a.items = items;
      if (i >= 0 && i !== active) return setActive(i);
    }
    anchor.current = { items, q: query, ctx, key: items[active]?.key };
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
    g === "regelBord" ? t("eenRegel.borden") : g === "regelPersoon" ? t("eenRegel.collegas") : g === "regelWelk" || g === "regelFout" || g === "regelZin" ? er.wat?.zin : g === "recent" ? t("palet.recenteBorden") : g === "hier" ? t("palet.hier") : g === "results" ? t("palet.resultaten") : g === "make" ? t("palet.maken") : g === "boards" ? t("palet.kiesBord") : g === "goto" ? t("palet.gaNaar") : g === "hulp" ? t("commando.groep.hulp") : null;
  // Op de plek van de resultaten: eerst "Zoeken…" (geen valse lege staat), pas na het zoeken "Niets gevonden." (NAV-6),
  // en dat niet als er wel een scherm of actie bij past (NAV-3).
  const status =
    searchQ.length >= 2 && hits.length === 0 && (searching || commandHits === 0) ? (
      <li key="status" className="palette-empty" role="presentation" aria-live="polite">{searching ? t("palet.bezig") : t("palet.geenResultaten")}</li>
    ) : null;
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
              invoer.typ(e.target.value);
              setActive(0);
            }}
            {...(eenRegel ? er.volg : {})}
            placeholder={placeholder}
            aria-label={placeholder}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `pal-${items[active].key}` : undefined}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              else if (e.key === "Tab" && er.open && !e.shiftKey && (mode.kind === "todo" || mode.kind === "search")) { e.preventDefault(); go(items[active]); }
              else if ((mode.kind === "todo" || (mode.kind === "search" && isEenRegel(invoer.regel))) && query && e.currentTarget.selectionStart !== 0 && invoer.backspace(e)) return;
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
          {items.map((item, i) => (
            <Fragment key={item.key}>
              {i === statusAt && status}
              <li role="presentation">
                {item.group && item.group !== items[i - 1]?.group && <div className={"palette-group" + (item.group === "regelWelk" || item.group === "regelFout" || item.group === "regelZin" ? " is-zin" : "")}>{heading(item.group)}</div>}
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
                  {item.hint && <span className={"muted hint" + (item.key === "a-todo" ? " is-dag" : "")}>{item.hint}</span>}
                  {item.keys && weergave && <Toets toets={item.keys} mac={mac} />}
                  {i === active && <CornerDownLeft className="enter" aria-hidden />}
                </button>
              </li>
            </Fragment>
          ))}
          {statusAt >= items.length && status}
          {mode.kind === "pickBoard" && boards && items.length === 0 && <li className="palette-empty" role="presentation">{t("palet.geenBorden")}</li>}
          {eenRegel && mode.kind === "search" && isEenRegel(er.regel) && !(er.open && !er.klaar) && <li className="palette-empty palette-help" role="presentation">
            <span className="is-weg">{t("palet.todoUitleg")}</span>
            <span className="palette-chips"><Chips invoer={invoer} vandaag={vandaag} naKlik={() => inputRef.current?.focus()} /></span>
            <ChipsGelezen invoer={invoer} vandaag={vandaag} />
          </li>}
          {er.wat?.mist === "titel" && mode.kind !== "note" && isEenRegel(er.regel) && !er.open && <li className="palette-empty" role="presentation">{er.wat.zin}</li>}
          {mode.kind === "todo" && <li className="palette-empty palette-help" role="presentation">
            {/* De chips staan op de plek van de uitleg, zodat de lijst niet verspringt. */}
            <span className={invoer.regel.stukken.length ? "is-weg" : undefined}>{t("palet.todoUitleg")}</span>
            {invoer.regel.stukken.length > 0 && <span className="palette-chips"><Chips invoer={invoer} vandaag={vandaag} naKlik={() => inputRef.current?.focus()} /></span>}
            <ChipsGelezen invoer={invoer} vandaag={vandaag} />
          </li>}
          {mode.kind !== "search" && mode.kind !== "pickBoard" && <li className="palette-empty palette-help" role="presentation">{t("palet.terugUitleg")}</li>}
        </ul>
      </div>
    </div>
  );
}

/**
 * Knop in de zijbalk die het snelzoeken opent. De toets komt uit het register: ⌘K op een Mac, Ctrl K elders en geen
 * toets op een touchscherm zonder toetsenbord (NAV-10).
 */
export function SearchButton() {
  const weergave = useToetsWeergave();
  const toets = commando("hulp.palet")?.toetsen?.[0] ?? "mod+k";
  const mac = weergave === "mac";
  return (
    <button
      type="button"
      className="side-link search-link"
      aria-keyshortcuts={weergave ? (mac ? "Meta+K" : "Control+K") : undefined}
      onClick={() => window.dispatchEvent(new Event("homebase:search"))}
    >
      <Search className="icon" aria-hidden /> {t("palet.zoeken")} {weergave && <kbd>{toonToets(toets, mac).join(mac ? "" : " ")}</kbd>}
    </button>
  );
}
