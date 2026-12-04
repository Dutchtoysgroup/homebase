"use client";

import { t } from "@/lib/teksten";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import {
  Check,
  CornerDownRight,
  Eye,
  MessageSquare,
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
  deleteCommentAction,
  editCommentAction,
  findMentionTargets,
  listCommentsAction,
  pinCommentAction,
  resolveCommentAction,
  toggleLikeAction,
} from "@/app/actions";
import type { CommentItem, CommentList, CommentThread } from "@/lib/comments";
import { showToast } from "./Toast";
import { COMMENT_ON_TEXT, revealQuote, type CommentOnTextDetail } from "@/lib/comment-events";
import { Bone } from "./Skeletons";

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
  if (s < 86_400 && new Date().getDate() === d.getDate())
    return `vandaag ${d.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}`;
  return d.toLocaleString("nl-NL", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Tekst met @-namen gemarkeerd en links klikbaar. */
function Body({ text, names }: { text: string; names: string[] }) {
  const parts: ReactNode[] = [];
  const escaped = names
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(
    `(https?://[^\\s]+)${escaped.length ? `|@(${escaped.join("|")})` : ""}`,
    "g",
  );
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) parts.push(text.slice(last, m.index));
    if (m[1])
      parts.push(
        <a key={m.index} href={m[1]} target="_blank" rel="noreferrer">
          {m[1]}
        </a>,
      );
    else
      parts.push(
        <span key={m.index} className="mention-chip">
          @{m[2]}
        </span>,
      );
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <div className="comment-body">{parts}</div>;
}

interface Person {
  id: string;
  name: string;
  /** Een team (gedeelde ruimte): de leden krijgen een melding. */
  team?: { members: number };
}

/** Tekstvak met @-suggesties. Houdt bij wie er genoemd is; bij versturen tellen alleen namen die nog in de tekst staan. */
function Composer({
  pageId,
  placeholder,
  initial = "",
  initialPeople = [],
  autoFocus,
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
  autoFocus?: boolean;
  submitLabel: string;
  onSubmit: (body: string, mentions: string[], teams: string[]) => Promise<boolean>;
  onCancel?: () => void;
  /** Verandert dit, dan krijgt het tekstvak de focus (bij "reageren op tekst"). */
  focusKey?: number;
  /** Boven het tekstvak, bijvoorbeeld het citaat waarop je reageert. */
  header?: ReactNode;
}) {
  const [text, setText] = useState(initial);
  const [people, setPeople] = useState<Person[]>(initialPeople);
  const [query, setQuery] = useState<string | null>(null);
  const [options, setOptions] = useState<Person[]>([]);
  const [active, setActive] = useState(0);
  const [busy, start] = useTransition();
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

  const submit = () => {
    const body = text.trim();
    if (!body || busy) return;
    const named = people.filter((p) => body.includes(`@${p.name}`));
    const mentions = named.filter((p) => !p.team).map((p) => p.id);
    const teams = named.filter((p) => p.team).map((p) => p.id);
    start(async () => {
      if (await onSubmit(body, mentions, teams)) {
        setText("");
        setPeople([]);
        if (ref.current) ref.current.style.height = "";
      }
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
          onKeyDown={(e) => {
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
                    {p.team ? <UsersRound /> : initials(p.name)}
                  </span>
                  {p.name}
                  {p.team && <span className="muted mention-team">{p.team.members === 1 ? t("updates.teamLid") : t("updates.teamLeden", { n: p.team.members })}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="comment-composer-actions">
        <span className="muted hint">
          {t("updates.hint")}
        </span>
        {onCancel && (
          <button type="button" className="btn ghost small" onClick={onCancel}>
            Annuleren
          </button>
        )}
        <button
          type="button"
          className="btn primary small"
          disabled={!text.trim() || busy}
          onClick={submit}
        >
          <Send aria-hidden /> {submitLabel}
        </button>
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
  onChanged: () => void;
  canComment: boolean;
  root?: { thread: CommentThread; canComment: boolean; canPin: boolean; onReply: () => void };
}) {
  const [editing, setEditing] = useState(false);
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
        {c.automation ? <Zap /> : initials(c.authorName)}
      </span>
      <div className="comment-main">
        <div className="comment-head">
          <b>{c.automation ?? c.authorName}</b>
          {c.automation && <span className="muted">namens {c.authorName}</span>}
          <time
            className="muted"
            dateTime={c.createdAt}
            title={new Date(c.createdAt).toLocaleString("nl-NL")}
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
                  const msg =
                    root && root.thread.replies.length
                      ? "Dit gesprek met alle antwoorden verwijderen?"
                      : t("updates.verwijderenVraag");
                  if (confirm(msg)) act(() => deleteCommentAction(c.id));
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
            autoFocus
            submitLabel="Bewaren"
            onCancel={() => setEditing(false)}
            onSubmit={async (body, mentions) => {
              const r = await editCommentAction(c.id, { body, mentions });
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
          <Body text={c.body} names={names} />
        )}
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
function LikeButton({ c, canLike, onChanged }: { c: CommentItem; canLike: boolean; onChanged: () => void }) {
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
  onChanged: () => void;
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
            onSubmit={async (body, mentions, teams) => {
              const r = await addCommentAction(pageId, {
                body,
                mentions,
                teams,
                parentId: thread.id,
              });
              if (!r.ok) {
                showToast(r.error, { error: true });
                return false;
              }
              onChanged();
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
}: {
  pageId: string;
  variant: "page" | "item";
}) {
  const [data, setData] = useState<CommentList | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const scrolled = useRef(false);

  const load = useCallback(() => {
    listCommentsAction(pageId).then(
      (r) =>
        r.ok &&
        setData({
          threads: r.threads,
          canComment: r.canComment,
          people: r.people,
          canPin: r.canPin,
        }),
      () => {},
    );
  }, [pageId]);

  useEffect(() => {
    load();
    const refresh = () => document.visibilityState === "visible" && load();
    const t = setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", refresh);
    };
  }, [load]);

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

  const open = data.threads.filter((t) => !t.resolvedAt);
  const resolved = data.threads.filter((t) => t.resolvedAt);
  return (
    <section className="comments" id="reacties" aria-label={label}>
      <h2 className="comments-title">
        <MessageSquare aria-hidden /> {label}
        {open.length > 0 && <span className="tag neutral">{open.length}</span>}
      </h2>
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
  );
}

function NewComment({ pageId, variant, onChanged }: { pageId: string; variant: "page" | "item"; onChanged: () => void }) {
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
      onSubmit={async (body, mentions, teams) => {
        const r = await addCommentAction(pageId, { body, mentions, teams, quote });
        if (!r.ok) {
          showToast(r.error, { error: true });
          return false;
        }
        setQuote(null);
        onChanged();
        return true;
      }}
    />
  );
}
