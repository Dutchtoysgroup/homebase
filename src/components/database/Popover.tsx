"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { lijstStap } from "@/lib/raster-toetsen";
import { useCommando } from "@/components/Toetsen";

/** De regels van een keuzelijst in een venster: hier lopen ↑ en ↓ doorheen (BO-6). */
const REGELS = '[role="option"], [role="menuitemradio"], .menu-item, .mb-label-pick > button';
const FOCUSBAAR = 'input:not([type="hidden"]):not(:disabled), button:not(:disabled), a[href], select, textarea, [tabindex]:not([tabindex="-1"])';

function zichtbaar(el: HTMLElement) {
  return !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0;
}

/**
 * Klein uitklapvenster, buiten de tabel of editor geplaatst (portal), zodat het niet wordt afgeknipt
 * en de editor er niet mee in de war raakt. Sluit met Escape of door ernaast te klikken.
 *
 * Met het toetsenbord (BO-6, één afspraak voor alle celvensters): open je hem met Enter of Spatie, dan staat de focus
 * erin (op de gekozen regel, of het eerste veld). ↑ en ↓ lopen door de regels, Enter kiest, Esc sluit. Sluit hij na
 * een toets, dan gaat de focus terug naar de knop, of naar de cel eromheen als die `data-focus-thuis` heeft (het
 * bord). Met de muis verandert er niets.
 */
