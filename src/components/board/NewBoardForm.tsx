"use client";

import { useMemo, useState } from "react";
import { Kanban, LayoutDashboard, Search } from "lucide-react";
import { newBoardAction, newDashboardAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import type { BoardSpace } from "@/lib/board-list";
import { HUB_DEFS, HUB_TEMPLATES, type HubTemplateId } from "@/lib/hub-templates";
import { t } from "@/lib/teksten";
import { MAX_DASHBOARD_BOARDS } from "@/lib/dashboard-model";

export interface PickBoard {
  id: string;
  title: string;
  space: string;
}

const DASHBOARD = "@dashboard";

/**
 * Nieuw bord met een galerij (plan 4.9): een leeg bord, of een sjabloon. Bij een sjabloon kies je alleen het bord, of
 * de hele omgeving: een pagina met de borden, het formulier en de automatiseringen.
 */
export default function NewBoardForm({ creatable, boards, start = "board", close }: { creatable: BoardSpace[]; boards: PickBoard[]; start?: "board" | "dashboard"; close: () => void }) {
  const [template, setTemplate] = useState<HubTemplateId | "" | typeof DASHBOARD>(start === "dashboard" ? DASHBOARD : "");
  const dashboard = template === DASHBOARD;
  const [scope, setScope] = useState<"board" | "hub">("board");
  const [title, setTitle] = useState("");
  const [touched, setTouched] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const def = template && !dashboard ? HUB_DEFS[template as HubTemplateId] : null;
  const defaultTitle = (tpl: HubTemplateId | "" | typeof DASHBOARD, sc: "board" | "hub") => (tpl && tpl !== DASHBOARD ? (sc === "hub" ? HUB_DEFS[tpl].name : HUB_DEFS[tpl].boards[0].title) : "");
  const pick = (tpl: HubTemplateId | "" | typeof DASHBOARD, sc = scope) => {
    setTemplate(tpl);
    setScope(sc);
    if (!touched) setTitle(defaultTitle(tpl, sc));
  };
  return (
    <form action={dashboard ? newDashboardAction : newBoardAction} className="boards-new card">
      <fieldset className="boards-gallery">
        <legend>{t("galerij.kies")}</legend>
        <label className={"gallery-card" + (template === "" ? " on" : "")}>
          <input type="radio" name="template" value="" checked={template === ""} onChange={() => pick("")} />
          <span className="gallery-icon" aria-hidden><Kanban /></span>
          <b>{t("galerij.leeg")}</b>
          <span className="muted">{t("galerij.leegUitleg")}</span>
        </label>
        <label className={"gallery-card is-dashboard" + (dashboard ? " on" : "")}>
          <input type="radio" name="template" value="" checked={dashboard} onChange={() => pick(DASHBOARD)} />
          <span className="gallery-icon" aria-hidden><LayoutDashboard /></span>
          <b>{t("dashboard.nieuwTitel")}</b>
          <span className="muted">{t("dashboard.nieuwKort")}</span>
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
                  borden: def.boards.map((b) => b.title).join(t("borden.en")),
                  n: def.boards.reduce((n, b) => n + b.recipes.length, 0),
                  formulier: def.boards.some((b) => b.form) ? t("galerij.metFormulier") : "",
                })}
              </span>
            </span>
          </label>
        </fieldset>
      )}
      {dashboard && <p className="muted boards-dashboard-intro">{t("dashboard.nieuwUitleg")}</p>}
      <label>
        <span>{dashboard ? t("dashboard.naam") : scope === "hub" && def ? t("galerij.naamPagina") : t("borden.naam")}</span>
        <input
          name="title"
          required={!def}
          maxLength={200}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setTouched(true);
          }}
          placeholder={dashboard ? t("dashboard.naamVoorbeeld") : def ? defaultTitle(template, scope) : t("borden.voorbeeld")}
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
      {dashboard && <BoardPicker boards={boards} chosen={chosen} setChosen={setChosen} />}
      <div className="boards-new-actions">
        <button type="button" className="btn ghost" onClick={close}>{t("borden.annuleren")}</button>
        <SubmitButton className="btn primary" disabled={dashboard && chosen.size === 0} title={dashboard && chosen.size === 0 ? t("dashboard.kiesBord") : undefined}>{dashboard ? t("dashboard.maken") : scope === "hub" && def ? t("galerij.hubMaken") : t("borden.maken")}</SubmitButton>
      </div>
    </form>
  );
}

/** Borden kiezen voor een dashboard: per ruimte, met zoeken. Verborgen (gefilterde) vinkjes tellen gewoon mee. */
function BoardPicker({ boards, chosen, setChosen }: { boards: PickBoard[]; chosen: Set<string>; setChosen: (f: (c: Set<string>) => Set<string>) => void }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLocaleLowerCase("nl");
  const bySpace = useMemo(() => {
    const map = new Map<string, PickBoard[]>();
    for (const b of boards) map.set(b.space, [...(map.get(b.space) ?? []), b]);
    return [...map.entries()];
  }, [boards]);
  const full = chosen.size >= MAX_DASHBOARD_BOARDS;
  const toggle = (id: string, on: boolean) => setChosen((c) => {
    const next = new Set(c);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  });
  return (
    <fieldset className="dashboard-picker">
      <legend>{t("dashboard.borden")}</legend>
      <p className="muted small">{t("dashboard.bordenUitleg", { n: MAX_DASHBOARD_BOARDS })}</p>
      <div className="dashboard-picker-bar">
        <label className="boards-search">
          <Search aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("dashboard.zoekBord")} aria-label={t("dashboard.zoekBord")} />
        </label>
        <span className="muted small" role="status">{t("dashboard.gekozen", { n: chosen.size, max: MAX_DASHBOARD_BOARDS })}</span>
      </div>
      {!boards.length && <p className="muted">{t("dashboard.geenBorden")}</p>}
      <div className="dashboard-picker-list">
        {bySpace.map(([space, list]) => {
          const visible = list.filter((b) => !needle || b.title.toLocaleLowerCase("nl").includes(needle));
          return (
            <div key={space} className="dashboard-picker-space" hidden={!visible.length}>
              <span className="pf-label">{space}</span>
              {list.map((b) => (
                <label key={b.id} className={"dashboard-pick" + (chosen.has(b.id) ? " on" : "")} hidden={!visible.includes(b)}>
                  <input type="checkbox" name="boards" value={b.id} checked={chosen.has(b.id)} disabled={full && !chosen.has(b.id)} onChange={(e) => toggle(b.id, e.target.checked)} />
                  <Kanban aria-hidden />
                  <span>{b.title}</span>
                </label>
              ))}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
