"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, CheckCheck, Circle, CircleDot, Inbox as InboxIcon, Reply, RotateCcw, Star } from "lucide-react";
import { addCommentAction, getInboxAction, markNotificationsRead, markNotificationsUnreadAction, setNotificationSavedAction } from "@/app/actions";
import type { InboxTab, NotificationItem } from "@/lib/notifications";
import { VerzoekBijMelding } from "./TeamVerzoekKnoppen";
import { notificationHref } from "@/lib/notification-text";
import { announceNotificationsRead, onNotificationsRead } from "@/lib/notification-events";
import { unreadChanged } from "@/lib/unread-client";
import { t, type TekstKey } from "@/lib/teksten";
import { ago, describe } from "./NotificationText";
import { showToast } from "./Toast";
import { offerUndo, useUndoScope } from "./UndoLayer";
import { opslaan } from "./opslaan";
import { Bone } from "./Skeletons";
import { metToets } from "@/lib/commandos";
import { opMac, useCommando, useToetsScope } from "./Toetsen";
import { inVenster, opRegelZelf, useLijstFocus } from "./useLijstFocus";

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

/** De regels voor de lijsttoetsen (3.2, IB-1). */
const RIJ = "li[data-melding]";
const rijId = (el: HTMLElement) => el.dataset.melding;

/** De eerste lijst, al op de server opgehaald (IB-10): dan staat er bij binnenkomst geen skelet. */
export type InboxStart = { items: NotificationItem[]; counts: Record<InboxTab, number> };

