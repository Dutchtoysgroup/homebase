"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, Minus, Plus, RotateCw } from "lucide-react";
import { bloodMenu, loadBlood } from "@/lib/blood";
import { t } from "@/lib/teksten";
import styles from "./blood.module.css";

type Core = Awaited<ReturnType<typeof loadBlood>>;

export function BloodWindow() {
  const [core, setCore] = useState<Core>();
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [current, setCurrent] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const abort = new AbortController();
    fetch("/blood/homebase.wasm", { signal: abort.signal })
      .then(res => res.arrayBuffer()).then(loadBlood)
      .then(module => { if (!abort.signal.aborted) setCore(module); })
      .catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, []);

  useEffect(() => {
    if (!core) return;
    // Next.js kan navigeren zonder het document te herladen. Volg ook die adreswijzigingen.
    const sync = () => {
      try {
        const child = frame.current?.contentWindow;
        if (!child || child.location.origin !== location.origin) return;
        const { pathname, search } = child.location;
        if (pathname === "/login") {
          const params = new URLSearchParams(search);
          if (params.has("fout") || params.has("error")) {
            params.set("next", "/blood");
            location.replace("/login?" + params);
          } else location.replace("/blood");
          return;
        }
        setCurrent(core.paths.indexOf(pathname));
      } catch { /* Een andere herkomst is niet toegankelijk. */ }
    };
    const element = frame.current;
    if (!element) return;
    let stop = () => {};
    const observe = () => {
      stop();
      sync();
      const child = element.contentWindow;
      const head = element.contentDocument?.head;
      if (!child || !head) return;
      const navigation = (child as Window & { navigation?: EventTarget }).navigation;
      const observer = new MutationObserver(sync);
      navigation?.addEventListener("currententrychange", sync);
      // WebKit meldt niet elke interne route via de Navigation API. Volg ook de paginatitel.
      observer.observe(head, { childList: true, subtree: true, characterData: true });
      child.addEventListener("popstate", sync);
      stop = () => {
        observer.disconnect();
        navigation?.removeEventListener("currententrychange", sync);
        child.removeEventListener("popstate", sync);
      };
    };
    element.addEventListener("load", observe);
    observe();
    return () => {
      element.removeEventListener("load", observe);
      stop();
    };
  }, [core]);

  if (!core) return <main className={styles.signin}>
    <section role="status">
      <div className={styles.mark} aria-hidden />
      <p>{t(failed ? "blood.konNietLaden" : "blood.laden")}</p>
      {failed && <>
        <button className="btn primary" onClick={() => location.reload()}>{t("verbinding.opnieuw")}</button>
        <a className={styles.normal} href="/">{t("blood.standaard")}</a>
      </>}
    </section>
  </main>;

  function openStandard() {
    try {
      const url = frame.current?.contentWindow?.location;
      if (url?.origin === location.origin) return location.assign(url.href);
    } catch { /* Terug naar de eigen werkplek. */ }
    location.assign("/");
  }

  return (
    <div className={styles.shell}>
      <header className={styles.bar}>
        <div className={styles.brand}><div className={styles.mark} aria-hidden />
          <span>{t("blood.naam")}</span><span className={styles.badge}>{t("blood.beta")}</span>
        </div>
        <label className={styles.menu}>
          <select aria-label={t("blood.ga")} value={current} onChange={event => {
            const id = Number(event.target.value);
            if (core.paths[id]) frame.current?.contentWindow?.location.assign(core.paths[id]);
          }}>
            <option value={-1} disabled>{t("blood.ga")}</option>
            {bloodMenu.map((key, i) => <option value={i} key={key}>{t(key)}</option>)}
          </select>
          <ChevronDown size={14} aria-hidden />
        </label>
        <div className={styles.actions}>
          <button title={t("blood.herlaad")} aria-label={t("blood.herlaad")} onClick={() => frame.current?.contentWindow?.location.reload()}><RotateCw /></button>
          <div className={styles.zoom} role="group" aria-label={t("blood.zoom")}>
            <button disabled={zoom <= .5} aria-label={t("blood.kleiner")} onClick={() => setZoom(core.zoom(zoom, -1))}><Minus /></button>
            <button title={t("blood.normaal")} aria-label={t("blood.normaal")} onClick={() => setZoom(core.zoom(zoom, 0))}>{Math.round(zoom * 100)}%</button>
            <button disabled={zoom >= 2} aria-label={t("blood.groter")} onClick={() => setZoom(core.zoom(zoom, 1))}><Plus /></button>
          </div>
          <button title={t("blood.standaard")} aria-label={t("blood.standaard")} onClick={openStandard}><ArrowUpRight /></button>
        </div>
      </header>
      <div className={styles.viewport}>
        <iframe ref={frame} title={t("blood.werkplek")} src={core.paths[0]}
          style={{ width: 100 / zoom + "%", height: 100 / zoom + "%", transform: "scale(" + zoom + ")" }} />
      </div>
    </div>
  );
}
