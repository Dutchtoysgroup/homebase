"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { Bug, CircleCheck, ExternalLink, Lightbulb, MessageCircle, MessageSquarePlus, X } from "lucide-react";
import { sendFeedbackAction } from "@/app/actions";
import { desktop, desktopVersionFromUA } from "@/lib/desktop-client";
import { FEEDBACK_KINDS, FEEDBACK_LIMITS as L, NOT_CONFIGURED, type FeedbackKind } from "@/lib/feedback-format";

const ICONS: Record<FeedbackKind, typeof Bug> = { bug: Bug, feature: Lightbulb, other: MessageCircle };

/** Knop onderaan de zijbalk: feedback sturen, die als issue in de GitHub-repo van Homebase komt. */
export function FeedbackButton({ enabled }: { enabled: boolean }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    opener.current?.focus();
  };
  return (
    <>
      <button ref={opener} type="button" className="side-link" data-tour="feedback" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <MessageSquarePlus className="icon" aria-hidden /> Feedback geven
      </button>
      {open && createPortal(<FeedbackDialog enabled={enabled} onClose={close} />, document.body)}
    </>
  );
}

function FeedbackDialog({ enabled, onClose }: { enabled: boolean; onClose: () => void }) {
  const page = usePathname();
  const [kind, setKind] = useState<FeedbackKind>("bug");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ number: number; url: string } | null>(null);
  const [pending, start] = useTransition();
  const titleRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const closeRef = useRef(onClose);
  closeRef.current = pending ? () => {} : onClose;

  useEffect(() => {
    (titleRef.current ?? dialogRef.current?.querySelector<HTMLElement>(".dialog-actions .btn"))?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    setError(null);
    const app = desktop();
    start(async () => {
      const r = await sendFeedbackAction({
        kind,
        title,
        description,
        page,
        desktopVersion: app?.version ?? desktopVersionFromUA(),
        platform: app?.platform ?? null,
      }).catch(() => ({ ok: false as const, error: "Er ging iets mis bij het versturen. Controleer je verbinding en probeer het nog eens." }));
      if (r.ok) setDone({ number: r.number, url: r.url });
      else setError(r.error);
    });
  };

  return (
    <div className="palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !pending && onClose()}>
      <div ref={dialogRef} className="dialog feedback-dialog" role="dialog" aria-modal="true" aria-labelledby="feedback-title">
        <div className="dialog-head">
          <h2 id="feedback-title">Feedback geven</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Sluiten" disabled={pending}>
            <X aria-hidden />
          </button>
        </div>

        {done ? (
          <div className="dialog-body feedback-done" role="status">
            <CircleCheck className="feedback-done-icon" aria-hidden />
            <p>
              <b>Bedankt!</b> Je feedback staat als issue <b>#{done.number}</b> op GitHub.
            </p>
            <div className="dialog-actions">
              <a className="btn" href={done.url} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden /> Bekijk issue #{done.number}
              </a>
              <button type="button" className="btn primary" onClick={onClose}>Sluiten</button>
            </div>
          </div>
        ) : !enabled ? (
          <div className="dialog-body">
            <p className="feedback-notice">{NOT_CONFIGURED}</p>
            <div className="dialog-actions">
              <button type="button" className="btn primary" onClick={onClose}>Sluiten</button>
            </div>
          </div>
        ) : (
          <form className="dialog-body" onSubmit={submit}>
            <fieldset className="feedback-kinds">
              <legend>Soort</legend>
              {(Object.keys(FEEDBACK_KINDS) as FeedbackKind[]).map((k) => {
                const Icon = ICONS[k];
                return (
                  <label key={k} className="feedback-kind" title={FEEDBACK_KINDS[k].hint}>
                    <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
                    <Icon aria-hidden /> {FEEDBACK_KINDS[k].label}
                  </label>
                );
              })}
            </fieldset>
            <p className="muted feedback-hint">{FEEDBACK_KINDS[kind].hint}.</p>

            <label className="feedback-field">
              <span>Titel</span>
              <input
                ref={titleRef}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={L.title}
                minLength={L.titleMin}
                required
                placeholder={kind === "bug" ? "Bijvoorbeeld: opslaan lukt niet in een database" : kind === "feature" ? "Bijvoorbeeld: taken kunnen herhalen" : "Waar gaat het over?"}
                autoComplete="off"
              />
            </label>
            <label className="feedback-field">
              <span>
                Omschrijving <span className="muted">(niet verplicht)</span>
              </span>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={L.description}
                rows={6}
                placeholder={kind === "bug" ? "Wat deed je, wat gebeurde er en wat had je verwacht?" : "Vertel zo veel als je wilt."}
              />
              <span className="feedback-count muted" aria-live="polite">
                {description.length > L.description * 0.8 ? `${description.length} van ${L.description} tekens` : ""}
              </span>
            </label>

            <p className="muted feedback-privacy">
              Je feedback komt als issue in de openbare GitHub-repo van Homebase, <b>met je naam</b> (niet je e-mailadres). We sturen
              automatisch mee: de pagina waar je nu bent, de versie van Homebase, of je de app of de browser gebruikt, en welke
              browser en welk systeem.
            </p>

            {error && (
              <p className="feedback-error" role="alert">
                {error}
              </p>
            )}

            <div className="dialog-actions">
              <button type="button" className="btn ghost" onClick={onClose} disabled={pending}>Annuleren</button>
              <button type="submit" className={"btn primary" + (pending ? " is-pending" : "")} disabled={pending || title.trim().length < L.titleMin}>
                {pending ? "Versturen…" : "Versturen"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
