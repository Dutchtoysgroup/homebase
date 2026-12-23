"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarClock } from "lucide-react";
import { laterFout, laterKeuzes, LATER_MAX_DAGEN, lokaal, lokaalNaarDatum, plusDagen } from "@/lib/inbox-nul-model";
import { t } from "@/lib/teksten";

/**
 * De kiezer voor later (L of H, of de knop Later): snelle keuzes met een cijfer, of een eigen moment, met standaard
 * aangevinkt "of eerder als er iets gebeurt". Esc sluit; de Inbox zet de focus daarna terug op de regel.
 */
export function LaterKiezer({ anker, titel, deadline = null, onKies, onSluit }: { anker: HTMLElement | null; titel: string; deadline?: string | null; onKies: (tot: string, ofEerder: boolean) => void; onSluit: () => void }) {
  const keuzes = useMemo(() => laterKeuzes(new Date(), deadline), [deadline]);
  const [ofEerder, setOfEerder] = useState(true);
  const [eigen, setEigen] = useState(false);
  const [moment, setMoment] = useState(() => `${plusDagen(lokaal(new Date()).dag, 1)}T09:00`);
  const [fout, setFout] = useState<string | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const paneel = useRef<HTMLDivElement>(null);
  const knoppen = useRef<(HTMLButtonElement | null)[]>([]);

  useLayoutEffect(() => {
    const plaats = () => {
      const breed = 300;
      const r = anker?.getBoundingClientRect();
      const h = paneel.current?.offsetHeight ?? 320;
      if (!r || window.innerWidth < 640) return setPos(null);
      const left = Math.max(8, Math.min(r.right - breed, window.innerWidth - breed - 8));
      const onder = r.bottom + 4;
      setPos({ top: onder + h > window.innerHeight - 8 && r.top - h - 4 > 8 ? r.top - h - 4 : onder, left });
    };
    plaats();
    window.addEventListener("resize", plaats);
    return () => window.removeEventListener("resize", plaats);
  }, [anker, eigen]);

  useEffect(() => {
    knoppen.current[0]?.focus();
    const buiten = (e: MouseEvent) => {
      if (!paneel.current?.contains(e.target as Node)) onSluit();
    };
    document.addEventListener("mousedown", buiten);
    return () => document.removeEventListener("mousedown", buiten);
  }, [onSluit]);

  const zetEigen = () => {
    const [dag, tijd] = moment.split("T");
    if (!dag || !tijd) return setFout(t("inboxNul.later.ongeldig"));
    const tot = lokaalNaarDatum(dag, tijd.slice(0, 5)).toISOString();
    const f = laterFout(tot);
    if (f) return setFout(f);
    onKies(tot, ofEerder);
  };

  const opToets = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      if (eigen) return setEigen(false);
      return onSluit();
    }
    const doel = e.target as HTMLElement;
    if (doel.closest("input")) return;
    const i = knoppen.current.findIndex((b) => b === document.activeElement);
    if (e.key === "ArrowDown" || e.key === "j") {
      e.preventDefault();
      knoppen.current[Math.min(knoppen.current.length - 1, i + 1)]?.focus();
    } else if (e.key === "ArrowUp" || e.key === "k") {
      e.preventDefault();
      knoppen.current[Math.max(0, i - 1)]?.focus();
    } else if (/^[1-9]$/.test(e.key)) {
      const n = Number(e.key) - 1;
      e.preventDefault();
      if (n < keuzes.length) onKies(keuzes[n].tot, ofEerder);
      else if (n === keuzes.length) setEigen(true);
    }
  };

  const nu = lokaal(new Date());
  const max = `${plusDagen(nu.dag, LATER_MAX_DAGEN)}T23:59`;

  return createPortal(
    <div
      ref={paneel}
      role="dialog"
      aria-label={t("inboxNul.later.titel", { titel })}
      className={"popover inul-later" + (pos ? "" : " inul-later-blad")}
      style={pos ? { top: pos.top, left: pos.left } : undefined}
      onKeyDown={opToets}
    >
      <div className="inul-later-kop">{t("inboxNul.later.kop")}</div>
      <div className="menu" role="group">
        {keuzes.map((k, i) => (
          <button key={k.key} ref={(el) => { knoppen.current[i] = el; }} type="button" className="menu-item inul-later-keuze" onClick={() => onKies(k.tot, ofEerder)}>
            <kbd aria-hidden>{i + 1}</kbd>
            <span className="inul-later-label">{k.label}</span>
            <span className="inul-later-wanneer">{k.wanneer}</span>
          </button>
        ))}
        <button ref={(el) => { knoppen.current[keuzes.length] = el; }} type="button" className="menu-item inul-later-keuze" aria-expanded={eigen} onClick={() => setEigen((x) => !x)}>
          <kbd aria-hidden>{keuzes.length + 1}</kbd>
          <span className="inul-later-label">{t("inboxNul.later.eigen")}</span>
          <CalendarClock aria-hidden className="inul-later-wanneer" />
        </button>
      </div>
      {eigen && (
        <form
          className="inul-later-eigen"
          onSubmit={(e) => {
            e.preventDefault();
            zetEigen();
          }}
        >
          <input
            type="datetime-local"
            value={moment}
            min={`${nu.dag}T${nu.tijd}`}
            max={max}
            onChange={(e) => {
              setMoment(e.target.value);
              setFout(null);
            }}
            aria-label={t("inboxNul.later.eigen")}
            autoFocus
          />
          <button type="submit" className="btn primary small">{t("inboxNul.later.zetten")}</button>
          {fout && <p className="inul-later-fout" role="alert">{fout}</p>}
        </form>
      )}
      <label className="inul-later-eerder">
        <input type="checkbox" checked={ofEerder} onChange={(e) => setOfEerder(e.target.checked)} /> {t("inboxNul.later.ofEerder")}
      </label>
    </div>,
    document.body,
  );
}
