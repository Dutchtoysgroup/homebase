"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, Circle, CircleDot, Reply, Star } from "lucide-react";
import { addCommentAction, getInboxAction, markNotificationsRead, markNotificationsUnreadAction, setNotificationSavedAction } from "@/app/actions";
import type { InboxTab, NotificationItem } from "@/lib/notifications";
import { notificationHref } from "@/lib/notification-text";
import { announceNotificationsRead, onNotificationsRead } from "@/lib/notification-events";
import { unreadChanged } from "@/lib/unread-client";
import { t, type TekstKey } from "@/lib/teksten";
import { ago, describe } from "./NotificationText";
import { showToast } from "./Toast";
import { Bone } from "./Skeletons";

/**
 * De inbox (4.5): tabbladen Alles, Ik ben genoemd, Toegewezen en Bewaard; alleen ongelezen; per melding openen,
 * (on)gelezen maken, bewaren en, bij een update, meteen antwoorden zonder de pagina te openen.
 */

const TABS: { id: InboxTab; label: TekstKey; empty: TekstKey }[] = [
  { id: "all", label: "inbox.tabAlles", empty: "inbox.leegAlles" },
  { id: "mentions", label: "inbox.tabGenoemd", empty: "inbox.leegGenoemd" },
  { id: "assigned", label: "inbox.tabToegewezen", empty: "inbox.leegToegewezen" },
  { id: "saved", label: "inbox.tabBewaard", empty: "inbox.leegBewaard" },
];
const PAGE = 40;