export function Popover({
  trigger,
  children,
  label,
  className = "",
  width = 280,
  openInitially = false,
  onClose,
  triggerClassName = "pop-trigger",
  disabled = false,
  commando,
}: {
  trigger: ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  label: string;
  className?: string;
  width?: number;
  openInitially?: boolean;
  onClose?: () => void;
  triggerClassName?: string;
  disabled?: boolean;
  /** Een commando uit het register dat dit venster opent, zodat Ctrl+K het op dit scherm toont. */
  commando?: string;
}) {
  const [open, setOpen] = useState(openInitially);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** Werd het venster met het toetsenbord geopend of het laatst bediend? Dan gaat de focus erin en weer terug. */
  const viaToetsen = useRef(false);

  /** Waar de focus heen gaat na sluiten: de cel van het bord, anders de knop zelf. */
  const thuis = () => btn.current?.closest<HTMLElement>("[data-focus-thuis]") ?? btn.current;
  const terug = () => {
    const el = thuis();
    // Na het tekenen: de cel kan net opnieuw getekend zijn (de nieuwe waarde). Alleen als de focus nergens staat of nog
    // op de knop: opende de keuze een veld of dialoog (Hernoemen in een menu), dan blijft de focus daar.
    requestAnimationFrame(() => {
      const nu = document.activeElement;
      if (nu && nu !== document.body && nu !== btn.current) return;
      if (el?.isConnected) el.focus({ preventScroll: true });
    });
  };

  const close = (focusTerug = false) => {
    setOpen(false);
    onClose?.();
    if (focusTerug) terug();
  };
  /** Sluiten vanuit het venster (een keuze): na een toets gaat de focus terug naar de cel. */
  const sluitVanuitVenster = () => close(viaToetsen.current);

  /** De focus in het venster: op wat gekozen is, anders op het eerste veld of de eerste regel. */
  const focusErin = () => {
    const p = panel.current;
    if (!p || p.contains(document.activeElement)) return;
    const gekozen = [...p.querySelectorAll<HTMLElement>('[aria-selected="true"][role="option"], [aria-pressed="true"], [role="menuitemradio"][aria-checked="true"]')].find(zichtbaar);
    const eerste = [...p.querySelectorAll<HTMLElement>(FOCUSBAAR)].find(zichtbaar);
    if (gekozen ?? eerste) return (gekozen ?? eerste)!.focus({ preventScroll: true });
    // De inhoud wordt nog opgehaald (Delen): de focus alvast in het venster, en op het eerste veld zodra dat er is.
    p.focus({ preventScroll: true });
    const kijk = new MutationObserver(() => {
      if (!p.isConnected || document.activeElement !== p) return kijk.disconnect();
      const el = [...p.querySelectorAll<HTMLElement>(FOCUSBAAR)].find(zichtbaar);
      if (!el) return;
      kijk.disconnect();
      el.focus({ preventScroll: true });
    });
    kijk.observe(p, { childList: true, subtree: true });
  };

  /** ↑ en ↓ (en Home, End) tussen de regels van het venster, als de focus op een regel staat. */
  const pijlInVenster = (e: React.KeyboardEvent) => {
    const p = panel.current;
    const el = e.target as HTMLElement;
    if (!p || !el.matches?.(REGELS)) return;
    const regels = [...p.querySelectorAll<HTMLElement>(REGELS)].filter(zichtbaar);
    const volgende = lijstStap(regels.indexOf(el), regels.length, e.key);
    if (volgende === null) return;
    e.preventDefault();
    regels[volgende]?.focus();
  };

  useEffect(() => {
    // Met het toetsenbord geopend: de focus in het venster (een veld met autoFocus heeft hem dan al).
    if (open && viaToetsen.current) focusErin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    // Een keuze die in hetzelfde venster een volgende stap opent (Prioriteit in een rijmenu): de gekozen regel is dan
    // weg en de focus zou op de pagina vallen.
    if (open && viaToetsen.current && document.activeElement === document.body) focusErin();
  });

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const place = () => {
      const r = btn.current!.getBoundingClientRect();
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
      const below = r.bottom + 4;
      const h = panel.current?.offsetHeight ?? 0;
      const past = below + h <= window.innerHeight - 8;
      // Onder de knop, anders erboven; past het nergens, dan zo hoog als nodig om het hele venster te zien.
      const top = past ? below : r.top - h - 4 > 8 ? r.top - h - 4 : Math.max(8, window.innerHeight - h - 8);
      setPos((cur) => (cur?.top === top && cur.left === left ? cur : { top, left }));
    };
    place();
    // Groeit het venster (een volgende stap in een menu), dan schuift het mee en valt het niet buiten het scherm.
    const maat = new ResizeObserver(place);
    if (panel.current) maat.observe(panel.current);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      maat.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, width]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || btn.current?.contains(t)) return;
      // Een keuzelijst die vanuit dit venster openklapt (bv. ColorSelect) staat erbuiten, maar hoort erbij.
      if ((t as Element).closest?.("[data-nested-pop]")) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target as Element | null)?.closest?.("[data-nested-pop]")) {
        e.stopPropagation();
        close(true);
      } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && e.target === btn.current) {
        // Met de muis geopend en de focus nog op de knop: het pijltje gaat het venster in.
        e.preventDefault();
        e.stopPropagation();
        viaToetsen.current = true;
        focusErin();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={triggerClassName}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={label}
        disabled={disabled}
        onClick={(e) => {
          if (open) return close();
          // detail 0: geopend met Enter of Spatie (of door het raster), niet met een muisklik.
          viaToetsen.current = e.detail === 0;
          setOpen(true);
        }}
      >
        {trigger}
      </button>
      {commando && (
        <OpentMet
          commando={commando}
          open={() => {
            viaToetsen.current = true;
            setOpen(true);
          }}
        />
      )}
      {open &&
        createPortal(
          <div
            ref={panel}
            id={id}
            role="dialog"
            tabIndex={-1}
            aria-label={label}
            className={"popover " + className}
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width }}
            onKeyDownCapture={(e) => {
              viaToetsen.current = true;
              // Enter ingedrukt houden opent het venster en mag niet meteen ook de eerste regel kiezen.
              if (e.key === "Enter" && e.repeat && !(e.target instanceof HTMLTextAreaElement)) {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
            onPointerDownCapture={() => (viaToetsen.current = false)}
            onKeyDown={(e) => {
              e.stopPropagation();
              pijlInVenster(e);
            }}
          >
            {typeof children === "function" ? children(sluitVanuitVenster) : children}
          </div>,
          document.body,
        )}
    </>
  );
}

function OpentMet({ commando, open }: { commando: string; open: () => void }) {
  useCommando(commando, () => open());
  return null;
}
