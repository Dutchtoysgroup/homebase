"use client";

import { WorkspaceLink } from "@/components/Preload";
import { lazy, memo, Suspense, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Archive, ChevronDown, Kanban, LockKeyhole, Plus, Search, Star, Users } from "lucide-react";
import type { BoardSpace, BoardSummary } from "@/lib/board-list";
import { t } from "@/lib/teksten";

const loadForm = () => import("./NewBoardForm");
const NewBoardForm = lazy(loadForm);
const prepareForm = () => { void loadForm().catch(() => {}); };

type Sort = "naam" | "recent";

const timeZone = "Europe/Amsterdam";
const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone });
const time = new Intl.DateTimeFormat("nl-NL", { timeZone, hour: "2-digit", minute: "2-digit" });
const weekday = new Intl.DateTimeFormat("nl-NL", { timeZone, weekday: "long" });
const shortDate = new Intl.DateTimeFormat("nl-NL", { timeZone, day: "numeric", month: "short" });
const fullDate = new Intl.DateTimeFormat("nl-NL", { timeZone, dateStyle: "long", timeStyle: "short" });

// Gebruik op de server en in de browser dezelfde kalenderdag, ook rond middernacht en bij zomertijd.
function when(iso: string, today: number) {
  const d = new Date(iso);
  const days = (today - Date.parse(calendar.format(d))) / 86_400_000;
  return (days <= 0 ? time : days < 7 ? weekday : shortDate).format(d);
}

const countText = (n: number) => n === 1 ? t("borden.een") : t("borden.aantal", { n });

const BoardRow = memo(function BoardRow({ b, me, today }: { b: BoardSummary; me: string; today: number }) {
  const updated = t("borden.bijgewerkt", { wanneer: fullDate.format(new Date(b.updatedAt)) });
  const numbers = { n: b.open, totaal: b.items };
  return (
    <li className="boards-row">
      <WorkspaceLink board href={`/p/${b.id}`} className="boards-link">
        <span className="boards-name">
          <span className="boards-icon" aria-hidden>{b.icon ?? <Kanban />}</span>
          <span className="boards-description">
            <span className="boards-title">
              <strong title={b.title}>{b.title}</strong>
              {b.favorite && <Star className="boards-fav" aria-label={t("borden.favorieten")} />}
            </span>
            <span className="boards-sub muted">
              {b.ownerId === me ? t("borden.eigenaarJij") : t("borden.eigenaar", { naam: b.ownerName })}
              {b.parentTitle && <> · {t("borden.opPagina", { pagina: b.parentTitle })}</>}
            </span>
          </span>
        </span>
        <span className="boards-open">
          {b.items ? <>
            <span className="boards-wide" aria-hidden>{t("borden.deel", numbers)}</span>
            <span className="boards-label">{t("borden.deelOpen", numbers)}</span>
            <span className="boards-meter" aria-hidden><span style={{ width: `${100 * b.open / b.items}%` }} /></span>
          </> : t("borden.leeg")}
        </span>
        <span className={"boards-mine" + (b.mine ? " has-items" : "")}>
          <span className="boards-wide" aria-hidden>{b.mine || "–"}</span>
          <span className="boards-label">{t("borden.vanMij", { n: b.mine })}</span>
        </span>
        <span className={"boards-late" + (b.late ? " has-items" : "")}>
          <span className="boards-wide" aria-hidden>{b.late || "–"}</span>
          <span className="boards-label">{t("borden.telaat", { n: b.late })}</span>
        </span>
        <time className="muted boards-when" dateTime={b.updatedAt} title={updated} aria-label={updated}>{when(b.updatedAt, today)}</time>
      </WorkspaceLink>
    </li>
  );
});

function Heading({ children, count }: { children: ReactNode; count: number }) {
  return (
    <div className="boards-heading">
      <h2>{children}<span className="boards-count muted">{countText(count)}</span></h2>
      {count > 0 && <>
        <span>{t("borden.kopOpen")}</span>
        <span>{t("borden.kopVanJou")}</span>
        <span>{t("borden.kopTeLaat")}</span>
        <span>{t("borden.kopBijgewerkt")}</span>
      </>}
    </div>
  );
}

