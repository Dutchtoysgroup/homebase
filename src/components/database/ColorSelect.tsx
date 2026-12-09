"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { COLORS, COLOR_LABELS, type Color } from "@/lib/db-model";

/**
 * Kleur kiezen, met elke kleurnaam in zijn eigen kleur. Een gewone <select> kan dat niet: op macOS en Windows tekent
 * het systeem die lijst zelf en negeert het de kleuren. Werkt ook binnen een Popover (data-nested-pop: de Popover
 * sluit niet als je hierin klikt).
 */
export function ColorSelect({
  value,
  onChange,
  disabled = false,
  label = "Kleur",
}: {
  value: Color;
  onChange: (color: Color) => void;
  disabled?: boolean;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const WIDTH = 168;

  const close = (focusTrigger = true) => {
    setOpen(false);
    if (focusTrigger) btn.current?.focus();
  };

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const place = () => {
      const r = btn.current!.getBoundingClientRect();
      const h = list.current?.offsetHeight ?? 0;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - WIDTH - 8));
      const below = r.bottom + 4;
      const top = below + h > window.innerHeight - 8 && r.top - h - 4 > 8 ? r.top - h - 4 : below;
      setPos({ top, left });
    };
    place();
    // De gekozen kleur krijgt de focus, zodat pijltjes en Enter meteen werken.
    list.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (list.current?.contains(t) || btn.current?.contains(t)) return;
      close(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const move = (dir: 1 | -1) => {
    const items = Array.from(list.current?.querySelectorAll<HTMLButtonElement>("button[role=option]") ?? []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(i + dir + items.length) % items.length]?.focus();
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="color-select"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${COLOR_LABELS[value]}`}
        disabled={disabled}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={(e) => {
          if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className={`color-swatch c-${value}`} aria-hidden />
        <span className={`color-name fg-${value}`}>{COLOR_LABELS[value]}</span>
        <ChevronDown className="color-chevron" aria-hidden />
      </button>
      {open &&
        createPortal(
          <div
            ref={list}
            role="listbox"
            aria-label={label}
            data-nested-pop
            className="popover color-menu"
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: WIDTH }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "ArrowDown") (e.preventDefault(), move(1));
              else if (e.key === "ArrowUp") (e.preventDefault(), move(-1));
              else if (e.key === "Escape" || e.key === "Tab") (e.preventDefault(), close());
            }}
          >
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="option"
                aria-selected={c === value}
                className="color-option"
                onClick={() => {
                  if (c !== value) onChange(c);
                  close();
                }}
              >
                <span className={`color-swatch c-${c}`} aria-hidden />
                <span className={`color-name fg-${c}`}>{COLOR_LABELS[c]}</span>
                <span className="color-check" aria-hidden>{c === value && <Check />}</span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
