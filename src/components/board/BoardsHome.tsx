"use client";

import { WorkspaceLink } from "@/components/Preload";
import { lazy, memo, Suspense, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Archive, ChevronDown, Kanban, LayoutDashboard, LockKeyhole, Plus, Search, Star, Users } from "lucide-react";
import type { BoardSpace, BoardSummary } from "@/lib/board-list";
import { t } from "@/lib/teksten";

const loadForm = () => import("./NewBoardForm");
const NewBoardForm = lazy(loadForm);
const prepareForm = () => { void loadForm().catch(() => {}); };

type Sort = "naam" | "recent";
type Kind = "alles" | "board" | "dashboard";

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
const dashboardText = (n: number) => n === 1 ? t("borden.eenDashboard") : t("borden.aantalDashboards", { n });
/** "Campagneplanning en Content & creatie", of "A, B en C". */
const listText = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")}${t("borden.en")}${names.at(-1)}`;
const countOf = (list: BoardSummary[]) => {
  const dashboards = list.filter((b) => b.kind === "dashboard").length;
  return [list.length - dashboards ? countText(list.length - dashboards) : "", dashboards ? dashboardText(dashboards) : ""].filter(Boolean).join(" · ") || countText(0);
};

const BoardRow = memo(function BoardRow({ b, me, today }: { b: BoardSummary; me: string; today: number }) {
  const updated = t("borden.bijgewerkt", { wanneer: fullDate.format(new Date(b.updatedAt)) });
  const numbers = { n: b.open, totaal: b.items };
  const dashboard = b.kind === "dashboard";
  const connected = listText((b.connected ?? []).map((c) => c.title));
  return (
    <li className={"boards-row" + (dashboard ? " is-dashboard" : "")}>
      <WorkspaceLink board={!dashboard} editor={dashboard} href={`/p/${b.id}`} className="boards-link" title={dashboard ? t("borden.dashboardUitleg") : undefined}>
        <span className="boards-name">
          <span className="boards-icon" aria-hidden>{b.icon ?? (dashboard ? <LayoutDashboard /> : <Kanban />)}</span>
          <span className="boards-description">
            <span className="boards-title">
              <strong title={b.title}>{b.title}</strong>
              {dashboard && <span className="boards-kind">{t("borden.dashboard")}</span>}
              {b.favorite && <Star className="boards-fav" aria-label={t("borden.favorieten")} />}
            </span>
            <span className="boards-sub muted">
              {dashboard ? (
                <span title={connected}>{connected ? t("borden.dashboardVan", { borden: connected }) : t("borden.dashboardLeeg")}</span>
              ) : (
                <>
                  {b.ownerId === me ? t("borden.eigenaarJij") : t("borden.eigenaar", { naam: b.ownerName })}
                  {b.parentTitle && <> · {t("borden.opPagina", { pagina: b.parentTitle })}</>}
                </>
              )}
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

function Heading({ children, list }: { children: ReactNode; list: BoardSummary[] }) {
  const count = list.length;
  return (
    <div className="boards-heading">
      <h2>{children}<span className="boards-count muted">{countOf(list)}</span></h2>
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
export function BoardsHome({ spaces, startNew, me, now }: { spaces: BoardSpace[]; startNew: boolean | "dashboard"; me: string; now: number }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("naam");
  const [kind, setKind] = useState<Kind>("alles");
  const search = useRef<HTMLInputElement>(null);
  const order = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => {
    // De browser kan al invoer hebben ontvangen terwijl de app nog laadde.
    if (search.current?.value) setQ(search.current.value);
    if (order.current?.value === "recent") setSort("recent");
  }, []);
  const creatable = useMemo(() => spaces.filter((s) => s.canCreate && s.id), [spaces]);
  const [adding, setAdding] = useState<false | "board" | "dashboard">(startNew && creatable.length > 0 ? (startNew === "dashboard" ? "dashboard" : "board") : false);
  const allBoards = useMemo(() => spaces.flatMap((s) => s.boards.filter((b) => b.kind === "board" && !b.archivedAt).map((b) => ({ id: b.id, title: b.title, space: s.name }))), [spaces]);
  const open = (k: "board" | "dashboard") => setAdding((a) => (a === k ? false : k));
  const today = Date.parse(calendar.format(now));
  const needle = q.trim().toLocaleLowerCase("nl");
  const { shown, favorites, archived, total, mine, all } = useMemo(() => {
    const compare = sort === "recent"
      ? (a: BoardSummary, b: BoardSummary) => b.updatedAt.localeCompare(a.updatedAt)
      : (a: BoardSummary, b: BoardSummary) => a.title.localeCompare(b.title, "nl");
    const favorites: BoardSummary[] = [];
    const archived: BoardSummary[] = [];
    const all: BoardSummary[] = [];
    let total = 0;
    let mine = 0;
    // Een dashboard vind je ook op de naam van een verbonden bord.
    const hit = (b: BoardSummary) => !needle || [b.title, b.parentTitle ?? "", ...(b.connected ?? []).map((c) => c.title)].some((x) => x.toLocaleLowerCase("nl").includes(needle));
    const shown = spaces.map((s) => {
      const boards: BoardSummary[] = [];
      for (const b of s.boards) {
        if (!hit(b) || (kind !== "alles" && b.kind !== kind)) continue;
        if (b.archivedAt) {
          archived.push(b);
          continue;
        }
        boards.push(b);
        all.push(b);
        if (b.favorite) favorites.push(b);
        total++;
        // De getallen van een dashboard zijn die van zijn borden: niet dubbel tellen.
        if (b.kind === "board") mine += b.mine;
      }
      return { ...s, boards: boards.sort(compare) };
    }).filter((s) => !(needle || kind === "dashboard") || s.boards.length);
    return { shown, favorites: favorites.sort(compare), archived: archived.sort(compare), total, mine, all };
  }, [needle, sort, spaces, kind]);
  const hasDashboards = useMemo(() => spaces.some((s) => s.boards.some((b) => b.kind === "dashboard")), [spaces]);

  const list = (boards: BoardSummary[]) => (
    <ul className="boards-list">{boards.map((b) => <BoardRow key={b.id} b={b} me={me} today={today} />)}</ul>
  );

  return (
    <>
      <header className="page-head boards-head">
        <h1>{t("borden.titel")}</h1>
        {creatable.length > 0 && (
          <span className="boards-new-buttons">
            <button type="button" className="btn boards-new-dashboard" onMouseEnter={prepareForm} onFocus={prepareForm}
              onClick={() => open("dashboard")} aria-expanded={adding === "dashboard"} aria-label={t("borden.nieuwDashboard")} title={t("borden.nieuwDashboard")}>
              <LayoutDashboard aria-hidden /> <span className="btn-label">{t("borden.nieuwDashboard")}</span>
            </button>
            <button type="button" className="btn primary" onMouseEnter={prepareForm} onFocus={prepareForm}
              onClick={() => open("board")} aria-expanded={adding === "board"}>
              <Plus aria-hidden /> {t("borden.nieuw")}
            </button>
          </span>
        )}
        <p className="muted" role="status">{countOf(all)} · {mine === 1 ? t("borden.eenVanJou") : t("borden.openVanJou", { n: mine })}</p>
      </header>
      {adding && (
        <Suspense fallback={<p role="status">{t("borden.laden")}</p>}>
          <NewBoardForm key={adding} creatable={creatable} boards={allBoards} start={adding} close={() => setAdding(false)} />
        </Suspense>
      )}

      <div className="boards-bar">
        <label className="boards-search">
          <Search aria-hidden />
          <input ref={search} type="search" onChange={(e) => setQ(e.target.value)} placeholder={t("borden.zoeken")} aria-label={t("borden.zoeken")} />
        </label>
        {hasDashboards && (
          <div className="boards-kinds" role="radiogroup" aria-label={t("borden.soort")}>
            {(["alles", "board", "dashboard"] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>
                {k === "alles" ? t("borden.alles") : k === "board" ? <><Kanban aria-hidden /> {t("borden.alleenBorden")}</> : <><LayoutDashboard aria-hidden /> {t("borden.alleenDashboards")}</>}
              </button>
            ))}
          </div>
        )}
        <select ref={order} defaultValue="naam" onChange={(e) => setSort(e.target.value as Sort)} aria-label={t("werkbalk.sorteren")}>
          <option value="naam">{t("borden.opNaam")}</option>
          <option value="recent">{t("borden.opDatum")}</option>
        </select>
      </div>

      {needle && total === 0 && !archived.length && <p className="muted">{t("borden.geenGevonden", { q })}</p>}

      {favorites.length > 0 && (
        <section className="section" aria-label={t("borden.favorieten")}>
          <Heading list={favorites}><Star className="boards-fav" aria-hidden /> {t("borden.favorieten")}</Heading>
          {list(favorites)}
        </section>
      )}

      {shown.map((s) => (
        <section className="section" key={s.id ?? "gedeeld"} aria-label={s.name}>
          <Heading list={s.boards}>
            {s.icon ? <span aria-hidden>{s.icon}</span> : s.kind === "private" ? <LockKeyhole aria-hidden /> : <Users aria-hidden />}
            {s.name}
          </Heading>
          {s.boards.length ? list(s.boards) : <p className="muted">{kind === "dashboard" ? t("borden.geenDashboards") : t("borden.geen")}</p>}
        </section>
      ))}

      {archived.length > 0 && (
        <details className="section boards-archive" open={!!needle}>
          <summary>
            <Heading list={archived}><ChevronDown aria-hidden /><Archive aria-hidden /> {t("borden.gearchiveerd")}</Heading>
          </summary>
          <p className="muted">{t("borden.gearchiveerdUitleg")}</p>
          {list(archived)}
        </details>
      )}
    </>
  );
}
