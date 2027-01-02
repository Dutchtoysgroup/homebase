"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { RotateCcw } from "lucide-react";
import { START } from "@/lib/blood-metingen";
import { t } from "@/lib/teksten";

const TOTAL = 2; // seconden op de as
const at = (s: number) => `${(s / TOTAL) * 100}%`;
const nl = (n: number) => n.toLocaleString("nl-NL", { minimumFractionDigits: 2 });

/** Twee starts naast elkaar, in echte tijd. De animatieduur is de gemeten tijd. */
export function Race() {
  const ref = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(0);
  useEffect(() => {
    const io = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setRun(1);
      io.disconnect();
    }, { threshold: 0.6 });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className="up-race">
      <div key={run} data-run={run > 0 || undefined}>
        {(["electron", "blood"] as const).map((app) => (
          <div key={app} className="up-lane" data-app={app} style={{ "--open": `${START.venster[app]}s`, "--content": `${START.inhoud[app]}s`, "--done": `${START.klaar[app]}s` } as CSSProperties}>
            <span>{t(`upgrade.${app}`)}</span>
            <div className="up-time">
              <i className="up-fill" style={{ width: at(START.klaar[app]) }} />
              <i className="up-empty" title={t("upgrade.leeg")} style={{ left: at(START.venster[app]), width: at(START.inhoud[app] - START.venster[app]) }} />
              <b className="up-mark" data-at="open" style={{ left: at(START.venster[app]) }}>{t("upgrade.venster")} {nl(START.venster[app])} s</b>
              <b className="up-mark" data-at="done" style={{ left: at(START.klaar[app]) }}>{t("upgrade.klaar")} {nl(START.klaar[app])} s</b>
            </div>
          </div>
        ))}
      </div>
      <div className="up-axis" aria-hidden>{[0, 0.5, 1, 1.5, 2].map((s) => <span key={s} style={{ left: at(s) }}>{s.toLocaleString("nl-NL")} s</span>)}</div>
      <div className="up-key"><span><i /> {t("upgrade.leeg")}</span>
        <button type="button" className="btn small" onClick={() => setRun((n) => n + 1)}><RotateCcw aria-hidden /> {t("upgrade.opnieuw")}</button>
      </div>
    </div>
  );
}
