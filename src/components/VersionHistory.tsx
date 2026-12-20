"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { History, RotateCcw, X } from "lucide-react";
import { listVersionsAction, restoreVersionAction, versionContentAction } from "@/app/actions";
import type { VersionList } from "@/lib/versions";
import { useIsDark } from "./ThemeSync";
import { t } from "@/lib/teksten";
import { versionRestoreStep } from "@/lib/undo-steps";
import { showToast } from "./Toast";
import { offerUndo } from "./UndoLayer";

/**
 * Paginageschiedenis, zoals in Notion: links de versies (nieuwste eerst), rechts een voorbeeld. Het voorbeeld staat in
 * een afgeschermd venster zonder scripts, zodat inhoud van een oude versie niets op de pagina kan doen.
 */

function stamp(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  const time = d.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return `Vandaag ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `Gisteren ${time}`;
  return d.toLocaleString("nl-NL", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

const FRAME_CSS = `
  body { font: 15px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; margin: 0; padding: 20px 24px; color: light-dark(#1a1a1a, #eee); background: light-dark(#fff, #1c1c1c); }
  h1 { font-size: 26px; margin: 0 0 16px; }
  h1, h2, h3 { line-height: 1.25; }
  img, video { max-width: 100%; height: auto; border-radius: 6px; }
  table { border-collapse: collapse; } td, th { border: 1px solid #8884; padding: 4px 8px; }
  pre { background: #8881; padding: 10px; border-radius: 6px; overflow: auto; }
  blockquote { border-left: 3px solid #8886; margin-left: 0; padding-left: 12px; color: #666; }
  a { color: light-dark(#4a7a1c, #9cd67a); }
`;

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

export function VersionHistory({ pageId }: { pageId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn ghost" onClick={() => setOpen(true)} title="Eerdere versies van deze pagina" aria-label="Geschiedenis">
        <History aria-hidden /> <span className="btn-label">Geschiedenis</span>
      </button>
      {open && <HistoryDialog pageId={pageId} onClose={() => setOpen(false)} />}
    </>
  );
}

function HistoryDialog({ pageId, onClose }: { pageId: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const dark = useIsDark();
  const router = useRouter();
  const [list, setList] = useState<VersionList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; html: string; title: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
    listVersionsAction(pageId).then(
      (r) => {
        if (!r.ok) return setError(r.error);
        setList(r);
        if (r.versions[0]) setSelected(r.versions[0].id);
      },
      () => setError("De geschiedenis kon niet geladen worden."),
    );
  }, [pageId]);

  useEffect(() => {
    if (!selected) return;
    let stale = false;
    versionContentAction(selected).then(
      (r) => {
        if (stale) return;
        if (!r.ok) return setError(r.error);
        setPreview({ id: selected, html: r.html, title: r.title });
      },
      () => !stale && setError("Deze versie kon niet geladen worden."),
    );
    return () => {
      stale = true;
    };
  }, [selected]);

  /**
   * Besluit 47: geen vraag vooraf. Terugzetten bewaart eerst de huidige stand als versie; Ongedaan maken (melding en
   * Ctrl+Z) zet die weer terug, zolang niemand de pagina intussen wijzigde.
   */
  const restore = async () => {
    if (!selected || !list) return;
    const v = list.versions.find((x) => x.id === selected);
    if (!v) return;
    const known = new Set(list.versions.map((x) => x.id));
    setBusy(true);
    const r = await restoreVersionAction(selected);
    if (!r.ok) {
      setBusy(false);
      return showToast(r.error, { error: true });
    }
    // De stand van vlak ervoor: de versie die er nu bij kwam.
    const after = await listVersionsAction(pageId).catch(() => null);
    setBusy(false);
    const saved = after?.ok ? after.versions.find((x) => !known.has(x.id) && x.restore) : undefined;
    const text = t("ongedaan2.versie.teruggezet", { wanneer: stamp(v.editedAt).toLowerCase() });
    if (after?.ok && saved) {
      offerUndo(
        text,
        versionRestoreStep({ savedVersionId: saved.id, updatedAt: after.current.updatedAt }, {
          current: () => listVersionsAction(pageId),
          restore: restoreVersionAction,
          after: () => router.refresh(),
        }),
      );
    } else showToast(text);
    ref.current?.close();
    router.refresh();
  };

  const srcDoc = preview
    ? `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>:root { color-scheme: ${dark ? "dark" : "light"}; }${FRAME_CSS}</style></head><body><h1>${esc(preview.title || "Naamloos")}</h1>${preview.html}</body></html>`
    : "";

  return (
    <dialog ref={ref} className="history-dialog" onClose={onClose} aria-labelledby="history-title">
      <header className="history-head">
        <History aria-hidden />
        <h2 id="history-title">Geschiedenis</h2>
        <span className="spacer" />
        {list?.canRestore && selected && (
          <button type="button" className="btn primary small" disabled={busy || preview?.id !== selected} onClick={restore}>
            <RotateCcw aria-hidden /> Deze versie terugzetten
          </button>
        )}
        <button type="button" className="icon-btn" aria-label="Sluiten" onClick={() => ref.current?.close()}>
          <X aria-hidden />
        </button>
      </header>
      {error && <p className="db-error" role="alert">{error}</p>}
      {!list && !error && <p className="muted history-empty">Laden…</p>}
      {list && list.versions.length === 0 && (
        <p className="muted history-empty">
          Nog geen eerdere versies. Zodra iemand deze pagina wijzigt, bewaart Homebase de stand van daarvoor (hoogstens eens per tien minuten, 90 dagen lang).
        </p>
      )}
      {list && list.versions.length > 0 && (
        <div className="history-body">
          <ul className="history-list" aria-label="Versies">
            <li className="history-current muted">
              <b>Huidige versie</b>
              <span>{stamp(list.current.updatedAt)}{list.current.updatedByName ? ` · ${list.current.updatedByName}` : ""}</span>
            </li>
            {list.versions.map((v) => (
              <li key={v.id}>
                <button type="button" className={"history-item" + (v.id === selected ? " active" : "")} aria-pressed={v.id === selected} onClick={() => setSelected(v.id)}>
                  <b>{stamp(v.editedAt)}</b>
                  <span className="muted">
                    {v.editedByName ?? "Onbekend"}
                    {v.restore ? " · vóór terugzetten" : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="history-preview">
            {preview?.id === selected ? (
              <iframe title="Voorbeeld van deze versie" sandbox="allow-popups" srcDoc={srcDoc} />
            ) : (
              <p className="muted history-empty">Laden…</p>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