export function Inbox({ initialTab }: { initialTab: InboxTab }) {
  const router = useRouter();
  const [tab, setTab] = useState<InboxTab>(initialTab);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [counts, setCounts] = useState<Record<InboxTab, number> | null>(null);
  const [more, setMore] = useState(false);
  const [replying, setReplying] = useState<string | null>(null);
  const seq = useRef(0);
  // De oudste melding die nu in de lijst staat: verversen haalt tot daar op, zodat "Meer laden" niet verloren gaat.
  const oldest = useRef<string | null>(null);
  useEffect(() => {
    oldest.current = items?.length ? items[items.length - 1].createdAt : null;
  }, [items]);


  /**
   * `before`: de volgende 40 ophalen (Meer laden). `upTo`: verversen tot en met die melding, ook als dat meer dan 40
   * zijn (IB-13: na Meer laden klapte de lijst bij elke actie terug naar de eerste 40).
   */
  const load = useCallback(
    async (before?: string, upTo?: string | null) => {
      const mine = ++seq.current;
      let r = await getInboxAction(tab, unreadOnly, before);
      if (mine !== seq.current) return;
      const counts = r.counts;
      let fetched = r.items;
      for (let i = 0; upTo && r.items.length === PAGE && fetched[fetched.length - 1].createdAt > upTo && i < 20; i++) {
        r = await getInboxAction(tab, unreadOnly, fetched[fetched.length - 1].createdAt);
        if (mine !== seq.current) return;
        fetched = [...fetched, ...r.items];
      }
      setItems((list) => (before ? [...(list ?? []), ...fetched] : fetched));
      setCounts(counts);
      setMore(r.items.length === PAGE);
    },
    [tab, unreadOnly],
  );
  /** Opnieuw ophalen na een actie, met alles wat al geladen was. */
  const refresh = useCallback(() => void load(undefined, oldest.current), [load]);
  useEffect(() => {
    setItems(null);
    void load();
  }, [load]);
  // Antwoorden zet de meldingen over dat item op gelezen (besluit 1): de lijst en tellers volgen.
  useEffect(() => onNotificationsRead(refresh), [refresh]);

  const pick = (id: InboxTab) => {
    setTab(id);
    setReplying(null);
    const url = new URL(window.location.href);
    if (id === "all") url.searchParams.delete("tab");
    else url.searchParams.set("tab", id);
    window.history.replaceState(null, "", url);
  };

  const patch = (id: string, change: Partial<NotificationItem>) => setItems((list) => list?.map((x) => (x.id === id ? { ...x, ...change } : x)) ?? null);

  const setRead = async (n: NotificationItem, read: boolean) => {
    patch(n.id, { read });
    if (read) await markNotificationsRead([n.id]);
    else await markNotificationsUnreadAction([n.id]);
    // De bel, de zijbalk, Mijn werk en het icoon van de desktop-app tellen meteen mee (F7).
    unreadChanged();
    refresh();
  };

  const toggleSaved = async (n: NotificationItem) => {
    patch(n.id, { saved: !n.saved });
    const r = await setNotificationSavedAction(n.id, !n.saved);
    if (!r.ok) {
      patch(n.id, { saved: n.saved });
      return showToast(r.error, { error: true });
    }
    if (tab === "saved" && n.saved) setItems((list) => list?.filter((x) => x.id !== n.id) ?? null);
    setCounts((c) => (c ? { ...c, saved: c.saved + (n.saved ? -1 : 1) } : c));
  };

  const open = (n: NotificationItem) => {
    if (!n.read) void markNotificationsRead([n.id]).then(unreadChanged);
    const to = notificationHref(n);
    if (to) router.push(to);
  };

  const allRead = async () => {
    setItems((list) => (unreadOnly ? [] : list?.map((x) => ({ ...x, read: true })) ?? null));
    await markNotificationsRead();
    // De bel, de zijbalk, Mijn werk en het icoon van de desktop-app tellen meteen mee (F7).
    unreadChanged();
    refresh();
  };

  const emptyKey = unreadOnly && tab !== "saved" ? "inbox.leegOngelezen" : TABS.find((x) => x.id === tab)!.empty;

  return (
    <div className="inbox">
      <div className="inbox-bar">
        <div className="tabs inbox-tabs" role="tablist" aria-label={t("inbox.titel")}>
          {TABS.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} className="tab" onClick={() => pick(x.id)}>
              {t(x.label)}
              {counts && counts[x.id] > 0 && <span className="count">{counts[x.id]}</span>}
            </button>
          ))}
        </div>
        <span className="inbox-tools">
          {tab !== "saved" && (
            <label className="inbox-unread">
              <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} /> {t("inbox.alleenOngelezen")}
            </label>
          )}
          {counts && counts.all > 0 && (
            <button type="button" className="btn ghost small" onClick={() => void allRead()}>
              <CheckCheck aria-hidden /> {t("inbox.allesGelezen")}
            </button>
          )}
        </span>
      </div>

      {!items && (
        <div className="inbox-loading">
          {[0, 1, 2, 3].map((i) => <Bone key={i} h={52} style={{ borderRadius: 10 }} />)}
        </div>
      )}
      {items?.length === 0 && <p className="muted inbox-empty">{t(emptyKey)}</p>}
      {items && items.length > 0 && (
        <ul className="inbox-list" role="tabpanel">
          {items.map((n) => {
            const d = describe(n);
            const Icon = d.icon;
            const to = notificationHref(n);
            return (
              <li key={n.id} className={"inbox-item" + (n.read ? "" : " unread")}>
                <button type="button" className="inbox-main" onClick={() => open(n)} disabled={!to && n.read}>
                  <Icon aria-hidden className="inbox-icon" />
                  <span className="inbox-text">
                    {d.text}
                    <span className="notif-time">{ago(n.createdAt)}</span>
                  </span>
                </button>
                <span className="inbox-actions">
                  {n.canReply && (
                    <button type="button" className="icon-btn" title={t("inbox.antwoorden")} aria-label={t("inbox.antwoorden")} aria-expanded={replying === n.id} onClick={() => setReplying(replying === n.id ? null : n.id)}>
                      <Reply aria-hidden />
                    </button>
                  )}
                  <button type="button" className={"icon-btn" + (n.saved ? " on" : "")} title={n.saved ? t("inbox.nietBewaren") : t("inbox.bewaren")} aria-label={n.saved ? t("inbox.nietBewaren") : t("inbox.bewaren")} aria-pressed={n.saved} onClick={() => void toggleSaved(n)}>
                    <Star aria-hidden />
                  </button>
                  <button type="button" className="icon-btn" title={n.read ? t("inbox.ongelezen") : t("inbox.gelezen")} aria-label={n.read ? t("inbox.ongelezen") : t("inbox.gelezen")} onClick={() => void setRead(n, !n.read)}>
                    {n.read ? <Circle aria-hidden /> : <CircleDot aria-hidden />}
                  </button>
                </span>
                {replying === n.id && n.pageId && (
                  <ReplyBox
                    pageId={n.pageId}
                    commentId={String(n.details?.commentId)}
                    onDone={() => {
                      setReplying(null);
                      if (!n.read) patch(n.id, { read: true });
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {more && items && (
        <button type="button" className="btn ghost small" onClick={() => void load(items[items.length - 1]?.createdAt)}>
          {t("inbox.meer")}
        </button>
      )}
    </div>
  );
}

function ReplyBox({ pageId, commentId, onDone }: { pageId: string; commentId: string; onDone: () => void }) {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!body.trim()) return;
    setBusy(true);
    const r = await addCommentAction(pageId, { body: body.trim(), parentId: commentId });
    setBusy(false);
    if (!r.ok) return showToast(r.error, { error: true });
    showToast(t("inbox.verstuurd"), { success: true });
    onDone();
    announceNotificationsRead(r.readNotifications);
  };
  return (
    <form
      className="inbox-reply"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={t("inbox.antwoordPlaats")}
        aria-label={t("inbox.antwoordPlaats")}
        rows={2}
        maxLength={10000}
        autoFocus
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <button type="submit" className="btn primary small" disabled={busy || !body.trim()}>
        {t("inbox.versturen")}
      </button>
    </form>
  );
}
