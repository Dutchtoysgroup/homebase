"use client";

import { visibleInterval } from "@/lib/visible-interval";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Download, RefreshCw, X } from "lucide-react";
import { compareVersions } from "@/lib/semver";
import { desktop, desktopVersionFromUA, type UpdateState } from "@/lib/desktop-client";
import { shouldShowUpdate, type UpdateReminder } from "@/lib/update-reminder";

const DISMISSED_KEY = "homebase:update-weggeklikt";
const SHOWN_DAY_KEY = "homebase:update-getoond";

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* privévenster of opslag vol: dan komt de melding hoogstens wat vaker */
  }
}
const day = () => new Date().toLocaleDateString("sv-SE"); // JJJJ-MM-DD in de eigen tijdzone

/**
 * Melding in de desktop-app als er een nieuwere versie is. De app werkt zichzelf bij op de achtergrond; deze balk
 * laat zien hoe ver dat is en biedt "Nu herstarten" zodra de nieuwe versie klaarstaat. Oude apps zonder brug krijgen
 * een link naar de downloadpagina. In de browser verschijnt niets. Hoe vaak de balk komt, stel je in op /instellingen
 * (src/lib/update-reminder.ts).
 */
export function DesktopUpdate({ reminder }: { reminder: UpdateReminder }) {
  const [current, setCurrent] = useState<string | null>(null);
  const [latest, setLatest] = useState<{ version: string | null; versions: string[] } | null>(null);
  const [state, setState] = useState<UpdateState | null>(null);
  const [hidden, setHidden] = useState(false);
  const shown = useRef(false);

  useEffect(() => {
    const v = desktopVersionFromUA();
    if (!v) return;
    setCurrent(v);
    const load = () =>
      fetch("/api/desktop/latest")
        .then((r) => r.json())
        .then((d: { version: string | null; versions?: string[] }) => setLatest({ version: d.version, versions: d.versions ?? [] }))
        .catch(() => {});
    load();
    const stop = visibleInterval(30 * 60 * 1000, load);
    const bridge = desktop();
    let off: (() => void) | undefined;
    if (bridge) {
      void bridge.getUpdateState().then(setState).catch(() => {});
      off = bridge.onUpdate(setState);
    }
    return () => {
      stop();
      off?.();
    };
  }, []);

  // De app zelf houdt zich voor de systeemmelding ook aan de instelling (vanaf 1.9.0; oudere apps slaan dit over).
  useEffect(() => {
    desktop()?.setUpdateReminder?.(reminder);
  }, [reminder]);

  const ready = state?.status === "ready";
  // Alleen bij "beschikbaar", "downloaden" en "klaar" gaat state.version over de nieuwe versie; bij "geen update",
  // "controleren" of een fout is het de versie van de app zelf. Dan geldt de nieuwste release.
  const updating = state?.status === "available" || state?.status === "downloading" || ready;
  const versions = [...(latest?.versions ?? []), ...(latest?.version ? [latest.version] : []), ...(updating && state?.version ? [state.version] : [])];
  const show =
    !!current &&
    !hidden &&
    shouldShowUpdate({ reminder, current, versions, dismissed: read(DISMISSED_KEY), lastShownDay: read(SHOWN_DAY_KEY), today: day(), shownThisSession: shown.current });
  const target = (updating && state?.version) || latest?.version || null;

  useEffect(() => {
    if (!show) return;
    shown.current = true;
    write(SHOWN_DAY_KEY, day());
  }, [show]);

  if (!show || !current) return null;
  const bridge = desktop();
  const newest = versions.reduce((a, b) => (compareVersions(a, b) >= 0 ? a : b), current);
  const dismiss = () => {
    write(DISMISSED_KEY, newest);
    setHidden(true);
  };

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
      <Link href="/instellingen#updates" className="btn small ghost">Hoe vaak?</Link>
      <button type="button" className="icon-btn" aria-label="Melding sluiten" onClick={dismiss}><X aria-hidden /></button>
    </div>
  );
}
