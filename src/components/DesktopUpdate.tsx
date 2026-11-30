"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download, RefreshCw, X } from "lucide-react";
import { compareVersions } from "@/lib/semver";
import { desktop, desktopVersionFromUA, type UpdateState } from "@/lib/desktop-client";

/**
 * Melding in de desktop-app als er een nieuwere versie is. De app werkt zichzelf bij op de achtergrond; deze balk
 * laat zien hoe ver dat is en biedt "Nu herstarten" zodra de nieuwe versie klaarstaat. Oude apps zonder brug krijgen
 * een link naar de downloadpagina. In de browser verschijnt niets.
 */
export function DesktopUpdate() {
  const [current, setCurrent] = useState<string | null>(null);
  const [latest, setLatest] = useState<string | null>(null);
  const [state, setState] = useState<UpdateState | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const v = desktopVersionFromUA();
    if (!v) return;
    setCurrent(v);
    const load = () =>
      fetch("/api/desktop/latest")
        .then((r) => r.json())
        .then((d: { version: string | null }) => setLatest(d.version))
        .catch(() => {});
    load();
    const t = setInterval(load, 30 * 60 * 1000);
    const bridge = desktop();
    let off: (() => void) | undefined;
    if (bridge) {
      void bridge.getUpdateState().then(setState).catch(() => {});
      off = bridge.onUpdate(setState);
    }
    return () => {
      clearInterval(t);
      off?.();
    };
  }, []);

  if (!current || hidden) return null;
  const bridge = desktop();
  const ready = state?.status === "ready";
  const behind = latest ? compareVersions(current, latest) < 0 : false;
  if (!ready && !behind) return null;

  // Alleen bij "beschikbaar", "downloaden" en "klaar" gaat state.version over de nieuwe versie; bij "geen update",
  // "controleren" of een fout is het de versie van de app zelf. Dan geldt de nieuwste release.
  const updating = state?.status === "available" || state?.status === "downloading" || ready;
  const target = (updating && state?.version) || latest;
  return (
    <div className="desktop-update" role="status">
      <RefreshCw aria-hidden className={state?.status === "downloading" ? "spin" : undefined} />
      <span className="grow">
        {ready
          ? <>Versie {target} van de Homebase-app staat klaar.</>
          : state?.status === "downloading"
            ? <>Nieuwe versie {target} wordt gedownload{typeof state.percent === "number" ? ` (${state.percent}%)` : ""}…</>
            : <>Je gebruikt een oude versie van de Homebase-app ({current}). Versie {target} is beschikbaar.</>}
      </span>
      {ready && bridge && (
        <button type="button" className="btn small primary" onClick={() => void bridge.installUpdate()}>
          Nu herstarten
        </button>
      )}
      {!ready && bridge && state?.status !== "downloading" && (
        <button type="button" className="btn small" onClick={() => void bridge.checkForUpdates().then(setState)}>
          Bijwerken
        </button>
      )}
      {!bridge && (
        <Link href="/download" className="btn small"><Download aria-hidden /> Downloaden</Link>
      )}
      <button type="button" className="icon-btn" aria-label="Melding sluiten" onClick={() => setHidden(true)}><X aria-hidden /></button>
    </div>
  );
}
