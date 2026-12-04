"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { t } from "@/lib/teksten";
import { desktop } from "@/lib/desktop-client";
import { showToast } from "./Toast";
import { sendTestPushAction } from "@/app/actions";

/**
 * Pushmeldingen op dit apparaat aan- of uitzetten (R23). Registreert de service worker (/sw.js), vraagt toestemming
 * en geeft het abonnement aan de server. Op een iPhone kan dat alleen als Homebase op het beginscherm staat.
 */

type State = "laden" | "app" | "iphone" | "kanNiet" | "geblokkeerd" | "uit" | "aan";

function isIos() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

function urlB64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export function PushSettings() {
  const router = useRouter();
  const [state, setState] = useState<State>("laden");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      if (desktop()) return setState("app");
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!supported) return setState(isIos() && !isStandalone() ? "iphone" : "kanNiet");
      if (Notification.permission === "denied") return setState("geblokkeerd");
      setState((await currentSubscription()) ? "aan" : "uit");
    })().catch(() => setState("kanNiet"));
  }, []);

  async function enable() {
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "geblokkeerd" : "uit");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const res = await fetch("/api/push");
      if (!res.ok) throw new Error(`server ${res.status}`);
      const { publicKey } = (await res.json()) as { publicKey: string };
      let sub = await reg.pushManager.getSubscription();
      // Een abonnement met een andere sleutel (na het wisselen van sleutels) eerst opzeggen.
      const key = sub?.options.applicationServerKey;
      if (sub && key && btoa(String.fromCharCode(...new Uint8Array(key))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") !== publicKey) {
        await sub.unsubscribe();
        sub = null;
      }
      sub ??= await Promise.race([
        reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToBytes(publicKey) }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error(t("push.geenAntwoord"))), 20_000)),
      ]);
      const save = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subscription: sub.toJSON() }) });
      if (!save.ok) throw new Error(((await save.json().catch(() => ({}))) as { error?: string }).error ?? `server ${save.status}`);
      setState("aan");
      router.refresh();
    } catch (e) {
      showToast(t("push.mislukt", { fout: (e as Error).message }), { error: true });
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const sub = await currentSubscription();
      if (sub) {
        await fetch("/api/push", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setState("uit");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    try {
      const n = await sendTestPushAction();
      if (n === 0) showToast(t("push.proefMislukt"), { error: true });
      else showToast(n === 1 ? t("push.proefVerstuurd1") : t("push.proefVerstuurd", { n }), { success: true });
    } catch (e) {
      showToast((e as Error).message, { error: true });
    } finally {
      setBusy(false);
    }
  }

  if (state === "laden") return null;
  if (state === "app" || state === "iphone" || state === "kanNiet" || state === "geblokkeerd") {
    const key = state === "app" ? "push.app" : state === "iphone" ? "push.iphone" : state === "kanNiet" ? "push.kanNiet" : "push.geblokkeerd";
    return <p className="settings-note push-note">{t(key)}</p>;
  }
  return (
    <div className="push-actions">
      {state === "aan" ? (
        <>
          <span className="push-on">{t("push.staatAan")}</span>
          <button type="button" className="btn small" disabled={busy} onClick={test}>{t("push.proef")}</button>
          <button type="button" className="btn ghost small" disabled={busy} onClick={disable}>{busy ? t("push.bezig") : t("push.uit")}</button>
        </>
      ) : (
        <button type="button" className="btn" disabled={busy} onClick={enable}>{busy ? t("push.bezig") : t("push.aan")}</button>
      )}
    </div>
  );
}
