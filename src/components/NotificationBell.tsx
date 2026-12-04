"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { t } from "@/lib/teksten";
import { AlarmClock, AtSign, Pencil, Bell, CheckCheck, MessageSquare, Share2, UserPlus, UsersRound, Zap } from "lucide-react";
import { getNotifications, getUnreadNotificationCount, markNotificationsRead } from "@/app/actions";
import type { NotificationItem } from "@/lib/notifications";
import { excerpt, notificationHref as href, SHARE_LEVELS as LEVELS } from "@/lib/notification-text";
import { desktop } from "@/lib/desktop-client";
import { Popover } from "./database/Popover";
import { Bone } from "./Skeletons";

const POLL_MS = 45_000;

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "zojuist";
  if (s < 3600) return `${Math.floor(s / 60)} min geleden`;
  if (s < 86_400) return `${Math.floor(s / 3600)} uur geleden`;
  if (s < 172_800) return "gisteren";
  return new Date(iso).toLocaleDateString("nl-NL", { day: "numeric", month: "short" });
}

function quote(n: NotificationItem) {
  const e = excerpt(n);
  return e ? <span className="muted">: “{e}”</span> : null;
}

function describe(n: NotificationItem) {
  const who = n.actorName ?? "Iemand";
  const page = n.pageTitle ? <b>{n.pageTitle}</b> : "een pagina waar je niet (meer) bij kunt";
  switch (n.kind) {
    case "mention":
      return { icon: AtSign, text: <>{who} noemde je in {n.details?.comment ? "een update bij " : ""}{page}{quote(n)}</> };
    case "change":
      return { icon: Pencil, text: <>{who} wijzigde {page}{Array.isArray(n.details?.fields) ? <span className="muted">: {(n.details.fields as string[]).join(", ")}</span> : null}</> };
    case "reminder":
      return { icon: AlarmClock, text: <>{n.details?.when === "today" ? "Vandaag" : "Morgen"} is de deadline van {page}{n.details?.time ? ` (${String(n.details.time)})` : ""}</> };
    case "comment":
      return { icon: MessageSquare, text: <>{who} {n.details?.reply ? "antwoordde in" : "schreef een update bij"} {page}{quote(n)}</> };
    case "share":
      return { icon: Share2, text: <>{who} deelde {page} met je{n.details?.level ? ` (${LEVELS[String(n.details.level)] ?? n.details.level})` : ""}</> };
    case "space":
      return { icon: UsersRound, text: <>{who} voegde je toe aan de ruimte <b>{n.spaceName ?? "zonder naam"}</b></> };
    case "assigned":
      return { icon: UserPlus, text: <>{who} zette je bij {page}</> };
    case "automation":
      return { icon: Zap, text: <>{n.details?.message ? String(n.details.message) : <>Automatisering op {page}</>}</> };
  }
}

/** Het belletje: ongelezen meldingen tellen, en bij openen de laatste 40 tonen. */
export function NotificationBell() {
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<NotificationItem[] | null>(null);

  const refreshCount = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    getUnreadNotificationCount().then(setUnread, () => {});
  }, []);

  /** De desktop-app houdt de teller op het icoon bij; na gelezen markeren meteen laten bijwerken. */
  const tellDesktop = () => desktop()?.refreshNotifications?.();

  useEffect(() => {
    refreshCount();
    const t = setInterval(refreshCount, POLL_MS);
    window.addEventListener("focus", refreshCount);
    // De desktop-app ziet nieuwe meldingen soms eerder (of heeft er een gelezen gemarkeerd): dan de teller bijwerken.
    const off = desktop()?.onNotifications?.((n) => setUnread(n.unread));
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", refreshCount);
      off?.();
    };
  }, [refreshCount]);

  const load = () =>
    getNotifications().then(
      (r) => {
        setItems(r.items);
        setUnread(r.unread);
      },
      () => setItems([]),
    );

  const open = (n: NotificationItem, close: () => void) => {
    if (!n.read) {
      setItems((list) => list?.map((x) => (x.id === n.id ? { ...x, read: true } : x)) ?? null);
      setUnread((u) => Math.max(0, u - 1));
      void markNotificationsRead([n.id]).then(tellDesktop);
    }
    const to = href(n);
    if (to) {
      close();
      router.push(to);
    }
  };

  return (
    <Popover
      label="Meldingen"
      triggerClassName={"bell" + (unread ? " has-unread" : "")}
      width={360}
      trigger={
        <>
          <Bell aria-hidden />
          {unread > 0 && <span className="bell-count" aria-label={`${unread} ongelezen`}>{unread > 99 ? "99+" : unread}</span>}
          <span className="sr-only">Meldingen</span>
        </>
      }
    >
      {(close) => (
        <Loader onMount={load}>
          <div className="notif">
            <header className="notif-head">
              <strong>Meldingen</strong>
              {unread > 0 && (
                <button
                  type="button"
                  className="btn ghost small"
                  onClick={() => {
                    setItems((list) => list?.map((x) => ({ ...x, read: true })) ?? null);
                    setUnread(0);
                    void markNotificationsRead().then(tellDesktop);
                  }}
                >
                  <CheckCheck aria-hidden /> Alles gelezen
                </button>
              )}
            </header>
            {!items && (
              <div className="notif-loading">
                {[0, 1, 2].map((i) => <Bone key={i} h={34} style={{ borderRadius: 8 }} />)}
              </div>
            )}
            {items?.length === 0 && (
              <p className="notif-empty">
                <Bell aria-hidden />
                Nog geen meldingen. Je krijgt er een als iemand je noemt met @, iets met je deelt of je ergens bij zet.
              </p>
            )}
            {items && items.length > 0 && (
              <ul className="notif-list">
                {items.map((n) => {
                  const d = describe(n);
                  const Icon = d.icon;
                  return (
                    <li key={n.id}>
                      <button type="button" className={"notif-item" + (n.read ? "" : " unread")} onClick={() => open(n, close)}>
                        <Icon aria-hidden />
                        <span className="notif-text">
                          {d.text}
                          <span className="notif-time">{ago(n.createdAt)}</span>
                        </span>
                        {!n.read && <span className="notif-dot" aria-label="Ongelezen" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <PushHint onOpen={close} />
          </div>
        </Loader>
      )}
    </Popover>
  );
}

/** Onderaan: pushmeldingen aanzetten (R23), alleen als dat op dit apparaat kan en nog niet aan staat. */
function PushHint({ onOpen }: { onOpen: () => void }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (desktop() || !("serviceWorker" in navigator)) return;
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    if (!("PushManager" in window) && !ios) return;
    if ("Notification" in window && Notification.permission === "denied") return;
    void navigator.serviceWorker
      .getRegistration("/")
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => setShow(!sub))
      .catch(() => {});
  }, []);
  if (!show) return null;
  return (
    <p className="notif-push">
      {t("push.hint")}{" "}
      <Link href="/instellingen#push" onClick={onOpen}>
        {t("push.hintLink")}
      </Link>
    </p>
  );
}

/** Laadt de meldingen zodra het venster opengaat. */
function Loader({ onMount, children }: { onMount: () => void; children: React.ReactNode }) {
  useEffect(() => {
    onMount();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <>{children}</>;
}
