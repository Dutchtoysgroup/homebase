"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { RONDLEIDING, t } from "@/lib/teksten";
import { finishTourAction } from "@/app/actions";
import { inDesktopShell } from "@/lib/desktop-client";
import { isTextField } from "@/lib/undo-stack";
import { PerApparaat } from "./PerApparaat";

/**
 * De korte rondleiding (R4): bij het eerste bezoek een paar stappen langs de zijbalk. Blokkeert niets: je kunt
 * gewoon doorklikken, en Esc of Overslaan sluit hem. Opnieuw starten kan in de Gids. Op een telefoon (zijbalk dicht)
 * staan de stappen midden in beeld.
 */

// Op een telefoon staat de zijbalk achter de menuknop: dan wijzen we die aan.
const MENU = ".mobile-bar .menu-btn";
const ONDERBALK = ".onderbalk button";
const TARGETS: Record<string, string[]> = {
  menu: [ONDERBALK, MENU],
  "mijn-werk": ['.sidebar a[href="/mijn-werk"]', MENU],
  borden: ['.sidebar a[href="/borden"]', MENU],
  zoeken: [".sidebar .search-link", MENU],
  meldingen: [".sidebar .bell", ".mobile-bar .bell"],
  // De eerste sectie van een team, niet Favorieten. Zit je nog in geen team, dan Privé.
  teams: ['.sidebar .side-section:has(> h4 a[href^="/ruimte/"])', ".sidebar .side-section:has(> h4 .add-btn)", MENU],
  app: ['.sidebar a[href="/download"]', MENU],
  gids: ['.sidebar a[href="/gids"]', MENU],
  feedback: ['[data-tour="feedback"]', MENU],
};

function findTarget(doel: string): DOMRect | null {
  for (const sel of TARGETS[doel] ?? []) {
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight) return r;
    }
  }
  return null;
}

const CARD_W = 320;
const GAP = 12;

/** Op een telefoon zit de zijbalk achter het menu: één stap wijst dat aan, in plaats van zes keer dezelfde knop (MOB-17). */
const TELEFOON = ["", "mijn-werk", "menu", "meldingen"];
type TourStap = (typeof RONDLEIDING)[number];
const stappen = (): TourStap[] => {
  // In de app zelf hoeft niemand de app nog te vinden.
  if (typeof window === "undefined" || !window.matchMedia("(max-width: 760px)").matches) return RONDLEIDING.filter((s) => s.doel !== "app" || !inDesktopShell());
  return TELEFOON.map((doel) => doel === "menu"
    ? { doel, titel: t("tour.telefoon.menu"), tekst: t("tour.telefoon.menuTekst") }
    : doel === "mijn-werk" ? { doel: "", titel: "Mijn werk", tekst: t("tour.telefoon.mijnWerk") } : RONDLEIDING.find((s) => s.doel === doel)!);
};

/** Waar je was, tot je dit tabblad sluit: na herladen gaat de rondleiding daar verder. */
const STAP_KEY = "homebase:rondleiding-stap";
const bewaardeStap = (n: number) => {
  try {
    const s = Number(sessionStorage.getItem(STAP_KEY));
    return Number.isInteger(s) && s > 0 && s < n ? s : 0;
  } catch {
    return 0;
  }
};
const bewaarStap = (s: number | null) => {
  try {
    if (s === null) sessionStorage.removeItem(STAP_KEY);
    else sessionStorage.setItem(STAP_KEY, String(s));
  } catch { /* geen opslag (privévenster): dan begint hij vooraan */ }
};