export function Inbox({ initialTab, initial }: { initialTab: InboxTab; initial?: InboxStart | null }) {
  const router = useRouter();
  const [tab, setTab] = useState<InboxTab>(initialTab);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [items, setItems] = useState<NotificationItem[] | null>(initial?.items ?? null);
  const [counts, setCounts] = useState<Record<InboxTab, number> | null>(initial?.counts ?? null);
  const [more, setMore] = useState(initial ? initial.items.length === PAGE : false);
  // Foutstaat (FU-7): het skelet blijft niet eeuwig staan; er komt een uitleg met Opnieuw.
  const [failed, setFailed] = useState(false);
  const usedInitial = useRef(Boolean(initial));
  const [replying, setReplying] = useState<string | null>(null);
  const lijstRef = useRef<HTMLDivElement>(null);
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
      try {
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
        setFailed(false);
      } catch {
        if (mine !== seq.current) return;
        // Bij verversen blijft de lijst staan die er al was; alleen zonder lijst de foutstaat.
        if (before) showToast(t("staat.inbox.meerFout"), { error: true });
        else setFailed(true);
      }
    },
    [tab, unreadOnly],
  );
  /** Opnieuw ophalen na een actie, met alles wat al geladen was. */
  const refresh = useCallback(() => void load(undefined, oldest.current), [load]);
  useEffect(() => {
    // De eerste lijst kwam van de server: niet meteen opnieuw ophalen en geen skelet tonen.
    if (usedInitial.current) {
      usedInitial.current = false;
      return;
    }
    setItems(null);
    setFailed(false);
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

  // Ongedaan maken (IB-11, F3): gelezen, ongelezen, Alles gelezen en bewaren zijn één stap op de stapel van de hele
  // app, met een knop in de melding en Ctrl+Z. Zolang de inbox open is, laadt hij daarna opnieuw.
  useUndoScope("inbox", { reload: () => refresh() });
  const itemsRef = useRef(items);
  itemsRef.current = items;

  /** Gelezen of ongelezen op de server, met de tellers erachteraan (F7: bel, zijbalk, Mijn werk, desktop-icoon). */
  const markServer = async (ids: string[], read: boolean) => {
    for (let i = 0; i < ids.length; i += 100) {
      const part = ids.slice(i, i + 100);
      if (read) await markNotificationsRead(part);
      else await markNotificationsUnreadAction(part);
    }
    unreadChanged();
  };

  /**
   * (On)gelezen (IB-2, F6): meteen zichtbaar. Met "Alleen ongelezen" verdwijnt de melding direct en gaat de focus naar
   * dezelfde knop bij de volgende melding (of de vorige), zodat je kunt doorgaan. Lukt het niet, dan staat hij weer op
   * zijn plek met "Niet opgeslagen · Opnieuw".
   */
  const setRead = (n: NotificationItem, read: boolean, viaToets = false) => {
    const hide = read && unreadOnly && tab !== "saved";
    let at = -1;
    void opslaan({
      key: `melding:${n.id}:gelezen`,
      apply: () => {
        if (!hide) return patch(n.id, { read });
        const list = itemsRef.current ?? [];
        at = list.findIndex((x) => x.id === n.id);
        const next = list[at + 1] ?? list[at - 1];
        setItems((cur) => cur?.filter((x) => x.id !== n.id) ?? null);
        // Met de toetsen gaat de focus naar de volgende regel zelf (useLijstFocus); met de muis naar dezelfde knop.
        if (!viaToets) requestAnimationFrame(() => {
          const target = next && document.querySelector<HTMLElement>(`[data-melding="${CSS.escape(next.id)}"] .inbox-read`);
          target?.focus();
        });
      },
      send: () => (read ? markNotificationsRead([n.id]) : markNotificationsUnreadAction([n.id])),
      commit: () => {
        // De bel, de zijbalk, Mijn werk en het icoon van de desktop-app tellen meteen mee (F7).
        unreadChanged();
        refresh();
        offerUndo(read ? t("ongedaan.gelezenGezet") : t("ongedaan.ongelezenGezet"), {
          label: read ? t("ongedaan.weerOngelezen") : t("ongedaan.weerGelezen"),
          scope: "inbox",
          run: async () => {
            // De conflictregel: staat hij intussen al weer zo (zelf geopend of teruggezet), dan niets doen.
            const now = itemsRef.current?.find((x) => x.id === n.id);
            if (now && now.read !== read) return { restored: 0, skipped: 1 };
            patch(n.id, { read: !read });
            await markServer([n.id], !read);
            return { restored: 1, skipped: 0, reload: true };
          },
        });
      },
      revert: () => {
        if (!hide) return patch(n.id, { read: n.read });
        setItems((cur) => {
          if (!cur || cur.some((x) => x.id === n.id)) return cur;
          const next = [...cur];
          next.splice(at < 0 ? next.length : Math.min(at, next.length), 0, n);
          return next;
        });
      },
    });
  };

  const toggleSaved = async (n: NotificationItem, undoable = true) => {
    patch(n.id, { saved: !n.saved });
    const r = await setNotificationSavedAction(n.id, !n.saved);
    if (!r.ok) {
      patch(n.id, { saved: n.saved });
      return showToast(r.error, { error: true });
    }
    if (tab === "saved" && n.saved) setItems((list) => list?.filter((x) => x.id !== n.id) ?? null);
    setCounts((c) => (c ? { ...c, saved: c.saved + (n.saved ? -1 : 1) } : c));
    if (!undoable) return;
    offerUndo(n.saved ? t("ongedaan.nietMeerBewaard") : t("ongedaan.bewaard"), {
      label: n.saved ? t("ongedaan.weerBewaard") : t("ongedaan.nietMeerBewaard"),
      scope: "inbox",
      run: async () => {
        const back = await setNotificationSavedAction(n.id, n.saved);
        if (!back.ok) throw new Error(back.error);
        if (!n.saved) patch(n.id, { saved: false });
        setCounts((c) => (c ? { ...c, saved: c.saved + (n.saved ? 1 : -1) } : c));
        return { restored: 1, skipped: 0, reload: true };
      },
    });
  };

  const open = (n: NotificationItem) => {
    if (!n.read) void markNotificationsRead([n.id]).then(unreadChanged);
    const to = notificationHref(n);
    if (to) router.push(to);
  };

  /**
   * Alles gelezen (IB-11), nu terug te draaien. Eerst halen we op welke meldingen ongelezen zijn (ook die nog niet in
   * de lijst staan), zodat Ongedaan maken precies die weer ongelezen zet. Zijn het er erg veel, dan alles in één keer
   * zoals vroeger; Ongedaan maken zet dan de ongelezen meldingen terug die we kenden.
   */
  const allRead = async () => {
    const shown = itemsRef.current ?? [];
    setItems((list) => (unreadOnly ? [] : list?.map((x) => ({ ...x, read: true })) ?? null));
    const ids = new Set(shown.filter((x) => !x.read).map((x) => x.id));
    let complete = false;
    try {
      let before: string | undefined;
      for (let i = 0; i < 25; i++) {
        const r = await getInboxAction("all", true, before);
        for (const x of r.items) ids.add(x.id);
        if (r.items.length < PAGE) {
          complete = true;
          break;
        }
        before = r.items[r.items.length - 1].createdAt;
      }
    } catch {
      complete = false;
    }
    if (complete) await markServer([...ids], true);
    else {
      await markNotificationsRead();
      unreadChanged();
    }
    refresh();
    if (!ids.size) return;
    const list = [...ids];
    offerUndo(list.length === 1 ? t("ongedaan.allesGelezenEen") : t("ongedaan.allesGelezen", { n: list.length }), {
      label: t("ongedaan.allesTerug"),
      scope: "inbox",
      run: async () => {
        await markServer(list, false);
        return { restored: list.length, skipped: 0, reload: true };
      },
    });
  };

  // --- Toetsen (3.2, IB-1): dezelfde lijsttoetsen als in Mijn werk en Notities, uit het commandoregister. ---------
  // De gewone Inbox kent geen "later" en geen Mijn dag; L en M doen hier dus niets (Inbox naar nul heeft ze wel).
  useToetsScope("lijst");
  useToetsScope("inbox");
  const lijst = useLijstFocus({ root: lijstRef, rij: RIJ, id: rijId });
  const opFocus = (e?: KeyboardEvent) => {
    const rij = lijst.rijMetFocus();
    const melding = rij && !inVenster(e) ? items?.find((x) => x.id === rij.dataset.melding) : undefined;
    return rij && melding ? { rij, melding } : null;
  };
  useCommando("lijst.volgende", (e) => !inVenster(e) && lijst.stap(1));
  useCommando("lijst.vorige", (e) => !inVenster(e) && lijst.stap(-1));
  useCommando("lijst.openen", (e) => {
    const h = opFocus(e);
    if (!h || !opRegelZelf(e, h.rij) || (!notificationHref(h.melding) && h.melding.read)) return false;
    open(h.melding);
  }, { kan: () => Boolean(opFocus()) });
  useCommando("lijst.afhandelen", (e) => {
    const h = opFocus(e);
    // Spatie op een knop in de regel is voor die knop; E werkt overal in de regel.
    if (!h || (e?.key === " " && !opRegelZelf(e, h.rij))) return false;
    if (e?.repeat) return;
    // Gelezen, en door naar de volgende. Verdwijnt hij (Alleen ongelezen), dan zet useLijstFocus de focus daar.
    if (!h.melding.read) setRead(h.melding, true, true);
    if (h.melding.read || !unreadOnly || tab === "saved") lijst.stap(1);
  }, { kan: () => Boolean(opFocus()) });
  useCommando("lijst.antwoorden", (e) => {
    const h = opFocus(e);
    if (!h || !h.melding.canReply || !h.melding.pageId) return false;
    setReplying(h.melding.id);
  }, { kan: () => Boolean(opFocus()?.melding.canReply) });
  const mac = opMac();

  const emptyKey = unreadOnly && tab !== "saved" ? "inbox.leegOngelezen" : TABS.find((x) => x.id === tab)!.empty;

  return (
    <div className="inbox" ref={lijstRef}>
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
          {counts && (
            // Blijft zijn plek houden als alles gelezen is, zodat de werkbalk niet krimpt (IB-10).
            <button type="button" className="btn ghost small" onClick={() => void allRead()} disabled={counts.all === 0} aria-hidden={counts.all === 0 || undefined} data-keep-space={counts.all === 0 || undefined}>
              <CheckCheck aria-hidden /> {t("inbox.allesGelezen")}
            </button>
          )}
        </span>
      </div>

      {!items && failed && (
        <div className="empty-state inbox-empty" role="alert">
          <AlertCircle aria-hidden />
          {t("staat.inbox.fout")}
          <button type="button" className="btn small" onClick={() => { setFailed(false); void load(); }}>
            <RotateCcw aria-hidden /> {t("staat.opnieuw")}
          </button>
        </div>
      )}
      {!items && !failed && <InboxSkeleton />}
      {items?.length === 0 && (
        // Lege staat (IB-16): wat hier komt, en een volgende stap.
        <div className="empty-state inbox-empty">
          <InboxIcon aria-hidden />
          {t(emptyKey)}
          {unreadOnly && tab !== "saved" ? (
            <button type="button" className="btn small" onClick={() => setUnreadOnly(false)}>{t("staat.inbox.gelezenTonen")}</button>
          ) : tab !== "all" ? (
            <button type="button" className="btn small" onClick={() => pick("all")}>{t("staat.inbox.alleTonen")}</button>
          ) : (
            <Link href="/mijn-werk" className="btn small">{t("staat.naarMijnWerk")}</Link>
          )}
        </div>
      )}
      {items && items.length > 0 && (
        <ul className="inbox-list" role="tabpanel">
          {items.map((n) => {
            const d = describe(n);
            const Icon = d.icon;
            const to = notificationHref(n);
            return (
              <li key={n.id} data-melding={n.id} className={"inbox-item" + (n.read ? "" : " unread")}>
                <button type="button" className="inbox-main" onClick={() => open(n)} disabled={!to && n.read}>
                  <Icon aria-hidden className="inbox-icon" />
                  <span className="inbox-text">
                    {d.text}
                    <span className="notif-time">{ago(n.createdAt)}</span>
                  </span>
                </button>
                <span className="inbox-actions">
                  {n.canReply && (
                    <button type="button" className="icon-btn" title={metToets(t("inbox.antwoorden"), "lijst.antwoorden", mac)} aria-label={t("inbox.antwoorden")} aria-expanded={replying === n.id} onClick={() => setReplying(replying === n.id ? null : n.id)}>
                      <Reply aria-hidden />
                    </button>
                  )}
                  <button type="button" className={"icon-btn" + (n.saved ? " on" : "")} title={n.saved ? t("inbox.nietBewaren") : t("inbox.bewaren")} aria-label={n.saved ? t("inbox.nietBewaren") : t("inbox.bewaren")} aria-pressed={n.saved} onClick={() => void toggleSaved(n)}>
                    <Star aria-hidden />
                  </button>
                  <button type="button" className="icon-btn inbox-read" title={n.read ? t("inbox.ongelezen") : metToets(t("inbox.gelezen"), "lijst.afhandelen", mac)} aria-label={n.read ? t("inbox.ongelezen") : t("inbox.gelezen")} onClick={() => setRead(n, !n.read)}>
                    {n.read ? <Circle aria-hidden /> : <CircleDot aria-hidden />}
                  </button>
                </span>
                <VerzoekBijMelding n={n} />
                {replying === n.id && n.pageId && (
                  <ReplyBox
                    pageId={n.pageId}
                    commentId={String(n.details?.commentId)}
                    onDone={() => {
                      setReplying(null);
                      if (!n.read) patch(n.id, { read: true });
                    }}
                    onCancel={() => setReplying(null)}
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

/** Laden: rijen met de maat van een echte melding (icoon, tekst, tijd, knoppen), zodat er daarna niets springt. */
export function InboxSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <ul className="inbox-list inbox-skel" aria-busy="true" aria-label={t("staat.laden")}>
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="inbox-item">
          <span className="inbox-main">
            <Bone w={16} h={16} style={{ margin: "2px 0 0", flex: "none" }} />
            <span className="inbox-text">
              <Bone w={["72%", "58%", "66%", "80%", "50%"][i % 5]} h={13} style={{ margin: "3px 0 8px" }} />
              <Bone w={90} h={10} style={{ margin: 0 }} />
            </span>
          </span>
          <span className="inbox-actions"><Bone w={56} h={20} style={{ margin: "4px 6px 0 0" }} /></span>
        </li>
      ))}
    </ul>
  );
}

function ReplyBox({ pageId, commentId, onDone, onCancel }: { pageId: string; commentId: string; onDone: () => void; onCancel: () => void }) {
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
          // Esc sluit een leeg antwoord; de focus gaat terug naar de melding (useLijstFocus).
          if (e.key === "Escape" && !body.trim()) {
            e.preventDefault();
            onCancel();
          }
        }}
      />
      <button type="submit" className="btn primary small" disabled={busy || !body.trim()}>
        {t("inbox.versturen")}
      </button>
    </form>
  );
}
