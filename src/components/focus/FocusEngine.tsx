"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import type { FocusSnapshot } from "@/lib/focus";
import { finishFocusPhaseAction, getFocusAction, pauseFocusAction, resumeFocusAction, skipBreakAction, stopFocusAction } from "@/app/focus-actions";
import { desktopFocus, endsAt, formatClock, isRunning, PHASE_LABELS, remainingMs, elapsedMs } from "@/lib/focus-model";
import { desktop } from "@/lib/desktop-client";
import { playSound, setAmbient } from "@/lib/sounds";
import { showToast } from "@/components/Toast";
import { listenToOtherTabs, runFocus, serverNow, setFocusSnapshot, useFocusState } from "./focus-store";

/**
 * Loopt op elke pagina mee (in de layout): haalt de focus op, en als een focus of pauze afloopt het geluid, een
 * systeemmelding en het afronden op de server. Ook de resterende tijd in de titel van het tabblad, en het
 * achtergrondgeluid. Staat Homebase in meer tabbladen open, dan hoort elke nieuwe stand bij allemaal (focus-store.ts) en
 * laat alleen het tabblad dat de fase op de server afrondt het geluid horen.
 */

const TAB_KEY = "homebase:focus:tab";
const TITLE_PREFIX = /^\((\d+:)?\d{1,2}:\d{2}\)\s/;

