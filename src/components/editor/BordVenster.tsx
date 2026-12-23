"use client";

import Link from "next/link";
import { flushSync } from "react-dom";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { LabsLabel, LabsRegel } from "@/components/Labs";
import { bewaarVenster, isTeHoog, leesVenster } from "@/lib/bord-venster";
import { t } from "@/lib/teksten";

/**
 * Een bord op een pagina als venster (Labs `bord-venster`; docs/ux-visie.md 2.4): de kop en ongeveer tien rijen, met
 * eronder "Alle 58 items tonen" en "Bord openen". Het bord zelf verandert niet: het is hetzelfde bord, alleen niet
 * meteen in zijn volle lengte. Wat je kiest, onthoudt dit apparaat per bord.
 */
export function BordVenster({ id, aantal, children }: { id: string; aantal: number; children: ReactNode }) {
  const [open, setOpen] = useState(() => leesVenster(id));
  const [hoog, setHoog] = useState(false);
  const kader = useRef<HTMLDivElement>(null);
  const inhoud = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = inhoud.current;
    if (!el) return;
    const o = new ResizeObserver(() => {
      // Meteen, vóór het tekenen: anders staat een lang bord er één tel in zijn volle lengte.
      const h = isTeHoog(el.offsetHeight);
      flushSync(() => setHoog(h));
    });
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const klein = hoog && !open;
  const kies = (v: boolean) => {
    setOpen(v);
    bewaarVenster(id, v);
    if (!v) requestAnimationFrame(() => kader.current?.scrollIntoView({ block: "nearest" }));
  };
  return (
    <div className="bord-venster">
      <div
        ref={kader}
        className={"bord-venster-kader" + (klein ? " is-klein" : "")}
        onFocusCapture={(e) => {
          // Met Tab of de pijltjes voorbij de rand: het bord klapt open, zodat de focus nooit onzichtbaar is.
          const onder = kader.current?.getBoundingClientRect().bottom ?? Infinity;
          if (klein && kader.current?.contains(e.target) && e.target.getBoundingClientRect().bottom > onder) setOpen(true);
        }}
      >
        <div ref={inhoud}>{children}</div>
      </div>
      {hoog && (
        <div className="bord-venster-voet">
          <button type="button" className="btn ghost small" aria-expanded={!klein} onClick={() => kies(klein)}>
            {klein ? <ChevronsUpDown aria-hidden /> : <ChevronsDownUp aria-hidden />} {klein ? t("bordVenster.alles", { n: aantal }) : t("bordVenster.kleiner")}
          </button>
          <Link href={`/p/${id}`} className="btn ghost small"><ArrowUpRight aria-hidden /> {t("bordVenster.openen")}</Link>
          <LabsLabel flag="bord-venster" />
        </div>
      )}
      {hoog && <LabsRegel flag="bord-venster" />}
    </div>
  );
}

/**
 * Pas laden als het blok bijna in beeld is, of even later als de rest van de pagina er staat: de kopregel van een
 * dashboard heeft de namen uit alle borden nodig, dus uiteindelijk laadt alles.
 */
export function useBijnaInBeeld(aan: boolean) {
  const [zichtbaar, setZichtbaar] = useState(!aan);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (zichtbaar) return;
    const toon = () => setZichtbaar(true);
    const o = new IntersectionObserver((x) => x.some((e) => e.isIntersecting) && toon(), { rootMargin: "600px 0px" });
    if (ref.current) o.observe(ref.current);
    const later = setTimeout(toon, 2000);
    return () => {
      o.disconnect();
      clearTimeout(later);
    };
  }, [zichtbaar]);
  return { ref, zichtbaar };
}