export function Tour({ start }: { start: boolean }) {
  const [step, setStep] = useState<number | null>(null);
  const [lijst, setLijst] = useState<TourStap[]>([...RONDLEIDING]);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const primary = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!start) return;
    const id = window.setTimeout(() => {
      const l = stappen();
      setLijst(l);
      setStep(bewaardeStap(l.length));
    }, 900);
    return () => window.clearTimeout(id);
  }, [start]);

  const measure = useCallback(() => {
    if (step === null) return;
    const doel = lijst[step]?.doel ?? "";
    if (doel) {
      // Zorg dat het doel in beeld is (een lange zijbalk scrolt).
      const el = (TARGETS[doel] ?? []).map((s) => document.querySelector<HTMLElement>(s)).find((e) => e && e.offsetParent !== null);
      el?.scrollIntoView({ block: "nearest" });
    }
    setRect(doel ? findTarget(doel) : null);
  }, [step, lijst]);

  useLayoutEffect(() => {
    measure();
    if (step === null) return;
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [measure, step]);

  useEffect(() => {
    if (step === null) return;
    bewaarStap(step);
    // Staat de cursor al ergens in een veld (Mijn werk van een nieuwe collega), dan blijft hij daar.
    if (!isTextField(document.activeElement)) primary.current?.focus({ preventScroll: true });
  }, [step]);

  const finish = useCallback(() => {
    setStep(null);
    bewaarStap(null);
    void finishTourAction().catch(() => {});
  }, []);

  useEffect(() => {
    if (step === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return finish();
      // In een invoerveld (of een keuzelijst) zijn de pijltjes van het veld.
      if (isTextField(e.target) || (e.target as HTMLElement).tagName === "SELECT") return;
      if (e.key === "ArrowRight") setStep((s) => (s === null ? s : Math.min(s + 1, lijst.length - 1)));
      else if (e.key === "ArrowLeft") setStep((s) => (s === null ? s : Math.max(s - 1, 0)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, finish, lijst]);

  if (step === null) return null;
  const s = lijst[step]!;
  const last = step === lijst.length - 1;

  // Kaartje rechts van het doel als dat past, anders eronder; zonder doel in het midden.
  let style: React.CSSProperties;
  if (rect) {
    const w = Math.min(CARD_W, window.innerWidth - 24);
    if (rect.right + GAP + w < window.innerWidth - 12) {
      style = { left: rect.right + GAP, top: Math.max(12, Math.min(rect.top - 8, window.innerHeight - 220)), width: w };
    } else {
      style = { left: Math.max(12, Math.min(rect.left, window.innerWidth - w - 12)), top: Math.min(rect.bottom + GAP, window.innerHeight - 220), width: w };
    }
  } else {
    style = { left: "50%", top: "50%", transform: "translate(-50%, -50%)", width: Math.min(CARD_W + 40, window.innerWidth - 24) };
  }

  return (
    <>
      {rect ? (
        <div className="tour-spot" aria-hidden style={{ left: rect.left - 4, top: rect.top - 4, width: rect.width + 8, height: rect.height + 8 }} />
      ) : (
        <div className="tour-dim" aria-hidden />
      )}
      <div className="tour-card" role="dialog" aria-labelledby="tour-title" aria-describedby="tour-text" style={style}>
        <button type="button" className="icon-btn tour-close" aria-label={t("tour.overslaan")} onClick={finish}>
          <X aria-hidden />
        </button>
        <p className="tour-count">{t("tour.stap", { n: step + 1, totaal: lijst.length })}</p>
        <h2 id="tour-title">{s.titel}</h2>
        <p id="tour-text"><PerApparaat muis={s.tekst} touch={s.touch} /></p>
        <div className="tour-actions">
          {step === 0 ? (
            <button type="button" className="btn ghost small" onClick={finish}>{t("tour.overslaan")}</button>
          ) : (
            <button type="button" className="btn ghost small" onClick={() => setStep(step - 1)}>{t("tour.vorige")}</button>
          )}
          <button ref={primary} type="button" className="btn primary small" onClick={() => (last ? finish() : setStep(step + 1))}>
            {last ? t("tour.klaar") : t("tour.volgende")}
          </button>
        </div>
      </div>
    </>
  );
}
