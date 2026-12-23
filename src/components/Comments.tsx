"use client";

import { amsterdam, vandaag } from "@/lib/datum";
import { t } from "@/lib/teksten";
import {
  Fragment,
  createContext,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import {
  Bold,
  BookmarkCheck,
  Check,
  ClipboardPaste,
  CornerDownRight,
  Eye,
  FolderOpen,
  Italic,
  Link2,
  List,
  MessageSquare,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Send,
  ThumbsUp,
  Trash2,
  UsersRound,
  Zap,
} from "lucide-react";
import {
  addCommentAction,
  noteChoicesAction,
  previewNoteAction,
  deleteCommentAction,
  editCommentAction,
  findMentionTargets,
  listCommentsAction,
  markUpdatesSeenAction,
  pinCommentAction,
  recordDecisionAction,
  resolveCommentAction,
  toggleLikeAction,
} from "@/app/actions";
import type { Decision } from "@/lib/decisions";
import type { CommentItem, CommentList, CommentThread } from "@/lib/comments";
import { AvatarFace } from "./Avatar";
import { Popover } from "./database/Popover";
import { showToast } from "./Toast";
import { alleenTouch } from "@/lib/apparaat";
import { PerApparaat } from "./PerApparaat";
import { VraagVelden } from "./VraagVelden";
import { haalWeg } from "./weghalen";
import { COMMENT_ON_TEXT, COMMENTS_CHANGED, revealQuote, type CommentOnTextDetail } from "@/lib/comment-events";
import { announceNotificationsRead } from "@/lib/notification-events";
import { Bone } from "./Skeletons";
import { commentExcerpt, pastedFiles, insertLink, parseComment, toggleList, wrapSelection, type Inline } from "@/lib/comment-format";
import { describeFileValue, isFileLink } from "@/lib/db-model";

/**
 * Reacties onder een pagina, of updates onder een item (zoals in Notion en Monday). Een gesprek heeft antwoorden en
 * kan op opgelost; met @ noem je een collega die de pagina kan openen, en die krijgt een melding.
 */

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join("") || "?"
  );
}

function when(iso: string) {
  const d = new Date(iso);
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return "zojuist";
  if (s < 3600) return `${Math.floor(s / 60)} min geleden`;
  const { day, time } = amsterdam(d);
  if (day === vandaag()) return `vandaag ${time}`;
  return d.toLocaleString("nl-NL", {
    timeZone: "Europe/Amsterdam",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Tekst met opmaak (vet, cursief, lijsten, links) en @-namen gemarkeerd. Geen HTML: alles wordt React-tekst. */
function Body({ text, names }: { text: string; names: string[] }) {
  if (!text) return null;
  const blocks = parseComment(text, names);
  return (
    <div className="comment-body">
      {blocks.map((b, i) =>
        b.t === "p" ? (
          <p key={i}>
            {b.lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                <Inlines nodes={l} />
              </Fragment>
            ))}
          </p>
        ) : b.t === "ul" ? (
          <ul key={i}>{b.items.map((it, j) => <li key={j}><Inlines nodes={it} /></li>)}</ul>
        ) : (
          <ol key={i} start={b.start}>{b.items.map((it, j) => <li key={j}><Inlines nodes={it} /></li>)}</ol>
        ),
      )}
    </div>
  );
}

function Inlines({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.t) {
          case "text":
            return <Fragment key={i}>{n.v}</Fragment>;
          case "code":
            return <code key={i}>{n.v}</code>;
          case "b":
            return <strong key={i}><Inlines nodes={n.c} /></strong>;
          case "i":
            return <em key={i}><Inlines nodes={n.c} /></em>;
          case "s":
            return <s key={i}><Inlines nodes={n.c} /></s>;
          case "link":
            return <a key={i} href={n.href} target="_blank" rel="noreferrer"><Inlines nodes={n.c} /></a>;
          case "mention":
            return <span key={i} className="mention-chip">@{n.name}</span>;
        }
      })}
    </>
  );
}

const IMAGE = /\.(png|jpe?g|gif|webp|avif)$/i;

