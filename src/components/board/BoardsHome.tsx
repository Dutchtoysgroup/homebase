"use client";

import { WorkspaceLink } from "@/components/Preload";
import { useMemo, useState } from "react";
import { Archive, Kanban, Plus, Search, Star } from "lucide-react";
import { newBoardAction } from "@/app/actions";
import type { BoardSpace, BoardSummary } from "@/lib/board-list";
import { SubmitButton } from "@/components/SubmitButton";
import { HUB_DEFS, HUB_TEMPLATES, type HubTemplateId } from "@/lib/hub-templates";
import { t } from "@/lib/teksten";

/** Het scherm Borden: zoeken, sorteren, favorieten bovenaan, per ruimte een lijst, en een nieuw bord maken. */

type Sort = "naam" | "recent";

const when = (iso: string) => {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days < 1) return d.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
  if (days < 7) return d.toLocaleDateString("nl-NL", { weekday: "long" });
  return d.toLocaleDateString("nl-NL", { day: "numeric", month: "short" });
};

function BoardRow({ b, me }: { b: BoardSummary; me: string }) {
  return (
    <li className="boards-row">
      <WorkspaceLink href={`/p/${b.id}`} className="boards-link">
        <span className="boards-icon" aria-hidden>{b.icon ?? <Kanban />}</span>
        <span className="boards-name">
          <span className="boards-title">{b.title}</span>
          <span className="boards-sub muted">
            {b.ownerId === me ? t("borden.eigenaarJij") : t("borden.eigenaar", { naam: b.ownerName })}
            {b.parentTitle && <> · {t("borden.opPagina", { pagina: b.parentTitle })}</>}
          </span>
        </span>
        {b.favorite && <Star className="boards-fav" aria-label={t("borden.favorieten")} />}
      </WorkspaceLink>
      <span className="boards-stats">
        <span className="muted">{t("borden.open", { n: b.open })}</span>
        {b.late > 0 && <span className="boards-late">{t("borden.telaat", { n: b.late })}</span>}
        {b.mine > 0 && <span className="boards-mine">{t("borden.vanMij", { n: b.mine })}</span>}
        <time className="muted boards-when" dateTime={b.updatedAt}>{when(b.updatedAt)}</time>
      </span>
    </li>
  );
}

export function BoardsHome({ spaces: all, startNew, me }: { spaces: BoardSpace[]; startNew: boolean; me: string }) {
  // Gearchiveerde borden (R40) staan apart, onderaan en dicht.
  const spaces = useMemo(() => all.map((s) => ({ ...s, boards: s.boards.filter((b) => !b.archivedAt) })), [all]);
  const archivedAll = useMemo(() => all.flatMap((s) => s.boards.filter((b) => b.archivedAt)), [all]);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("naam");
  const creatable = spaces.filter((s) => s.canCreate && s.id);
  const [adding, setAdding] = useState(startNew && creatable.length > 0);

  const needle = q.trim().toLocaleLowerCase("nl");
  const order = useMemo(
    () => (list: BoardSummary[]) =>
      [...list]
        .filter((b) => !needle || b.title.toLocaleLowerCase("nl").includes(needle) || (b.parentTitle ?? "").toLocaleLowerCase("nl").includes(needle))
        .sort(sort === "recent" ? (a, b) => b.updatedAt.localeCompare(a.updatedAt) : (a, b) => a.title.localeCompare(b.title, "nl")),
    [needle, sort],
  );
  const favorites = order(spaces.flatMap((s) => s.boards.filter((b) => b.favorite)));
  const archived = order(archivedAll);
  const shown = spaces.map((s) => ({ ...s, boards: order(s.boards) })).filter((s) => !needle || s.boards.length);
  const total = shown.reduce((n, s) => n + s.boards.length, 0);

  return (
    <>
      <div className="boards-bar">
        <label className="boards-search">
          <Search aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("borden.zoeken")} aria-label={t("borden.zoeken")} />
        </label>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sorteren">
          <option value="naam">Op naam</option>
          <option value="recent">Laatst bijgewerkt</option>
        </select>
        {creatable.length > 0 && (
          <button type="button" className="btn primary" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
            <Plus aria-hidden /> {t("borden.nieuw")}
          </button>
        )}
      </div>

      {adding && <NewBoardForm creatable={creatable} close={() => setAdding(false)} />}

      {needle && total === 0 && <p className="muted">{t("borden.geenGevonden", { q })}</p>}

      {favorites.length > 0 && (
        <section className="section" aria-labelledby="borden-fav">
          <h2 id="borden-fav"><Star aria-hidden /> {t("borden.favorieten")}</h2>
          <ul className="boards-list">{favorites.map((b) => <BoardRow key={b.id} b={b} me={me} />)}</ul>
        </section>
      )}

      {shown.map((s) => (
        <section className="section" key={s.id ?? "gedeeld"} aria-labelledby={`borden-${s.id ?? "gedeeld"}`}>
          <h2 id={`borden-${s.id ?? "gedeeld"}`}>
            {s.icon && <span aria-hidden>{s.icon}</span>} {s.name}
            <span className="boards-count muted">{s.boards.length === 1 ? t("borden.een") : t("borden.aantal", { n: s.boards.length })}</span>
          </h2>
          {s.boards.length ? <ul className="boards-list">{s.boards.map((b) => <BoardRow key={b.id} b={b} me={me} />)}</ul> : <p className="muted">{t("borden.geen")}</p>}
        </section>
      ))}

      {archived.length > 0 && (
        <details className="section boards-archive" open={!!needle}>
          <summary>
            <h2><Archive aria-hidden /> {t("borden.gearchiveerd")} <span className="boards-count muted">{archived.length === 1 ? t("borden.een") : t("borden.aantal", { n: archived.length })}</span></h2>
          </summary>
          <p className="muted">{t("borden.gearchiveerdUitleg")}</p>
          <ul className="boards-list">{archived.map((b) => <BoardRow key={b.id} b={b} me={me} />)}</ul>
        </details>
      )}
    </>
  );
}

