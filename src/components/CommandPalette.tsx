"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { CircleCheckBig, CornerDownLeft, FileText, House, Search, Trash2, UsersRound, NotebookText, ListChecks, Kanban, Plus, Inbox, Zap } from "lucide-react";
import { quickSearch } from "@/app/actions";

interface Item {
  key: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  href: string;
}

const COMMANDS: Item[] = [
  { key: "c-mijn-werk", label: "Mijn werk", icon: <ListChecks aria-hidden />, href: "/mijn-werk" },
  { key: "c-inbox", label: "Inbox", icon: <Inbox aria-hidden />, href: "/inbox" },
  { key: "c-borden", label: "Borden", icon: <Kanban aria-hidden />, href: "/borden" },
  { key: "c-nieuw-bord", label: "Nieuw bord", icon: <Plus aria-hidden />, href: "/borden?nieuw" },
  { key: "c-recepten", label: "Recepten voor automatiseringen", icon: <Zap aria-hidden />, href: "/automatiseringen" },
  { key: "c-overzicht", label: "Overzicht", icon: <House aria-hidden />, href: "/overzicht" },
  { key: "c-notities", label: "Notities & taken", icon: <NotebookText aria-hidden />, href: "/notities" },
  { key: "c-vandaag", label: "Vandaag (Notities & taken)", icon: <CircleCheckBig aria-hidden />, href: "/notities?lijst=today" },
  { key: "c-ruimte", label: "Nieuwe gedeelde ruimte", icon: <UsersRound aria-hidden />, href: "/ruimte/nieuw" },
  { key: "c-prullenbak", label: "Prullenbak", icon: <Trash2 aria-hidden />, href: "/prullenbak" },
];

/**
 * Snelzoeken: Ctrl+K (Cmd+K op een Mac) of de zoekknop in de zijbalk. Zoekt terwijl je typt in titels en tekst,
 * met pijltjes en Enter te bedienen. "Alle resultaten" opent de gewone zoekpagina.
 */
export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Item[]>([]);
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
      setQuery("");
      setHits([]);
      setActive(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    const mine = ++seq.current;
    const t = setTimeout(() => {
      startTransition(async () => {
        const result = await quickSearch(q).catch(() => []);
        if (mine !== seq.current) return; // er is intussen verder getypt
        setHits(result.map((h) => ({ key: h.id, label: h.title || "Naamloos", hint: h.spaceName, icon: <FileText aria-hidden />, href: `/p/${h.id}` })));
        setActive(0);
      });
    }, 160);
    return () => clearTimeout(t);
  }, [query]);

  const items = useMemo((): Item[] => {
    const q = query.trim().toLowerCase();
    const commands = q ? COMMANDS.filter((c) => c.label.toLowerCase().includes(q)) : COMMANDS;
    const all: Item | null = q.length >= 2 ? { key: "c-alles", label: `Alle resultaten voor "${query.trim()}"`, icon: <Search aria-hidden />, href: `/zoeken?q=${encodeURIComponent(query.trim())}` } : null;
    return [...hits, ...commands, ...(all ? [all] : [])];
  }, [hits, query]);

  // De gekozen treffer alvast laden, zodat hij na Enter direct opent.
  const activeHref = items[active]?.href;
  useEffect(() => {
    if (open && activeHref?.startsWith("/p/")) router.prefetch(activeHref);
  }, [open, activeHref, router]);

  function go(item: Item | undefined) {
    if (!item) return;
    setOpen(false);
    router.push(item.href);
  }

  if (!open) return null;
  return (
    <div className="palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Snelzoeken">
        <div className="palette-input">
          <Search aria-hidden />
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Zoek een pagina of ga naar…"
            aria-label="Zoeken"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `pal-${items[active].key}` : undefined}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              else if (e.key === "Enter") { e.preventDefault(); go(items[active]); }
            }}
          />
          {pending && <span className="palette-spinner" aria-hidden />}
          <kbd>Esc</kbd>
        </div>
        <ul className="palette-list" id="palette-list" role="listbox">
          {hits.length > 0 && <li className="palette-group" role="presentation">Pagina&apos;s</li>}
          {items.map((item, i) => (
            <li key={item.key} role="presentation">
              {i === hits.length && <div className="palette-group">{query.trim() ? "Ga naar" : "Snel naar"}</div>}
              <button
                type="button"
                id={`pal-${item.key}`}
                role="option"
                aria-selected={i === active}
                className="palette-item"
                onMouseMove={() => setActive(i)}
                onClick={() => go(item)}
              >
                {item.icon}
                <span className="grow">{item.label}</span>
                {item.hint && <span className="muted hint">{item.hint}</span>}
                {i === active && <CornerDownLeft className="enter" aria-hidden />}
              </button>
            </li>
          ))}
          {query.trim().length >= 2 && !pending && hits.length === 0 && (
            <li className="palette-empty" role="presentation">Geen pagina&apos;s gevonden.</li>
          )}
        </ul>
      </div>
    </div>
  );
}

/** Knop in de zijbalk die het snelzoeken opent. */
export function SearchButton() {
  return (
    <button type="button" className="side-link search-link" onClick={() => window.dispatchEvent(new Event("homebase:search"))}>
      <Search className="icon" aria-hidden /> Zoeken <kbd>Ctrl K</kbd>
    </button>
  );
}