/** Favorieten staan ook in hun eigen ruimte. Tel een bord maar één keer mee in de kop. */
export function BoardsHome({ spaces, startNew, me, now }: { spaces: BoardSpace[]; startNew: boolean; me: string; now: number }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("naam");
  const search = useRef<HTMLInputElement>(null);
  const order = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => {
    // De browser kan al invoer hebben ontvangen terwijl de app nog laadde.
    if (search.current?.value) setQ(search.current.value);
    if (order.current?.value === "recent") setSort("recent");
  }, []);
  const creatable = useMemo(() => spaces.filter((s) => s.canCreate && s.id), [spaces]);
  const [adding, setAdding] = useState(startNew && creatable.length > 0);
  const today = Date.parse(calendar.format(now));
  const needle = q.trim().toLocaleLowerCase("nl");
  const { shown, favorites, archived, total, mine } = useMemo(() => {
    const compare = sort === "recent"
      ? (a: BoardSummary, b: BoardSummary) => b.updatedAt.localeCompare(a.updatedAt)
      : (a: BoardSummary, b: BoardSummary) => a.title.localeCompare(b.title, "nl");
    const favorites: BoardSummary[] = [];
    const archived: BoardSummary[] = [];
    let total = 0;
    let mine = 0;
    const shown = spaces.map((s) => {
      const boards: BoardSummary[] = [];
      for (const b of s.boards) {
        if (needle && !b.title.toLocaleLowerCase("nl").includes(needle) && !b.parentTitle?.toLocaleLowerCase("nl").includes(needle)) continue;
        if (b.archivedAt) {
          archived.push(b);
          continue;
        }
        boards.push(b);
        if (b.favorite) favorites.push(b);
        total++;
        mine += b.mine;
      }
      return { ...s, boards: boards.sort(compare) };
    }).filter((s) => !needle || s.boards.length);
    return { shown, favorites: favorites.sort(compare), archived: archived.sort(compare), total, mine };
  }, [needle, sort, spaces]);

  const list = (boards: BoardSummary[]) => (
    <ul className="boards-list">{boards.map((b) => <BoardRow key={b.id} b={b} me={me} today={today} />)}</ul>
  );

  return (
    <>
      <header className="page-head boards-head">
        <h1>{t("borden.titel")}</h1>
        {creatable.length > 0 && (
          <button type="button" className="btn primary" onMouseEnter={prepareForm} onFocus={prepareForm}
            onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
            <Plus aria-hidden /> {t("borden.nieuw")}
          </button>
        )}
        <p className="muted" role="status">{countText(total)} · {mine === 1 ? t("borden.eenVanJou") : t("borden.openVanJou", { n: mine })}</p>
      </header>
      {adding && (
        <Suspense fallback={<p role="status">{t("borden.laden")}</p>}>
          <NewBoardForm creatable={creatable} close={() => setAdding(false)} />
        </Suspense>
      )}

      <div className="boards-bar">
        <label className="boards-search">
          <Search aria-hidden />
          <input ref={search} type="search" onChange={(e) => setQ(e.target.value)} placeholder={t("borden.zoeken")} aria-label={t("borden.zoeken")} />
        </label>
        <select ref={order} defaultValue="naam" onChange={(e) => setSort(e.target.value as Sort)} aria-label={t("werkbalk.sorteren")}>
          <option value="naam">{t("borden.opNaam")}</option>
          <option value="recent">{t("borden.opDatum")}</option>
        </select>
      </div>

      {needle && total === 0 && !archived.length && <p className="muted">{t("borden.geenGevonden", { q })}</p>}

      {favorites.length > 0 && (
        <section className="section" aria-label={t("borden.favorieten")}>
          <Heading count={favorites.length}><Star className="boards-fav" aria-hidden /> {t("borden.favorieten")}</Heading>
          {list(favorites)}
        </section>
      )}

      {shown.map((s) => (
        <section className="section" key={s.id ?? "gedeeld"} aria-label={s.name}>
          <Heading count={s.boards.length}>
            {s.icon ? <span aria-hidden>{s.icon}</span> : s.kind === "private" ? <LockKeyhole aria-hidden /> : <Users aria-hidden />}
            {s.name}
          </Heading>
          {s.boards.length ? list(s.boards) : <p className="muted">{t("borden.geen")}</p>}
        </section>
      ))}

      {archived.length > 0 && (
        <details className="section boards-archive" open={!!needle}>
          <summary>
            <Heading count={archived.length}><ChevronDown aria-hidden /><Archive aria-hidden /> {t("borden.gearchiveerd")}</Heading>
          </summary>
          <p className="muted">{t("borden.gearchiveerdUitleg")}</p>
          {list(archived)}
        </details>
      )}
    </>
  );
}