/**
 * Nieuw bord met een galerij (plan 4.9): een leeg bord, of een sjabloon. Bij een sjabloon kies je alleen het bord, of
 * de hele omgeving: een pagina met de borden, het formulier en de automatiseringen.
 */
function NewBoardForm({ creatable, close }: { creatable: BoardSpace[]; close: () => void }) {
  const [template, setTemplate] = useState<HubTemplateId | "">("");
  const [scope, setScope] = useState<"board" | "hub">("board");
  const [title, setTitle] = useState("");
  const [touched, setTouched] = useState(false);
  const def = template ? HUB_DEFS[template] : null;
  const defaultTitle = (tpl: HubTemplateId | "", sc: "board" | "hub") => (tpl ? (sc === "hub" ? HUB_DEFS[tpl].name : HUB_DEFS[tpl].boards[0].title) : "");
  const pick = (tpl: HubTemplateId | "", sc = scope) => {
    setTemplate(tpl);
    setScope(sc);
    if (!touched) setTitle(defaultTitle(tpl, sc));
  };
  return (
    <form action={newBoardAction} className="boards-new card">
      <fieldset className="boards-gallery">
        <legend>{t("galerij.kies")}</legend>
        <label className={"gallery-card" + (template === "" ? " on" : "")}>
          <input type="radio" name="template" value="" checked={template === ""} onChange={() => pick("")} />
          <span className="gallery-icon" aria-hidden><Kanban /></span>
          <b>{t("galerij.leeg")}</b>
          <span className="muted">{t("galerij.leegUitleg")}</span>
        </label>
        {HUB_TEMPLATES.map((id) => (
          <label key={id} className={"gallery-card" + (template === id ? " on" : "")}>
            <input type="radio" name="template" value={id} checked={template === id} onChange={() => pick(id)} />
            <span className="gallery-icon" aria-hidden>{HUB_DEFS[id].icon}</span>
            <b>{HUB_DEFS[id].name}</b>
            <span className="muted">{HUB_DEFS[id].description}</span>
          </label>
        ))}
      </fieldset>
      {def && (
        <fieldset className="boards-scope">
          <legend className="sr-only">{t("galerij.watMaken")}</legend>
          <label>
            <input type="radio" name="scope" value="board" checked={scope === "board"} onChange={() => pick(template, "board")} />
            <span>
              <b>{t("galerij.alleenBord", { bord: def.boards[0].title })}</b>
              <span className="muted small">{t("galerij.alleenBordUitleg", { kolommen: def.boards[0].columns.map((c) => c.name).join(", "), n: def.boards[0].recipes.length })}</span>
            </span>
          </label>
          <label>
            <input type="radio" name="scope" value="hub" checked={scope === "hub"} onChange={() => pick(template, "hub")} />
            <span>
              <b>{t("galerij.hub")}</b>
              <span className="muted small">
                {t("galerij.hubUitleg", {
                  borden: def.boards.map((b) => b.title).join(" en "),
                  n: def.boards.reduce((n, b) => n + b.recipes.length, 0),
                  formulier: def.boards.some((b) => b.form) ? t("galerij.metFormulier") : "",
                })}
              </span>
            </span>
          </label>
        </fieldset>
      )}
      <label>
        <span>{scope === "hub" && def ? t("galerij.naamPagina") : t("borden.naam")}</span>
        <input
          name="title"
          required={!def}
          maxLength={200}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setTouched(true);
          }}
          placeholder={def ? defaultTitle(template, scope) : "Bijvoorbeeld Campagneplanning"}
        />
      </label>
      <label>
        <span>{t("borden.ruimte")}</span>
        <select name="spaceId" defaultValue={creatable[0]?.id ?? ""}>
          {creatable.map((s) => (
            <option key={s.id} value={s.id!}>{s.name}</option>
          ))}
        </select>
      </label>
      <div className="boards-new-actions">
        <button type="button" className="btn ghost" onClick={close}>{t("borden.annuleren")}</button>
        <SubmitButton className="btn primary">{scope === "hub" && def ? t("galerij.hubMaken") : t("borden.maken")}</SubmitButton>
      </div>
    </form>
  );
}
