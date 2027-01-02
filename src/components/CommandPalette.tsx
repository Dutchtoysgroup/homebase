"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Search } from "lucide-react";
import { commando, toonToets, type Commando } from "@/lib/commandos";
import { moetConceptMelden, wisConcept } from "@/lib/concept";
import { actiesHier, type KnownTarget } from "@/lib/palette-local";
import { schermActies, type SchermActies } from "@/lib/scherm-context";
import { t } from "@/lib/teksten";
import { kanNu, opMac, useCommando } from "./Toetsen";
import { showToast } from "./Toast";

/** Waar Snel vastleggen heen gaat: met het open item of het bord als context en de weg terug (BO-10). */
function vastleggenHref(): string {
  const params = new URLSearchParams();
  const item = new URLSearchParams(window.location.search).get("item");
  if (item) params.set("item", item);
  const bord = schermActies(document.activeElement as HTMLElement | null).bord;
  if (!item && bord?.groepen.length) params.set("bord", bord.id);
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

// Het toetsenbord en de context blijven altijd bereikbaar. Alleen een open palet
// heeft zoekresultaten, borden, invoerregels en de lijst met acties nodig.
export type PaletContext = { boardId?: string; itemId?: string; hier: Commando[]; acties: SchermActies };
const laad = () => import("./PaletteDialog");
const bereidVoor = () => { void laad().catch(() => {}); };

export function CommandPalette({ known = [], beheerder = false }: { known?: KnownTarget[]; beheerder?: boolean }) {
  const router = useRouter();
  const weergave = useToetsWeergave();
  const [ctx, setCtx] = useState<PaletContext | null>(null);
  const [Dialog, setDialog] = useState<typeof import("./PaletteDialog").PaletteDialog>();
  const [start, setStart] = useState("");
  const focus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!ctx || Dialog) return;
    let actief = true;
    laad().then(({ PaletteDialog }) => {
      if (actief) setDialog(() => PaletteDialog);
    }, () => {
      if (!actief) return;
      setCtx(null);
      showToast(t("palet.ladenMislukt"));
    });
    return () => { actief = false; };
  }, [ctx, Dialog]);

  useEffect(() => {
    const open = () => {
      const a = document.activeElement as HTMLElement | null;
      if (a?.closest(".palette")) return;
      focus.current = a && a !== document.body ? a : null;
      const boardId = /^\/p\/([0-9a-f-]{36})/.exec(window.location.pathname)?.[1];
      const itemId = new URLSearchParams(window.location.search).get("item") ?? undefined;
      // Snel vastleggen telt alleen met een open item als actie van dit scherm.
      const hier = actiesHier(kanNu).filter((c) => c.id !== "maak.vastleggen" || itemId);
      setStart("");
      setCtx({ boardId, itemId, hier, acties: schermActies(a) });
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (ctx) setCtx(null);
        else open();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("homebase:search", open);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("homebase:search", open);
    };
  }, [ctx]);

  // Na Escape of een actie terug naar de gekozen regel of cel.
  useLayoutEffect(() => {
    if (ctx) return;
    const terug = focus.current;
    focus.current = null;
    if (terug?.isConnected && (!document.activeElement || document.activeElement === document.body)) terug.focus({ preventScroll: true });
  }, [ctx]);

  // T, het desktopmenu en Ctrl+K: Snel vastleggen neemt het open item en de weg terug mee (BO-10). Een scherm met een
  // eigen invoerregel (Notities) meldt zich later aan en gaat dus voor.
  useCommando("maak.vastleggen", () => router.push(vastleggenHref()));

  // Terug uit Snel vastleggen met tekst die je nog niet bewaarde (NT-11): dat zeggen, met de weg terug en weggooien.
  useEffect(() => {
    if (!moetConceptMelden()) return;
    showToast(t("concept.bewaard"), { actions: [
      { label: t("concept.verder"), run: () => router.push(vastleggenHref()) },
      { label: t("concept.weg"), run: () => { wisConcept(); showToast(t("concept.weggegooid")); } },
    ] });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- één keer na het laden
  }, []);

  if (!ctx) return null;
  const sluit = () => setCtx(null);
  if (Dialog) return <Dialog {...{ known, beheerder, ctx, weergave, start, sluit }} />;

  // Ook bij een trage eerste download kun je direct typen of een lijst plakken.
  return (
    <div className="palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && sluit()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={t("palet.titel")} aria-busy="true">
        <div className="palette-input">
          <Search aria-hidden />
          <input autoFocus autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
            placeholder={t("palet.placeholder")} aria-label={t("palet.placeholder")}
            onChange={(e) => setStart(e.currentTarget.value)}
            onKeyDown={(e) => { if (e.key === "Escape") sluit(); }}
            onPaste={(e) => {
              const tekst = e.clipboardData.getData("text/plain");
              if (/[\r\n]/.test(tekst.trim())) {
                e.preventDefault();
                setStart(tekst);
              }
            }}
          />
        </div>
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
      onPointerEnter={bereidVoor}
      onFocus={bereidVoor}
      onClick={() => window.dispatchEvent(new Event("homebase:search"))}
    >
      <Search className="icon" aria-hidden /> {t("palet.zoeken")} {weergave && <kbd>{toonToets(toets, mac).join(mac ? "" : " ")}</kbd>}
    </button>
  );
}
