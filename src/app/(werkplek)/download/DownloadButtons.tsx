"use client";

import { useEffect, useState } from "react";
import { Apple, Download, ExternalLink, Monitor, RefreshCw } from "lucide-react";
import type { DesktopRelease } from "@/lib/desktop";
import { desktop, desktopVersionFromUA, type UpdateState } from "@/lib/desktop-client";
import { compareVersions } from "@/lib/semver";

type Os = "mac" | "windows" | "other";

function detectOs(): Os {
  const p = `${navigator.platform} ${navigator.userAgent}`.toLowerCase();
  if (p.includes("mac")) return "mac";
  if (p.includes("win")) return "windows";
  return "other";
}

const LABEL: Record<Exclude<Os, "other">, string> = { mac: "macOS", windows: "Windows" };
const NOTE: Record<Exclude<Os, "other">, string> = {
  mac: "macOS 12 of nieuwer, Apple-chip en Intel. Open het bestand en sleep Homebase naar Apps.",
  windows: "Windows 10 of 11 (64-bit). Open het bestand; Homebase installeert zich en start meteen.",
};

export function DownloadButtons({ release }: { release: DesktopRelease }) {
  const [os, setOs] = useState<Os>("other");
  const [inApp, setInApp] = useState<string | null>(null);
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    setOs(detectOs());
    setInApp(desktopVersionFromUA());
  }, []);

  if (inApp) {
    const bridge = desktop();
    const behind = release.version ? compareVersions(inApp, release.version) < 0 : false;
    return (
      <section className="download-card">
        <Monitor aria-hidden className="download-icon" />
        <div>
          <h2>Je gebruikt de app</h2>
          <p className="muted">Versie {inApp}{release.version ? (behind ? ` — versie ${release.version} is beschikbaar.` : " — dit is de nieuwste versie.") : "."}</p>
          {state?.status === "ready" && bridge ? (
            <button type="button" className="btn primary" onClick={() => void bridge.installUpdate()}><RefreshCw aria-hidden /> Nu herstarten en bijwerken</button>
          ) : bridge ? (
            <button type="button" className="btn" onClick={() => void bridge.checkForUpdates().then(setState)}>
              <RefreshCw aria-hidden /> {state?.status === "checking" || state?.status === "downloading" ? "Bezig…" : "Controleren op updates"}
            </button>
          ) : null}
          {state?.status === "none" && <p className="muted pop-note">Je hebt de nieuwste versie.</p>}
          {state?.status === "error" && <p className="muted pop-note">Controleren lukte niet: {state.message}</p>}
        </div>
      </section>
    );
  }

  if (!release.version) {
    return <div className="empty-state">De app is nog niet uitgebracht. Kom later terug.</div>;
  }

  const primary: Exclude<Os, "other"> = os === "windows" ? "windows" : "mac";
  const other: Exclude<Os, "other"> = primary === "mac" ? "windows" : "mac";
  const Icon = primary === "mac" ? Apple : Monitor;
  return (
    <>
      <section className="download-card">
        <Icon aria-hidden className="download-icon" />
        <div>
          <h2>Homebase voor {LABEL[primary]}</h2>
          <p className="muted">{NOTE[primary]}</p>
          {release.available[primary] ? (
            <a className="btn primary" href={release.downloads[primary]}><Download aria-hidden /> Downloaden voor {LABEL[primary]}</a>
          ) : (
            <p className="muted">Deze versie wordt nog gebouwd; probeer het over een paar minuten opnieuw.</p>
          )}
          <p className="muted download-meta">
            Versie {release.version}
            {release.publishedAt && <> · {new Date(release.publishedAt).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" })}</>}
            {" · "}<a href={release.notesUrl} target="_blank" rel="noopener noreferrer">Wat is er nieuw <ExternalLink aria-hidden className="inline-icon" /></a>
          </p>
        </div>
      </section>
      {release.available[other] && (
        <p className="muted">
          Op {LABEL[other]}? <a href={release.downloads[other]}>Download voor {LABEL[other]}</a>.
        </p>
      )}
    </>
  );
}
