"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { t } from "@/lib/teksten";
import { Bell, CheckCheck, Inbox } from "lucide-react";
import { getNotifications, getUnreadNotificationCount, markNotificationsRead } from "@/app/actions";
import type { NotificationItem } from "@/lib/notifications";
import { notificationHref as href } from "@/lib/notification-text";
import { ago, describe } from "./NotificationText";
import { desktop } from "@/lib/desktop-client";
import { onNotificationsRead } from "@/lib/notification-events";
import { Popover } from "./database/Popover";
import { Bone } from "./Skeletons";

const POLL_MS = 45_000;
// De mobiele balk en de zijbalk staan gelijktijdig op de pagina. Deel hun lopende verzoek.
let counting: Promise<number> | null = null;

/** Het belletje: ongelezen meldingen tellen, en bij openen de laatste 40 tonen. */
export function NotificationBell({ initialUnread }: { initialUnread: number }) {
  const router = useRouter();
  const [unread, setUnread] = useState(initialUnread);
  const [items, setItems] = useState<NotificationItem[] | null>(null);

  const refreshCount = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    counting ??= getUnreadNotificationCount().finally(() => { counting = null; });
    counting.then(setUnread, () => {});
  }, []);

  /** De desktop-app houdt de teller op het icoon bij; na gelezen markeren meteen laten bijwerken. */
  const tellDesktop = () => desktop()?.refreshNotifications?.();

  useEffect(() => {
    const t = setInterval(refreshCount, POLL_MS);
    window.addEventListener("focus", refreshCount);
    // De desktop-app ziet nieuwe meldingen soms eerder (of heeft er een gelezen gemarkeerd): dan de teller bijwerken.
    const off = desktop()?.onNotifications?.((n) => setUnread(n.unread));
    // De server zette meldingen op gelezen omdat je een item opende of de updates zag (besluit 1).
    const offRead = onNotificationsRead(refreshCount);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", refreshCount);
      off?.();
      offRead();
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
      // Niet zelf aftellen: met Inbox naar nul telt de bel items, en een item kan nog andere ongelezen meldingen hebben.
      void markNotificationsRead([n.id]).then(() => {
        tellDesktop();
        refreshCount();
      });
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
            <Link href="/inbox" className="notif-all" onClick={close}>
              <Inbox aria-hidden /> {t("inbox.openen")}
            </Link>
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