/** Bijlagen van een update: afbeeldingen als kleine voorvertoning, de rest als chip. */
function Attachments({ refs, onRemove }: { refs: string[]; onRemove?: (ref: string) => void }) {
  if (!refs.length) return null;
  return (
    <ul className="comment-attachments" aria-label={t("updates.bijlagen")}>
      {refs.map((ref) => {
        const f = describeFileValue(ref);
        const image = f.kind === "upload" && IMAGE.test(f.name);
        const Icon = f.kind === "upload" ? Paperclip : f.kind === "link" ? Link2 : FolderOpen;
        return (
          <li key={ref} className={"comment-attachment" + (image ? " image" : "")}>
            <a href={f.href} target="_blank" rel="noreferrer" title={f.name}>
              {image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={f.href} alt={f.name} loading="lazy" />
              ) : (
                <>
                  <Icon aria-hidden /> <span>{f.name}</span>
                </>
              )}
            </a>
            {onRemove && (
              <button type="button" className="icon-btn comment-attachment-remove" aria-label={t("updates.bijlageWeg", { naam: f.name })} onClick={() => onRemove(ref)}>
                ×
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface Person {
  id: string;
  name: string;
  /** Een team (gedeelde ruimte): de leden krijgen een melding. */
  team?: { members: number };
}

/** Een knop die in een venstertje om een link vraagt. */
function LinkKnop({ label, vraag, icoon, disabled, onLink }: { label: string; vraag: string; icoon: ReactNode; disabled?: boolean; onLink: (url: string) => string | null }) {
  return (
    <Popover label={label} triggerClassName="icon-btn" width={300} disabled={disabled} trigger={<span className="icon-tip" title={label}>{icoon}</span>}>
      {(close) => (
        <VraagVelden
          velden={[{ naam: "url", label: vraag, soort: "url", voorbeeld: "https://" }]}
          knop={t("updates.linkKnop")}
          onKlaar={({ url }) => {
            const fout = onLink(url!);
            if (!fout) close();
            return fout;
          }}
        />
      )}
    </Popover>
  );
}

/** Tekstvak met @-suggesties. Houdt bij wie er genoemd is; bij versturen tellen alleen namen die nog in de tekst staan. */
function Composer({
  pageId,
  placeholder,
  initial = "",
  initialPeople = [],
  initialAttachments = [],
  autoFocus,
  bewerken = false,
  submitLabel,
  onSubmit,
  onCancel,
  focusKey,
  header,
}: {
  pageId: string;
  placeholder: string;
  initial?: string;
  initialPeople?: Person[];
  initialAttachments?: string[];
  autoFocus?: boolean;
  /** Een bestaande update aanpassen: de tekst blijft staan tot hij bewaard is. */
  bewerken?: boolean;
  submitLabel: string;
  onSubmit: (body: string, mentions: string[], teams: string[], attachments: string[]) => Promise<boolean>;
  onCancel?: () => void;
  /** Verandert dit, dan krijgt het tekstvak de focus (bij "reageren op tekst"). */
  focusKey?: number;
  /** Boven het tekstvak, bijvoorbeeld het citaat waarop je reageert. */
  header?: ReactNode;
}) {
  const [text, setText] = useState(initial);
  const [people, setPeople] = useState<Person[]>(initialPeople);
  const [attachments, setAttachments] = useState<string[]>(initialAttachments);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [options, setOptions] = useState<Person[]>([]);
  const [active, setActive] = useState(0);
  const [busy, start] = useTransition();
  const verstuurd = useRef<Promise<unknown>>(Promise.resolve());
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!focusKey || !ref.current) return;
    ref.current.focus();
    ref.current.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focusKey]);

  useEffect(() => {
    if (query === null) return;
    let stale = false;
    const t = setTimeout(() => {
      findMentionTargets(query, pageId).then(
        (r) => !stale && (setOptions([...(r.teams ?? []).map((x) => ({ id: x.id, name: x.name, team: { members: x.members } })), ...r.people]), setActive(0)),
        () => {},
      );
    }, 120);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query, pageId]);

  const grow = (el: HTMLTextAreaElement) => {
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 320) + "px";
  };

  const detect = (value: string, caret: number) => {
    const m = /(^|\s)@([^\s@]{0,30})$/.exec(value.slice(0, caret));
    setQuery(m ? m[2] : null);
    if (!m) setOptions([]);
  };

  const pick = (p: Person) => {
    const el = ref.current!;
    const caret = el.selectionStart;
    const before = text
      .slice(0, caret)
      .replace(/@([^\s@]{0,30})$/, `@${p.name} `);
    const next = before + text.slice(caret);
    setText(next);
    setPeople((cur) => (cur.some((x) => x.id === p.id) ? cur : [...cur, p]));
    setQuery(null);
    setOptions([]);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(before.length, before.length);
      grow(el);
    });
  };

  /** Opmaak toepassen op de selectie, en de cursor terugzetten. */
  const format = (fn: (v: string, a: number, b: number) => { value: string; start: number; end: number }) => {
    const el = ref.current;
    if (!el) return;
    const r = fn(text, el.selectionStart, el.selectionEnd);
    setText(r.value);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(r.start, r.end);
      grow(el);
    });
  };
  /** Geven een tekst terug als de link niet klopt; dan blijft het venstertje open. */
  const addLink = (url: string) => {
    if (!/^https?:\/\/\S+$/i.test(url)) return t("bestanden.linkFout");
    format((v, a, b) => insertLink(v, a, b, url));
    return null;
  };
  const addLinkAttachment = (url: string) => {
    if (!isFileLink(url)) return t("bestanden.linkFout");
    setAttachments((cur) => (cur.includes(url) ? cur : [...cur, url].slice(0, 10)));
    return null;
  };
  const upload = async (list: FileList | File[] | null) => {
    if (!list?.length || uploading) return;
    if (list.length + attachments.length > 10) return showToast(t("updates.teVeel"), { error: true });
    setUploading(true);
    const added: string[] = [];
    for (const file of Array.from(list)) {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("pageId", pageId);
      fd.set("purpose", "comment");
      const res = await fetch("/api/files", { method: "POST", body: fd }).catch(() => null);
      const json = res ? ((await res.json().catch(() => ({}))) as { id?: string; error?: string }) : {};
      if (!res?.ok || !json.id) {
        showToast(json.error ?? t("updates.uploadMislukt"), { error: true });
        continue;
      }
      added.push(`${json.id}/${file.name.replace(/[/\n]/g, "_").slice(0, 255) || "bestand"}`);
    }
    setUploading(false);
    if (added.length) setAttachments((cur) => [...cur, ...added].slice(0, 10));
    if (fileInput.current) fileInput.current.value = "";
  };

  const pasteImage = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find(x => ["image/png", "image/jpeg", "image/webp"].includes(x));
        if (!type) continue;
        const blob = await item.getType(type);
        await upload([new File([blob], "screenshot." + type.slice(6), { type })]);
        return;
      }
    } catch { /* Plakken met het toetsenbord blijft mogelijk zonder leesrecht. */ }
    ref.current?.focus();
    showToast(t(alleenTouch() ? "updates.geenAfbeeldingTouch" : "updates.geenAfbeelding"), { error: true });
  };

  const submit = () => {
    const body = text.trim();
    if ((!body && !attachments.length) || uploading || (bewerken && busy)) return;
    const named = people.filter((p) => body.includes(`@${p.name}`));
    const mentions = named.filter((p) => !p.team).map((p) => p.id);
    const teams = named.filter((p) => p.team).map((p) => p.id);
    // Het veld is meteen weer leeg voor de volgende update. Mislukt het, dan staat je tekst er weer, vóór wat je
    // intussen typte. Bij aanpassen blijft de tekst staan tot hij bewaard is.
    if (!bewerken) {
      setText("");
      setPeople([]);
      setAttachments([]);
      if (ref.current) ref.current.style.height = "";
    }
    start(async () => {
      // Na elkaar: twee updates kort achter elkaar houden hun volgorde.
      const poging = verstuurd.current.then(() => onSubmit(body, mentions, teams, attachments)).catch(() => {
        showToast(t("opslaan.nietOpgeslagen"), { error: true });
        return false;
      });
      verstuurd.current = poging;
      if ((await poging) || bewerken) return;
      setText((nu) => (nu.trim() ? `${body}\n${nu}` : body));
      setPeople((nu) => [...people, ...nu.filter((p) => !people.some((x) => x.id === p.id))]);
      setAttachments((nu) => [...new Set([...attachments, ...nu])].slice(0, 10));
      requestAnimationFrame(() => ref.current && grow(ref.current));
    });
  };

  const open = query !== null && options.length > 0;
  return (
    <div className="comment-composer">
      {header}
      <div className="comment-input">
        <textarea
          ref={ref}
          value={text}
          rows={1}
          maxLength={5000}
          placeholder={placeholder}
          aria-label={placeholder}
          autoFocus={autoFocus}
          onChange={(e) => {
            setText(e.target.value);
            detect(e.target.value, e.target.selectionStart);
            grow(e.target);
          }}
          onPasteCapture={(e) => {
            e.stopPropagation();
            const pasted = pastedFiles(e.clipboardData);
            if (pasted.length) {
              e.preventDefault();
              void upload(pasted);
            }
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === "b" || e.key === "i")) {
              e.preventDefault();
              format((v, a, b) => wrapSelection(v, a, b, e.key === "b" ? "**" : "*"));
              return;
            }
            if (open) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setActive(
                  (a) =>
                    (a + (e.key === "ArrowDown" ? 1 : options.length - 1)) %
                    options.length,
                );
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                pick(options[active]!);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setQuery(null);
                return;
              }
            }
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            } else if (e.key === "Escape" && onCancel) onCancel();
          }}
          onBlur={() => setTimeout(() => setQuery(null), 150)}
        />
        {open && (
          <ul
            className="comment-mentions menu"
            role="listbox"
            aria-label="Collega noemen"
          >
            {options.map((p, i) => (
              <li key={p.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  className={"menu-item" + (i === active ? " active" : "")}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(p);
                  }}
                >
                  <span className={"avatar small" + (p.team ? " team" : "")} aria-hidden>
                    {p.team ? <UsersRound /> : <AvatarFace userId={p.id}>{initials(p.name)}</AvatarFace>}
                  </span>
                  {p.name}
                  {p.team && <span className="muted mention-team">{p.team.members === 1 ? t("updates.teamLid") : t("updates.teamLeden", { n: p.team.members })}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Attachments refs={attachments} onRemove={(r) => setAttachments((cur) => cur.filter((x) => x !== r))} />
      <div className="comment-composer-actions">
        <span className="comment-format" role="toolbar" aria-label={t("updates.opmaak")}>
          <button type="button" className="icon-btn" title={t("updates.vet")} aria-label={t("updates.vet")} onMouseDown={(e) => e.preventDefault()} onClick={() => format((v, a, b) => wrapSelection(v, a, b, "**"))}>
            <Bold aria-hidden />
          </button>
          <button type="button" className="icon-btn" title={t("updates.cursief")} aria-label={t("updates.cursief")} onMouseDown={(e) => e.preventDefault()} onClick={() => format((v, a, b) => wrapSelection(v, a, b, "*"))}>
            <Italic aria-hidden />
          </button>
          <button type="button" className="icon-btn" title={t("updates.lijst")} aria-label={t("updates.lijst")} onMouseDown={(e) => e.preventDefault()} onClick={() => format(toggleList)}>
            <List aria-hidden />
          </button>
          <LinkKnop label={t("updates.link")} vraag={t("updates.linkVraag")} icoon={<Link2 aria-hidden />} onLink={addLink} />
          <button type="button" className="icon-btn" title={t("updates.bijlage")} aria-label={t("updates.bijlage")} disabled={uploading || attachments.length >= 10} onClick={() => fileInput.current?.click()}>
            {uploading ? "…" : <Paperclip aria-hidden />}
          </button>
          <LinkKnop label={t("bestanden.linkToevoegen")} vraag={t("bestanden.linkPlaats")} icoon={<FolderOpen aria-hidden />} disabled={attachments.length >= 10} onLink={addLinkAttachment} />
          <button type="button" className="icon-btn" title={t("updates.plak")} aria-label={t("updates.plak")}
            disabled={uploading || attachments.length >= 10} onClick={() => void pasteImage()}>
            <ClipboardPaste aria-hidden />
          </button>
          <input ref={fileInput} type="file" multiple hidden onChange={(e) => void upload(e.target.files)} />
        </span>
        <span className="muted hint">
          <PerApparaat muis={t("updates.hint")} touch={t("updates.hintTouch")} />
        </span>
        {onCancel && (
          <button type="button" className="btn ghost small" onClick={onCancel}>
            Annuleren
          </button>
        )}
        <button
          type="button"
          className="btn primary small"
          disabled={(!text.trim() && !attachments.length) || uploading}
          onClick={submit}
        >
          <Send aria-hidden /> {busy ? t("updates.bezig") : submitLabel}
        </button>
      </div>
    </div>
  );
}

const DecisionContext = createContext<(Pick<CommentList, "decisions" | "canPin"> & { verberg: (id: string, weg: boolean) => void }) | null>(null);

function DecisionLog({ decisions, names }: { decisions: Decision[]; names: string[] }) {
  if (!decisions.length) return null;
  const byId = new Map(decisions.map(d => [d.id, d]));
  const entry = (d: Decision) => (
    <div key={d.id} className="decision-entry">
      <small className="muted">{d.author} · {new Date(d.createdAt).toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam" })}</small>
      <Body text={d.body} names={names} />
      <p><b>{t("besluit.reden")}</b> {d.reason}</p>
    </div>
  );
  return (
    <section className="decision-log">
      <h3><BookmarkCheck aria-hidden size={16} /> {t("besluit.actueel")}</h3>
      {decisions.filter(d => !d.replacedBy).map(current => {
        const earlier: Decision[] = [];
        for (let d = current.replacesId && byId.get(current.replacesId); d; d = d.replacesId && byId.get(d.replacesId)) earlier.push(d);
        return (
          <div key={current.id}>
            {entry(current)}
            {earlier.length > 0 && <details>
              <summary>{t("besluit.geschiedenis", { n: earlier.length })}</summary>
              {earlier.map(entry)}
            </details>}
          </div>
        );
      })}
    </section>
  );
}

function DecisionControl({ comment, refresh }: { comment: CommentItem; refresh: () => void }) {
  const data = useContext(DecisionContext);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [replaces, setReplaces] = useState("");
  const [busy, setBusy] = useState(false);
  if (!data || !comment.body.trim()) return null;
  const saved = data.decisions.find(d => d.commentId === comment.id);
  if (saved) return <span className="tag neutral">{t(saved.replacedBy ? "besluit.vervangen" : "besluit.titel")}</span>;
  if (!data.canPin) return null;
  if (!open) return (
    <button className="btn ghost small" type="button" onClick={() => setOpen(true)}>
      <BookmarkCheck aria-hidden /> {t("besluit.vastleggen")}
    </button>
  );
  const current = data.decisions.filter(d => !d.replacedBy);
  const submit = async () => {
    setBusy(true);
    try {
      const result = await recordDecisionAction({ commentId: comment.id, reason, replacesId: replaces || undefined });
      if (result.ok) {
        setOpen(false);
        showToast(t("besluit.opgeslagen"));
      } else showToast(result.error, { error: true });
      refresh();
    } catch { showToast(t("besluit.fout"), { error: true }); }
    finally { setBusy(false); }
  };
  return (
    <div className="decision-form">
      <label>{t("besluit.reden")}
        <textarea autoFocus maxLength={2000} rows={2} value={reason} onChange={e => setReason(e.target.value)} />
      </label>
      {current.length > 0 && <label>{t("besluit.vervangt")}
        <select value={replaces} onChange={e => setReplaces(e.target.value)}>
          <option value="">{t("besluit.geen")}</option>
          {current.map(d => <option key={d.id} value={d.id}>{commentExcerpt(d.body, [], 90)}</option>)}
        </select>
      </label>}
      <small className="muted">{t("besluit.uitleg")}</small>
      <div>
        <button type="button" className="btn primary small" disabled={busy || !reason.trim()} onClick={submit}>{t("besluit.bewaren")}</button>
        <button type="button" className="btn ghost small" disabled={busy} onClick={() => setOpen(false)}>{t("updates.annuleren")}</button>
      </div>
    </div>
  );
}

function Comment({
  c,
  pageId,
  names,
  people,
  onChanged,
  root,
  canComment,
}: {
  c: CommentItem;
  pageId: string;
  names: string[];
  people: Record<string, string>;
  onChanged: (list?: CommentList | null) => void;
  canComment: boolean;
  root?: { thread: CommentThread; canComment: boolean; canPin: boolean; onReply: () => void };
}) {
  const [editing, setEditing] = useState(false);
  const ctx = useContext(DecisionContext);
  const [, start] = useTransition();

  const act = (run: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const r = await run();
      if (!r.ok) showToast(r.error ?? "Dat is niet gelukt.", { error: true });
      onChanged();
    });

  return (
    <div className="comment" id={`reactie-${c.id}`}>
      <span
        className={"avatar small" + (c.automation ? " bot" : "")}
        aria-hidden
      >
        {c.automation ? <Zap /> : <AvatarFace userId={c.authorId}>{initials(c.authorName)}</AvatarFace>}
      </span>
      <div className="comment-main">
        <div className="comment-head">
          <b>{c.automation ?? c.authorName}</b>
          {c.automation && <span className="muted">namens {c.authorName}</span>}
          <time
            className="muted"
            dateTime={c.createdAt}
            title={new Date(c.createdAt).toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam" })}
          >
            {when(c.createdAt)}
          </time>
          {c.editedAt && <span className="muted">(aangepast)</span>}
          <span className="comment-tools">
            {root?.canPin && (
              <button
                type="button"
                className="icon-btn"
                title={root.thread.pinnedAt ? t("updates.losmaken") : t("updates.vastzetten")}
                aria-label={root.thread.pinnedAt ? t("updates.losmaken") : t("updates.vastzetten")}
                onClick={() => act(() => pinCommentAction(c.id, !root.thread.pinnedAt))}
              >
                {root.thread.pinnedAt ? <PinOff /> : <Pin />}
              </button>
            )}
            {root?.canComment && (
              <button
                type="button"
                className="icon-btn"
                title={root.thread.resolvedAt ? "Weer openen" : "Opgelost"}
                aria-label={
                  root.thread.resolvedAt
                    ? "Gesprek weer openen"
                    : "Gesprek op opgelost zetten"
                }
                onClick={() =>
                  act(() => resolveCommentAction(c.id, !root.thread.resolvedAt))
                }
              >
                {root.thread.resolvedAt ? <RotateCcw /> : <Check />}
              </button>
            )}
            {c.canEdit && (
              <button
                type="button"
                className="icon-btn"
                title="Aanpassen"
                aria-label={t("updates.aanpassen")}
                onClick={() => setEditing(true)}
              >
                <Pencil />
              </button>
            )}
            {c.canDelete && (
              <button
                type="button"
                className="icon-btn"
                title="Verwijderen"
                aria-label={t("updates.verwijderen")}
                onClick={() => {
                  const n = root?.thread.replies.length ?? 0;
                  void haalWeg({
                    apply: () => ctx?.verberg(c.id, true),
                    revert: () => ctx?.verberg(c.id, false),
                    haal: () => deleteCommentAction(c.id),
                    weg: n > 1 ? t("ongedaan2.update.gesprekWeg", { n }) : t(n ? "ongedaan2.update.gesprekWegEen" : "ongedaan2.update.weg"),
                    terug: t("ongedaan2.update.terug"),
                    scope: `row:${pageId}`,
                    after: () => {
                      ctx?.verberg(c.id, false);
                      onChanged();
                    },
                  }).then((ok) => ok && onChanged());
                }}
              >
                <Trash2 />
              </button>
            )}
          </span>
        </div>
        {c.quote && (
          <button
            type="button"
            className="comment-quote"
            title="Laat zien waar in de tekst"
            onClick={() => !revealQuote(c.quote!) && showToast("Deze tekst staat niet meer op de pagina.")}
          >
            {c.quote}
          </button>
        )}
        {editing ? (
          <Composer
            pageId={pageId}
            placeholder={t("updates.aanpassen")}
            initial={c.body}
            initialPeople={c.mentions.flatMap((id) =>
              people[id] ? [{ id, name: people[id] }] : [],
            )}
            initialAttachments={c.attachments}
            autoFocus
            bewerken
            submitLabel="Bewaren"
            onCancel={() => setEditing(false)}
            onSubmit={async (body, mentions, _teams, attachments) => {
              const r = await editCommentAction(c.id, { body, mentions, attachments });
              if (!r.ok) {
                showToast(r.error, { error: true });
                return false;
              }
              setEditing(false);
              onChanged();
              return true;
            }}
          />
        ) : (
          <>
            <Body text={c.body} names={names} />
            <Attachments refs={c.attachments} />
          </>
        )}
        {!editing && <DecisionControl comment={c} refresh={onChanged} />}
        {!editing && (
          <div className="comment-foot">
            <LikeButton c={c} canLike={canComment} onChanged={onChanged} />
            {root &&
              !root.thread.resolvedAt &&
              root.canComment &&
              root.thread.replies.length === 0 && (
                <button
                  type="button"
                  className="btn ghost small comment-reply"
                  onClick={root.onReply}
                >
                  <CornerDownRight aria-hidden /> Antwoorden
                </button>
              )}
            {c.seenBy.length > 0 && (
              <span className="comment-seen muted" title={t("updates.gezienDoor", { wie: c.seenBy.join(", ") })}>
                <Eye aria-hidden /> {c.seenBy.length === 1 ? t("updates.gezienDoor", { wie: c.seenBy[0]! }) : t("updates.gezienAantal", { n: c.seenBy.length })}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** 👍 op een update: aantal, met in de tooltip wie. */
function LikeButton({ c, canLike, onChanged }: { c: CommentItem; canLike: boolean; onChanged: (list?: CommentList | null) => void }) {
  const [state, setState] = useState({ mine: c.likedByMe, n: c.likedBy.length });
  useEffect(() => setState({ mine: c.likedByMe, n: c.likedBy.length }), [c.likedByMe, c.likedBy.length]);
  if (!canLike && state.n === 0) return null;
  const who = c.likedBy.length ? t("updates.duimVan", { wie: c.likedBy.join(", ") }) : t("updates.duim");
  return (
    <button
      type="button"
      className={"btn ghost small comment-like" + (state.mine ? " on" : "")}
      aria-pressed={state.mine}
      disabled={!canLike}
      title={who}
      aria-label={`${t("updates.duim")}${state.n ? ` (${state.n})` : ""}`}
      onClick={async () => {
        setState((x) => ({ mine: !x.mine, n: x.n + (x.mine ? -1 : 1) }));
        const r = await toggleLikeAction(c.id);
        if (!r.ok) showToast(r.error, { error: true });
        onChanged();
      }}
    >
      <ThumbsUp aria-hidden /> {state.n > 0 && <span>{state.n}</span>}
    </button>
  );
}

function Thread({
  thread,
  pageId,
  names,
  people,
  canComment,
  canPin,
  onChanged,
}: {
  thread: CommentThread;
  pageId: string;
  names: string[];
  people: Record<string, string>;
  canComment: boolean;
  canPin: boolean;
  onChanged: (list?: CommentList | null) => void;
}) {
  const [replying, setReplying] = useState(false);
  const resolved = Boolean(thread.resolvedAt);
  return (
    <section
      className={"comment-thread" + (resolved ? " resolved" : "") + (thread.pinnedAt ? " pinned" : "")}
      aria-label={`Gesprek van ${thread.authorName}`}
    >
      {thread.pinnedAt && (
        <p className="comment-pinned muted">
          <Pin aria-hidden /> {thread.pinnedByName ? t("updates.vastgezetDoor", { wie: thread.pinnedByName }) : t("updates.vastgezet")}
        </p>
      )}
      {resolved && (
        <p className="comment-resolved muted">
          <Check aria-hidden /> Opgelost
          {thread.resolvedByName ? ` door ${thread.resolvedByName}` : ""}
        </p>
      )}
      <Comment
        c={thread}
        pageId={pageId}
        names={names}
        people={people}
        onChanged={onChanged}
        canComment={canComment && !resolved}
        root={{ thread, canComment, canPin, onReply: () => setReplying(true) }}
      />
      {thread.replies.map((r) => (
        <div key={r.id} className="comment-reply-item">
          <Comment
            c={r}
            pageId={pageId}
            names={names}
            people={people}
            onChanged={onChanged}
            canComment={canComment && !resolved}
          />
        </div>
      ))}
      {canComment && !resolved && (thread.replies.length > 0 || replying) && (
        <div className="comment-reply-item">
          <Composer
            pageId={pageId}
            placeholder="Antwoorden…"
            autoFocus={replying}
            submitLabel="Antwoorden"
            onCancel={
              thread.replies.length ? undefined : () => setReplying(false)
            }
            onSubmit={async (body, mentions, teams, attachments) => {
              const r = await addCommentAction(pageId, {
                body,
                mentions,
                teams,
                attachments,
                parentId: thread.id,
              });
              if (!r.ok) {
                showToast(r.error, { error: true });
                return false;
              }
              announceNotificationsRead(r.readNotifications);
              onChanged(r.list);
              return true;
            }}
          />
        </div>
      )}
    </section>
  );
}

export function Comments({
  pageId,
  variant,
  initial = null,
}: {
  pageId: string;
  variant: "page" | "item";
  initial?: CommentList | null;
}) {
  const [data, setData] = useState(initial);
  const [showResolved, setShowResolved] = useState(false);
  // Net verwijderd: meteen uit beeld, ook als de lijst van de server hem nog heeft.
  const [weg, setWeg] = useState<ReadonlySet<string>>(new Set());
  const verberg = useCallback((id: string, uit: boolean) => setWeg((cur) => {
    const next = new Set(cur);
    if (uit) next.add(id);
    else next.delete(id);
    return next;
  }), []);
  const scrolled = useRef(false);

  const load = useCallback((list?: CommentList | null) => {
    if (list) {
      setData(list);
      return;
    }
    listCommentsAction(pageId).then(
      (r) => {
        if (!r.ok) return;
        setData({
          decisions: r.decisions,
          threads: r.threads,
          canComment: r.canComment,
          people: r.people,
          canPin: r.canPin,
        });
        announceNotificationsRead(r.readNotifications);
      },
      () => {},
    );
  }, [pageId]);

  useEffect(() => {
    if (!initial) load();
    else if (initial.threads.length) void markUpdatesSeenAction(pageId).then(announceNotificationsRead, () => {});
    const refresh = () => document.visibilityState === "visible" && load();
    const t = setInterval(refresh, 30_000);
    const veranderd = (e: Event) => (e as CustomEvent<string>).detail === pageId && load();
    window.addEventListener("focus", refresh);
    window.addEventListener(COMMENTS_CHANGED, veranderd);
    return () => {
      clearInterval(t);
      window.removeEventListener(COMMENTS_CHANGED, veranderd);
      window.removeEventListener("focus", refresh);
    };
  }, [load, initial, pageId]);

  // Vanuit een melding: naar die reactie scrollen (ook als hij in een opgelost gesprek zit).
  useEffect(() => {
    if (!data || scrolled.current) return;
    const hash = window.location.hash.slice(1);
    if (!hash.startsWith("reactie-")) return;
    const target = hash.slice("reactie-".length);
    const inResolved = data.threads.some(
      (t) =>
        t.resolvedAt &&
        (t.id === target || t.replies.some((r) => r.id === target)),
    );
    if (inResolved && !showResolved) {
      setShowResolved(true);
      return;
    }
    scrolled.current = true;
    requestAnimationFrame(() => {
      const el = document.getElementById(hash);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.classList.add("flash");
    });
  }, [data, showResolved]);

  // Namen die als @-vermelding in de tekst kunnen staan.
  const names = useMemo(() => Object.values(data?.people ?? {}), [data]);

  const label = t("updates.titel");
  if (!data) {
    return (
      <section className="comments" aria-label={label} aria-busy>
        <h2 className="comments-title">
          <MessageSquare aria-hidden /> {label}
        </h2>
        <Bone h={38} style={{ borderRadius: 10 }} />
      </section>
    );
  }

  const zicht = weg.size ? data.threads.filter((t) => !weg.has(t.id)).map((t) => ({ ...t, replies: t.replies.filter((r) => !weg.has(r.id)) })) : data.threads;
  const open = zicht.filter((t) => !t.resolvedAt);
  const resolved = zicht.filter((t) => t.resolvedAt);
  return (
    <DecisionContext.Provider value={{ decisions: data.decisions, canPin: data.canPin, verberg }}>
    <section className="comments" id="reacties" aria-label={label}>
      <h2 className="comments-title">
        <MessageSquare aria-hidden /> {label}
        {open.length > 0 && <span className="tag neutral">{open.length}</span>}
      </h2>
      <DecisionLog decisions={data.decisions} names={names} />
      {variant === "item" ? (
        <>
          {data.canComment && (
            <NewComment pageId={pageId} variant={variant} onChanged={load} />
          )}
          {[...open].reverse().map((t) => (
            <Thread
              key={t.id}
              thread={t}
              pageId={pageId}
              names={names}
              people={data.people}
              canComment={data.canComment}
              canPin={data.canPin}
              onChanged={load}
            />
          ))}
        </>
      ) : (
        <>
          {open.map((t) => (
            <Thread
              key={t.id}
              thread={t}
              pageId={pageId}
              names={names}
              people={data.people}
              canComment={data.canComment}
              canPin={data.canPin}
              onChanged={load}
            />
          ))}
          {data.canComment && (
            <NewComment pageId={pageId} variant={variant} onChanged={load} />
          )}
        </>
      )}
      {open.length === 0 && !data.canComment && (
        <p className="muted">{t("updates.geen")}</p>
      )}
      {resolved.length > 0 && (
        <>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => setShowResolved((s) => !s)}
            aria-expanded={showResolved}
          >
            {showResolved
              ? "Opgeloste gesprekken verbergen"
              : `${resolved.length} opgelost${resolved.length === 1 ? "" : "e"} gesprek${resolved.length === 1 ? "" : "ken"} tonen`}
          </button>
          {showResolved &&
            resolved.map((t) => (
              <Thread
                key={t.id}
                thread={t}
                pageId={pageId}
                names={names}
                people={data.people}
                canComment={data.canComment}
                canPin={data.canPin}
                onChanged={load}
              />
            ))}
        </>
      )}
    </section>
    </DecisionContext.Provider>
  );
}

export function BoardMaterials({ pageId }: { pageId: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (ref.current && (location.hash === "#materialen" || location.hash.startsWith("#reactie-"))) ref.current.open = true;
  }, []);
  return (
    <details ref={ref} id="materialen" className="board-materials" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>{t("updates.delen")}</summary>
      <p className="muted">{t("updates.gedeeld")}</p>
      {open && <Comments pageId={pageId} variant="item" />}
    </details>
  );
}

function NoteCopy({ pageId, onChanged }: { pageId: string; onChanged: (list?: CommentList | null) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<{ id: string; title: string }[] | null>(null);
  const [draft, setDraft] = useState<{ noteId: string; body: string; files: { id: string; name: string }[]; ids: string[] } | null>(null);
  useEffect(() => {
    if (!open || draft) return;
    let stale = false;
    const timer = setTimeout(() => {
      noteChoicesAction(query).then(rows => { if (!stale) setOptions(rows); }, () => {
        if (!stale) { setOptions([]); showToast(t("updates.laadFout"), { error: true }); }
      });
    }, query ? 200 : 0);
    return () => { stale = true; clearTimeout(timer); };
  }, [open, query, draft]);
  const close = () => { setOpen(false); setDraft(null); setQuery(""); setOptions(null); };
  const pick = async (noteId: string) => {
    setBusy(true);
    try {
      const r = await previewNoteAction(noteId);
      if (r.ok) setDraft({ noteId, body: r.body, files: r.files, ids: [] });
      else showToast(r.error, { error: true });
    } catch { showToast(t("updates.laadFout"), { error: true }); }
    finally { setBusy(false); }
  };
  const submit = async () => {
    if (!draft || busy) return;
    setBusy(true);
    try {
      const r = await addCommentAction(pageId, { body: draft.body,
        copyFromNote: draft.ids.length ? { noteId: draft.noteId, fileIds: draft.ids } : undefined });
      if (!r.ok) return showToast(r.error, { error: true });
      close();
      announceNotificationsRead(r.readNotifications);
      onChanged(r.list);
    } catch { showToast(t("updates.uploadMislukt"), { error: true }); }
    finally { setBusy(false); }
  };
  if (!open) return <button type="button" className="btn small ghost" onClick={() => setOpen(true)}>{t("updates.kopie")}</button>;
  return (
    <div className="note-copy">
      {draft ? <>
        <p>{t("updates.kopieInfo")}</p>
        <textarea rows={5} aria-label={t("updates.kopieTekst")} value={draft.body} disabled={busy}
          onChange={e => setDraft({ ...draft, body: e.target.value })} />
        {draft.body.length > 5000 && <p role="alert">{t("updates.inkorten")}</p>}
        {draft.files.map(f => <label className="check-row" key={f.id}>
          <input type="checkbox" checked={draft.ids.includes(f.id)} disabled={busy || (draft.ids.length >= 10 && !draft.ids.includes(f.id))}
            onChange={e => setDraft({ ...draft, ids: e.target.checked ? [...draft.ids, f.id] : draft.ids.filter(id => id !== f.id) })} />
          <a target="_blank" rel="noreferrer" href={"/api/files/" + f.id}>{f.name}</a>
        </label>)}
        <button type="button" className="btn primary small" disabled={busy || draft.body.length > 5000 || (!draft.body.trim() && !draft.ids.length)} onClick={() => void submit()}>{t("updates.kopiePlaatsen")}</button>
      </> : <>
        <input autoFocus maxLength={200} aria-label={t("updates.zoekNotitie")} placeholder={t("updates.zoekNotitie")} value={query} onChange={e => { setQuery(e.target.value); setOptions(null); }} />
        <div className="item-picker-list">
          {options?.map(o => <button key={o.id} type="button" className="menu-item" disabled={busy} onClick={() => void pick(o.id)}>{o.title}</button>)}
          {!options?.length && <p className="muted">{t(options ? "updates.geenNotitie" : "updates.laden")}</p>}
        </div>
      </>}
      <button className="btn ghost small" type="button" disabled={busy} onClick={close}>{t("updates.annuleren")}</button>
    </div>
  );
}

function NewComment({ pageId, variant, onChanged }: { pageId: string; variant: "page" | "item"; onChanged: (list?: CommentList | null) => void }) {
  const [quote, setQuote] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState(0);
  // De editor vraagt om een reactie op een stuk tekst: citaat erboven, tekstvak in beeld.
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<CommentOnTextDetail>).detail;
      if (d.pageId !== pageId) return;
      setQuote(d.quote);
      setFocusKey((k) => k + 1);
    };
    window.addEventListener(COMMENT_ON_TEXT, on);
    return () => window.removeEventListener(COMMENT_ON_TEXT, on);
  }, [pageId]);
  return (
    <>
    <NoteCopy key={pageId} pageId={pageId} onChanged={onChanged} />
    <Composer
      pageId={pageId}
      focusKey={focusKey}
      header={
        quote ? (
          <div className="comment-quote pending">
            <span>{quote}</span>
            <button type="button" className="icon-btn" aria-label="Citaat weghalen" onClick={() => setQuote(null)}>
              ×
            </button>
          </div>
        ) : null
      }
      placeholder={quote ? "Wat wil je hierover zeggen?" : variant === "item" ? t("updates.schrijfItem") : t("updates.schrijfPagina")}
      submitLabel={variant === "item" ? "Plaatsen" : "Reageren"}
      onSubmit={async (body, mentions, teams, attachments) => {
        const r = await addCommentAction(pageId, { body, mentions, teams, attachments, quote });
        if (!r.ok) {
          showToast(r.error, { error: true });
          return false;
        }
        setQuote(null);
        announceNotificationsRead(r.readNotifications);
        onChanged(r.list);
        return true;
      }}
    />
    </>
  );
}
