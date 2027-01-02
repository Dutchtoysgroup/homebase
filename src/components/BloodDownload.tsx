"use client";

import { Download } from "lucide-react";
import { useComputer } from "@/lib/computer";
import type { DesktopRelease } from "@/lib/desktop";
import { t } from "@/lib/teksten";

const NAMES = { mac: "macOS", windows: "Windows" } as const;

/** De downloadknop voor Homebase Blood, voor het besturingssysteem van deze computer (downloadpagina en upgradepagina). */
export function BloodDownload({ release }: { release: DesktopRelease }) {
  const computer = useComputer();
  const os = computer?.os === "windows" ? "windows" : "mac";
  const other = os === "mac" ? "windows" : "mac";
  if (computer?.fits === false) return <p>{t("download.pastNiet")}</p>;
  return (
    <div className="blood-download" style={{ visibility: computer ? undefined : "hidden" }}>
      <div className="row">
        {release.available[os]
          ? <a className="btn primary" href={release.downloads[os]}><Download aria-hidden /> {t("download.voor", { os: NAMES[os] })}</a>
          : <span className="muted">{t("download.bouwt")}</span>}
        {release.available[other] && <a className="btn ghost" href={release.downloads[other]}>{t("download.ook", { os: NAMES[other] })}</a>}
      </div>
      <p className="muted">{t(os === "mac" ? "download.mac" : "download.windows")}</p>
    </div>
  );
}
