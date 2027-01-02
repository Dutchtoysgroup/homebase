"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, X } from "lucide-react";
import { useComputer } from "@/lib/computer";
import { t } from "@/lib/teksten";

const KEY = "homebase:blood-balk-weg";
const today = () => new Date().toLocaleDateString("sv-SE");

/**
 * Overstappen op Homebase Blood. In de Electron-app komt de balk elke dag terug, want die app wordt straks niet meer
 * ondersteund; in de browser is wegklikken genoeg. In Blood zelf en op telefoons staat hij er niet.
 */
export function UpgradeBanner() {
  const computer = useComputer();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const electron = typeof navigator !== "undefined" && navigator.userAgent.includes("HomebaseDesktop/");

  useEffect(() => {
    if (navigator.userAgent.includes("HomebaseBlood/")) return;
    let closed: string | null = null;
    try { closed = localStorage.getItem(KEY); } catch { /* geen opslag: dan komt de balk gewoon terug */ }
    setOpen(electron ? closed !== today() : !closed);
  }, [electron]);

  if (!open || !computer || computer.os === "other" || path === "/upgrade" || path === "/download") return null;
  const fits = computer.fits !== false;
  if (!fits && !electron) return null; // in de browser werken is hier al het beste
  const close = () => {
    try { localStorage.setItem(KEY, today()); } catch { /* geen opslag */ }
    setOpen(false);
  };
  return (
    <div className="desktop-update upgrade-balk" role="status">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/blood/icon-192.png" alt="" width={28} height={28} />
      <span className="grow">{t(!electron ? "upgrade.balk" : fits ? "upgrade.balkElectron" : "upgrade.balkPastNiet")}</span>
      <Link href="/upgrade" className="btn small primary">{t(fits ? "upgrade.nu" : "upgrade.meer")} <ArrowRight aria-hidden /></Link>
      <button type="button" className="icon-btn" aria-label={t("upgrade.sluit")} onClick={close}><X aria-hidden /></button>
    </div>
  );
}
