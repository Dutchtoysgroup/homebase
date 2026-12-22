"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { t } from "@/lib/teksten";
import { Bell, CheckCheck, Inbox } from "lucide-react";
import { getNotifications, markNotificationsRead } from "@/app/actions";
import type { NotificationItem } from "@/lib/notifications";
import { notificationHref as href } from "@/lib/notification-text";
import { ago, describe } from "./NotificationText";
import { VerzoekBijMelding } from "./TeamVerzoekKnoppen";
import { desktop } from "@/lib/desktop-client";
import { announceNotificationsRead } from "@/lib/notification-events";
import { setUnread, useUnreadCount } from "@/lib/unread-client";
import { Popover } from "./database/Popover";
import { Bone } from "./Skeletons";

/**
 * Het belletje: ongelezen meldingen tellen, en bij openen de laatste 40 tonen. Het getal is de ene ongelezen-teller
 * (src/lib/unread-client.ts), dezelfde als bij Inbox in de zijbalk, op Mijn werk en op het icoon van de desktop-app.
 */
export function NotificationBell({ initialUnread }: { initialUnread: number }) {
  const router = useRouter();
  const unread = useUnreadCount(initialUnread);
  const [items, setItems] = useState<NotificationItem[] | null>(null);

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
      // De melding zegt het tegen alle tellers (en de Inbox, als die open staat), en tegen de desktop-app.
      void markNotificationsRead([n.id]).then(() => announceNotificationsRead(1));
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
                    void markNotificationsRead().then(() => announceNotificationsRead(1));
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
                      <VerzoekBijMelding n={n} onKlaar={() => setItems((list) => list?.map((x) => (x.id === n.id ? { ...x, read: true } : x)) ?? null)} />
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
