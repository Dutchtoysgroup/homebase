"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { desktop, desktopVersionFromUA, type UpdateState } from "@/lib/desktop-client";
import { t } from "@/lib/teksten";
import { updateStatusText } from "@/lib/update-status";

/**
 * Instellingen: welke versie van Homebase je gebruikt, en in de Windows- of macOS-app ook de versie van de app met een
 * knop om op updates te controleren (#46). Staat binnen het instellingenformulier, dus elke knop is type="button".
 */
export function VersionSettings({ version }: { version: string }) {
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [bridged, setBridged] = useState(false);
  const [state, setState] = useState<UpdateState | null>(null);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    setAppVersion(desktopVersionFromUA());
    const bridge = desktop();
    if (!bridge) return;
    setBridged(true);
    void bridge.getUpdateState().then(setState).catch(() => {});
    return bridge.onUpdate(setState);
  }, []);

  const check = async () => {
    setBusy(true);
    try {
      setState((await desktop()?.checkForUpdates()) ?? null);
    } catch {
      setState({ status: "error" });
    } finally {
      setChecked(true);
      setBusy(false);
    }
  };

  const ready = state?.status === "ready";
  const downloading = state?.status === "available" || state?.status === "downloading";
  const status = busy ? null : updateStatusText(state, checked);

  return (
    <div className="version-settings">
      <dl>
        <div>
          <dt>{t("versie.homebase")}</dt>
          <dd>{version}</dd>
        </div>
        {appVersion && (
          <div>
            <dt>{t("versie.app")}</dt>
            <dd>{appVersion}</dd>
          </div>
        )}
      </dl>
      {bridged && (
        <div className="version-check">
          {ready ? (
            <button type="button" className="btn primary" onClick={() => void desktop()?.installUpdate()}>{t("versie.herstarten")}</button>
          ) : (
            <button type="button" className="btn" disabled={busy || downloading} onClick={() => void check()}>
              {t(busy ? "versie.bezig" : "versie.controleren")}
            </button>
          )}
          <span className="muted" role="status">{status}</span>
        </div>
      )}
      {/* Heel oude apps kunnen niet zelf controleren: die halen de nieuwe versie van de downloadpagina. */}
      {appVersion && !bridged && <Link href="/download" className="btn">{t("versie.downloadpagina")}</Link>}
    </div>
  );
}
