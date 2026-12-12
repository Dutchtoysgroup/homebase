"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftRight, ArrowRight, FileText, Link2, SquareCheckBig, Table2, X } from "lucide-react";
import { findMentionTargets, getPageLinksAction, linkPagesAction, unlinkPagesAction } from "@/app/actions";
import { showToast } from "@/components/Toast";
import { t } from "@/lib/teksten";
import type { PageLink } from "@/lib/page-links";
import { Popover } from "../Popover";

/** Laat een open editor van deze pagina meteen ophalen wat de server erin zette (anders duurt dat tot 15 s). */
export const pokeDoc = (pageId: string) => window.dispatchEvent(new CustomEvent("homebase:doc-changed", { detail: pageId }));

type Target = { id: string; title: string; kind: string; spaceName?: string | null };

const kindIcon = (kind: string) => (kind === "row" ? <SquareCheckBig aria-hidden /> : kind === "database" ? <Table2 aria-hidden /> : <FileText aria-hidden />);
const directionIcon = (d: PageLink["direction"]) =>
  d === "beide" ? <ArrowLeftRight aria-hidden className="tt-link-dir" /> : d === "uit" ? <ArrowRight aria-hidden className="tt-link-dir" /> : <ArrowLeft aria-hidden className="tt-link-dir" />;

/**
 * Koppelingen (#37): wat bij deze notitie of taak hoort. Een koppeling is een @-verwijzing in de tekst; Koppelen zet
 * er een onderaan, het kruisje haalt de verwijzingen naar elkaar weer weg. Wat je zelf met @ typt, staat hier ook.
 */
export function NoteLinks({ pageId, initial, editable, refreshKey, onOpen }: { pageId: string; initial?: PageLink[]; editable: boolean; refreshKey?: string; onOpen: (id: string) => void }) {
  const [links, setLinks] = useState<PageLink[] | null>(initial ?? null);
  const [reload, setReload] = useState(0);
  const previousReload = useRef(reload);
  useEffect(() => {
    if (initial && !refreshKey && !reload) return;
    let stale = false;
    // Na typen even wachten tot de editor opsloeg; een nieuwe @-verwijzing staat dan ook in de koppelingen.
    const delay = reload === previousReload.current && refreshKey ? 1500 : 0;
    previousReload.current = reload;
    const timer = setTimeout(() => getPageLinksAction(pageId).then((r) => !stale && r.ok && setLinks(r.links), () => {}), delay);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [pageId, initial, refreshKey, reload]);
  if (!links) return null;
  if (!links.length && !editable) return null;

  const link = async (target: Target) => {
    const r = await linkPagesAction(pageId, target.id);
    if (!r.ok) return void showToast(r.error, { error: true });
    pokeDoc(pageId);
    setReload((n) => n + 1);
    showToast(r.already ? t("koppelingen.alGekoppeld", { titel: target.title }) : t("koppelingen.gekoppeld", { titel: target.title }));
  };
  const unlink = async (l: PageLink) => {
    const r = await unlinkPagesAction(pageId, l.id);
    if (!r.ok) return void showToast(r.error, { error: true });
    pokeDoc(pageId);
    setLinks((x) => x?.filter((y) => y.id !== l.id) ?? x);
    setReload((n) => n + 1);
    showToast(t("koppelingen.ontkoppeld", { titel: l.title }));
  };

  const picker = (
    <Popover
      label={t("koppelingen.koppelen")}
      trigger={
        <>
          <Link2 aria-hidden /> {t("koppelingen.koppelen")}
        </>
      }
      triggerClassName={links.length ? "btn ghost small tt-link-add" : "btn ghost small tt-sub-start"}
      width={320}
    >
      {(close) => <LinkSearch pageId={pageId} exclude={new Set([pageId, ...links.filter((l) => l.direction !== "in").map((l) => l.id)])} onPick={(x) => (close(), void link(x))} />}
    </Popover>
  );
  if (!links.length) return picker;

  return (
    <section className="tt-links" aria-label={t("koppelingen.kop")}>
      <p className="tt-subtasks-head">
        {t("koppelingen.kop")}
        <span className="muted">{links.length}</span>
        {editable && picker}
      </p>
      <ul>
        {links.map((l) => (
          <li key={l.id}>
            <button type="button" className="tt-link-chip" onClick={() => onOpen(l.id)} title={t(l.direction === "in" ? "koppelingen.verwijstHierheen" : l.direction === "uit" ? "koppelingen.verwijstErnaar" : "koppelingen.beide")}>
              {l.icon ? <span aria-hidden>{l.icon}</span> : kindIcon(l.kind)}
              <span className="tt-link-title">{l.title}</span>
              {directionIcon(l.direction)}
            </button>
            {editable && (
              <button type="button" className="tt-link-x" aria-label={t("koppelingen.ontkoppelen", { titel: l.title })} title={t("koppelingen.ontkoppelen", { titel: l.title })} onClick={() => void unlink(l)}>
                <X aria-hidden />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Zoeken naar een notitie, taak, item of pagina om te koppelen. */
function LinkSearch({ pageId, exclude, onPick }: { pageId: string; exclude: Set<string>; onPick: (t: Target) => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Target[] | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const q = query.trim();
    if (!q) return void setFound(null);
    const n = ++seq.current;
    const timer = setTimeout(
      () =>
        findMentionTargets(q, pageId).then(
          (r) => n === seq.current && setFound(r.pages.filter((p) => !exclude.has(p.id))),
          () => n === seq.current && setFound([]),
        ),
      200,
    );
    return () => clearTimeout(timer);
    // exclude verandert niet terwijl het venster open is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, pageId]);
  return (
    <div className="tt-label-picker">
      <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
        autoFocus
        className="tt-input"
        value={query}
        placeholder={t("koppelingen.zoeken")}
        aria-label={t("koppelingen.zoeken")}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && found?.[0]) {
            e.preventDefault();
            onPick(found[0]);
          }
        }}
      />
      <ul className="opt-list">
        {found === null ? (
          <li className="muted tt-menu-note">{t("koppelingen.uitleg")}</li>
        ) : found.length ? (
          found.map((p) => (
            <li key={p.id}>
              <button type="button" className="tt-link-hit" onClick={() => onPick(p)}>
                {kindIcon(p.kind)}
                <span className="tt-link-title">{p.title}</span>
                {p.spaceName && <span className="muted">{p.spaceName}</span>}
              </button>
            </li>
          ))
        ) : (
          <li className="muted tt-menu-note">{t("koppelingen.niets")}</li>
        )}
      </ul>
    </div>
  );
}
