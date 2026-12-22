"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { PanelRight, SquareArrowOutUpRight } from "lucide-react";
import { verwijzingKaartAction } from "@/app/actions";
import { formatDay } from "@/lib/datum";
import { t } from "@/lib/teksten";
import type { VerwijzingKaart as Kaart } from "@/lib/verwijzen-model";
import type { Option } from "@/lib/db-model";
import { Chip } from "@/components/database/cells";

/** Even wachten voor openen en sluiten, zodat er niets opspringt als je met de muis over de tekst gaat. */
const OPEN_NA = 350;
const DICHT_NA = 200;
/** Zolang geldt "je bent aan het typen": dan opent de kaart alleen met Ctrl of Cmd erbij. */
const TYPT = 2000;
const BREED = 300;

/**
 * De kaart bij een verwijzing (Labs): status, eigenaar en deadline van een item, of waar een pagina staat en wie hem het
 * laatst bijwerkte. Met de muis, met Tab, of met Ctrl/Cmd als de cursor naast de verwijzing staat. De tekst krijgt nooit
 * de focus kwijt; tikken op een telefoon opent gewoon.
 */
export function VerwijzingKaart({ wrap, naastCursor }: { wrap: RefObject<HTMLDivElement | null>; naastCursor: () => string | null }) {
  const [open, setOpen] = useState<{ id: string; label: string; top: number; left: number; onder: boolean } | null>(null);
  const [kaart, setKaart] = useState<Kaart | null | undefined>(undefined);
  const panel = useRef<HTMLDivElement>(null);
  const naast = useRef(naastCursor);
  naast.current = naastCursor;
  const pathname = usePathname();
  const params = useSearchParams();
  const openId = open?.id;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let getypt = 0;
    const chipVan = (x: EventTarget | null) => (x instanceof Element ? x.closest<HTMLElement>("[data-verwijzing]") : null);
    const toon = (chip: HTMLElement, na: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!chip.isConnected || document.querySelector(".bn-suggestion-menu")) return;
        const r = chip.getClientRects()[0] ?? chip.getBoundingClientRect();
        const onder = r.bottom + 190 < window.innerHeight || r.top < 190;
        setOpen({
          id: chip.dataset.verwijzing!,
          label: chip.dataset.verwijzingLabel ?? "",
          top: onder ? r.bottom + 6 : r.top - 6,
          left: Math.max(8, Math.min(r.left, window.innerWidth - BREED - 8)),
          onder,
        });
      }, na);
    };
    const dicht = (na = 0) => {
      clearTimeout(timer);
      timer = setTimeout(() => setOpen(null), na);
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (panel.current?.contains(e.target as Node)) return clearTimeout(timer);
      const chip = chipVan(e.target);
      if (!chip || !el.contains(chip)) return dicht(DICHT_NA);
      if (Date.now() - getypt < TYPT && !e.ctrlKey && !e.metaKey) return;
      toon(chip, OPEN_NA);
    };
    const focus = (e: FocusEvent) => {
      const chip = chipVan(e.target);
      if (chip && el.contains(chip) && (e.target as Element).matches(":focus-visible")) toon(chip, 0);
    };
    const toets = (e: KeyboardEvent) => {
      if (e.key === "Escape" && panel.current) {
        // Alleen de kaart dicht, niet ook het venster eromheen.
        e.stopPropagation();
        return dicht();
      }
      if (panel.current?.contains(e.target as Node)) return;
      if (e.key === "Control" || e.key === "Meta") {
        const id = !e.repeat && el.contains(e.target as Node) ? naast.current() : null;
        const chip = id && el.querySelector<HTMLElement>(`[data-verwijzing="${CSS.escape(id)}"]`);
        if (chip) toon(chip, OPEN_NA);
        return;
      }
      // Een combinatie (Ctrl+B, Ctrl+Enter) of verder typen: de kaart is dan niet bedoeld.
      if (el.contains(e.target as Node) && e.key !== "Tab") {
        getypt = Date.now();
        dicht();
      }
    };
    const weg = () => dicht();
    document.addEventListener("pointerover", over);
    document.addEventListener("keydown", toets, true);
    document.addEventListener("scroll", weg, true);
    el.addEventListener("focusin", focus);
    el.addEventListener("pointerdown", weg);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("keydown", toets, true);
      document.removeEventListener("scroll", weg, true);
      el.removeEventListener("focusin", focus);
      el.removeEventListener("pointerdown", weg);
    };
  }, [wrap]);

  useEffect(() => {
    if (!openId) return;
    let oud = false;
    setKaart(undefined);
    verwijzingKaartAction(openId).then((k) => !oud && setKaart(k), () => !oud && setOpen(null));
    return () => {
      oud = true;
    };
  }, [openId]);

  // Pas tekenen als er iets te tonen is: geen leeg vak dat daarna verspringt.
  if (!open || kaart === undefined) return null;
  const item = kaart?.soort === "item";
  const next = new URLSearchParams(params.toString());
  next.set("item", open.id);
  return createPortal(
    <div ref={panel} className="popover verwijzing-kaart" role="group" aria-label={t("verwijzen.kaart", { titel: kaart?.titel ?? open.label })}
      style={{ top: open.top, left: open.left, width: BREED, ...(!open.onder && { transform: "translateY(-100%)", animation: "none" }) }}>
      {!kaart ? <p className="muted">{t("verwijzen.weg")}</p> : (
        <>
          <p className="muted verwijzing-plek">{kaart.plek}</p>
          <p className="verwijzing-titel">{kaart.icon && <span aria-hidden>{kaart.icon} </span>}{kaart.titel}</p>
          {(kaart.status || kaart.klaar || kaart.due || kaart.eigenaren.length > 0) && (
            <p className="verwijzing-meta">
              {kaart.status ? <Chip option={{ name: kaart.status.name, color: kaart.status.color as Option["color"] }} /> : kaart.klaar && <span>{t("verwijzen.klaar")}</span>}
              {kaart.due && <span className="muted">{formatDay(kaart.due)}</span>}
              {kaart.eigenaren.length > 0 && <span className="muted">{kaart.eigenaren.join(", ")}</span>}
            </p>
          )}
          {kaart.bijgewerkt && (
            <p className="muted verwijzing-meta">
              {t(kaart.door ? "verwijzen.bijgewerkt" : "verwijzen.bijgewerktOp", { dag: formatDay(kaart.bijgewerkt, { inZin: true, tijd: "vandaag" }), naam: kaart.door ?? "" })}
            </p>
          )}
          <Link className="btn small" href={item ? `${pathname}?${next}` : `/p/${kaart.id}`} scroll={!item} onClick={() => setOpen(null)}>
            {item ? <PanelRight aria-hidden /> : <SquareArrowOutUpRight aria-hidden />} {t(item ? "verwijzen.openPaneel" : "verwijzen.open")}
          </Link>
        </>
      )}
    </div>,
    document.body,
  );
}
