"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, Monitor, RefreshCw } from "lucide-react";
import { BloodDownload } from "@/components/BloodDownload";
import { t } from "@/lib/teksten";
import type { DesktopRelease } from "@/lib/desktop";
import { desktop, desktopVersionFromUA, type UpdateState } from "@/lib/desktop-client";
import { compareVersions } from "@/lib/semver";

export function DownloadButtons({ release }: { release: DesktopRelease }) {
  const [inApp, setInApp] = useState<string | null>(null);
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    // In de Electron-app bied je Homebase Blood aan; alleen Blood laat hier de eigen versie zien.
    if (/HomebaseBlood\//.test(navigator.userAgent)) setInApp(desktopVersionFromUA());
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

  return (
    <section className="download-card">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/blood/icon-192.png" alt="" width={56} height={56} />
      <div>
        <h2>{t("blood.naam")}</h2>
        <BloodDownload release={release} />
        <p className="muted download-meta">
          {release.version && <>Versie {release.version}</>}
          {release.publishedAt && <> · {new Date(release.publishedAt).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" })}</>}
          {" · "}<a href={release.notesUrl} target="_blank" rel="noopener noreferrer">Wat is er nieuw <ExternalLink aria-hidden className="inline-icon" /></a>
          {" · "}<Link href="/upgrade">{t("download.waarom")}</Link>
        </p>
      </div>
    </section>
  );
}