function storage(key: string, value?: string): string | null {
  try {
    if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function notify(title: string, body: string) {
  try {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    // Kijk je al naar Homebase, dan is de melding in beeld genoeg.
    if (document.visibilityState === "visible" && document.hasFocus()) return;
    const n = new Notification(title, { body, tag: "homebase-focus", icon: "/icon.svg" });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    /* geen meldingen */
  }
}

export function FocusEngine({ initial }: { initial: FocusSnapshot | null }) {
  const { focus } = useFocusState();
  const first = useRef(initial);
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const tabId = useRef(Math.random().toString(36).slice(2));
  const lastFetch = useRef(0);

  // Ophalen bij laden, en opnieuw als je terugkomt (de timer kan op een ander apparaat veranderd zijn).
  useEffect(() => {
    const load = () => {
      if (Date.now() - lastFetch.current < 10_000) return;
      lastFetch.current = Date.now();
      void getFocusAction().then((r) => r.ok && setFocusSnapshot(r.focus), () => {});
    };
    listenToOtherTabs();
    // Een verse ruststand zit al in de pagina. Bij een timer, een oudere pagina
    // of een afwijkende klok blijft de aparte tijdcontrole nodig.
    const idle = first.current;
    if (idle && Math.abs(Date.parse(idle.serverNow) - Date.now()) < 10_000) {
      lastFetch.current = Date.now();
      setFocusSnapshot(idle);
    } else load();
    storage(TAB_KEY, tabId.current);
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      storage(TAB_KEY, tabId.current);
      load();
    };
    const onFocus = () => storage(TAB_KEY, tabId.current);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const timer = focus?.timer ?? null;
  const settings = focus?.settings;

  // Aflopen: één timeout op het moment van het einde (dat wordt in een tabblad op de achtergrond niet vertraagd).
  const end = timer ? endsAt(timer) : null;
  const startedAt = timer?.startedAt ?? null;
  useEffect(() => {
    if (end === null || !startedAt || !settings) return;
    const wait = Math.max(0, end - serverNow());
    const t = setTimeout(async () => {
      // Eerst de server: die rondt een fase maar één keer af (ook met meer tabbladen of apparaten). Alleen wie hem
      // afrondt, laat het horen. Was hij intussen gestopt, gepauzeerd of al afgerond, dan alleen de nieuwe stand.
      const r = await runFocus(finishFocusPhaseAction(startedAt));
      if (!r?.completed) return;
      if (settings.endSound) playSound(r.completed.phase === "focus" ? "focusEnd" : "breakEnd");
      const next = r.focus.timer;
      if (r.completed.phase === "focus") {
        const body = `+${r.completed.pomos} pomo${r.completed.pomos === 1 ? "" : "'s"}. ${next && next.phase !== "focus" ? (next.startedAt ? `${PHASE_LABELS[next.phase]} loopt.` : `Tijd voor een ${PHASE_LABELS[next.phase].toLowerCase()}.`) : ""}`.trim();
        if (settings.notify) notify("Focus klaar", body);
        showToast(`Focus klaar · ${body}`, { success: true, ...(pathRef.current === "/focus" ? {} : { href: "/focus", linkText: "Naar Focus" }) });
      } else {
        const body = next?.startedAt ? "De volgende focus loopt." : "Klaar voor de volgende focus?";
        if (settings.notify) notify("Pauze voorbij", body);
        showToast(`Pauze voorbij · ${body}`, pathRef.current === "/focus" ? {} : { href: "/focus", linkText: "Naar Focus" });
      }
    }, wait);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [end, startedAt, settings?.endSound, settings?.notify]);

  // Achtergrondgeluid: alleen tijdens het focussen (niet op pauze), in het tabblad dat je het laatst gebruikte.
  const ambientWanted = timer && isRunning(timer) && !timer.pausedAt && timer.phase === "focus" ? (settings?.ambient ?? "none") : "none";
  useEffect(() => {
    const apply = () => setAmbient(storage(TAB_KEY) === tabId.current || storage(TAB_KEY) === null ? ambientWanted : "none");
    apply();
    const onStorage = (e: StorageEvent) => e.key === TAB_KEY && apply();
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", apply);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", apply);
    };
  }, [ambientWanted]);
  useEffect(() => () => setAmbient("none"), []);

  // Desktop-app: de timer in de menubalk (macOS) of de taakbalk (Windows), als dat aan staat. Alleen bij een
  // verandering; de app telt zelf door. Oudere apps hebben setFocus niet en slaan dit over.
  const taskTitle = focus?.task?.title ?? null;
  const menuBar = settings?.menuBar ?? true;
  const notifyOn = settings?.notify ?? true;
  useEffect(() => {
    const app = desktop();
    if (!app?.setFocus || !focus) return;
    app.setFocus(menuBar ? desktopFocus(timer, serverNow(), Date.now(), taskTitle, notifyOn) : null);
  }, [focus, timer, taskTitle, menuBar, notifyOn]);

  // De knoppen in het menu van het menubalk-icoon.
  useEffect(() => {
    const app = desktop();
    if (!app?.onFocusCommand) return;
    return app.onFocusCommand((c) => {
      if (c === "pause") void runFocus(pauseFocusAction());
      else if (c === "resume") void runFocus(resumeFocusAction());
      else if (c === "skip") void runFocus(skipBreakAction());
      else if (c === "stop")
        void runFocus(stopFocusAction()).then((r) => {
          if (r && r.saved) showToast(`Gestopt. ${Math.floor(r.saved.seconds / 60)}m focustijd bewaard.`);
        });
    });
  }, []);

  // De resterende tijd in de titel van het tabblad (en in de taakbalk van de app).
  const running = Boolean(timer && isRunning(timer));
  useEffect(() => {
    const clean = () => {
      if (TITLE_PREFIX.test(document.title)) document.title = document.title.replace(TITLE_PREFIX, "");
    };
    if (!running || !timer) return clean;
    const show = () => {
      const now = serverNow();
      const ms = timer.minutes === null ? elapsedMs(timer, now) : (remainingMs(timer, now) ?? 0);
      const base = document.title.replace(TITLE_PREFIX, "");
      document.title = `(${formatClock(ms)}) ${base}`;
    };
    show();
    const t = setInterval(show, 1000);
    return () => {
      clearInterval(t);
      clean();
    };
  }, [running, timer, pathname]);

  return null;
}
