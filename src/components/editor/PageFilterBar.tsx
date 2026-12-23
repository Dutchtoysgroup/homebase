"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CalendarRange, Kanban, Plus, Search, UserRound, Users, X } from "lucide-react";
import { getRelationTargets } from "@/app/actions";
import { Popover } from "@/components/database/Popover";
import { dayKey } from "@/lib/db-model";
import { pageFilterActive, periodPreset, presetOf, PERIOD_PRESETS, type PeriodPreset } from "@/lib/page-filter";
import { t } from "@/lib/teksten";
import { useLab } from "@/components/Labs";
import { editorUser } from "./DatabaseBlock";
import { pageFilterStore, usePageFilterState } from "./page-filter-store";
import { DateInput } from "@/components/DateInput";

type Targets = { id: string; title: string; spaceName: string }[];

/**
 * Kopregel van een dashboardpagina (plan 4.8 punt 4), zoals in Monday: de borden van de live blokken, een knop om een
 * bord in alle kalenders te zetten, en één set filters (personen, tekst, periode) voor alle blokken. Filteren is per
 * persoon; alleen *Bord toevoegen* verandert de pagina (en dus alleen voor wie de pagina mag bewerken).
 */
export function PageFilterBar({ boardIds, canAddBoard, onAddBoard }: { boardIds: string[]; canAddBoard: boolean; onAddBoard: (id: string) => string | null }) {
  const { filter, people, boards } = usePageFilterState();
  const today = dayKey(new Date());
  const preset = presetOf(filter, today);
  const [custom, setCustom] = useState(preset === "custom");
  const active = pageFilterActive(filter);
  // Labs (bord-venster): in één klik alleen wat van jou is, in alle blokken op deze pagina.
  const mijn = useLab("bord-venster");
  const alleenIk = filter.people.length === 1 && filter.people[0] === editorUser.id;
  const names = useMemo(() => Object.entries(people).sort((a, b) => a[1].localeCompare(b[1], "nl")), [people]);

  const choosePeriod = (v: string) => {
    if (v === "custom") return setCustom(true);
    setCustom(false);
    pageFilterStore.set(v ? periodPreset(v as PeriodPreset, today) : { from: "", to: "" });
  };

  return (
    <section className="page-filter" aria-label={t("paginafilter.balk")} contentEditable={false}>
      <div className="pf-boards">
        <span className="pf-label">{t("paginafilter.borden")}</span>
        {boardIds.map((id) => (
          <Link key={id} href={`/p/${id}`} className="pf-board">
            <Kanban aria-hidden /> {boards[id] ?? "…"}
          </Link>
        ))}
        {canAddBoard && <AddBoard present={boardIds} onAdd={onAddBoard} />}
      </div>
      <div className="pf-filters">
        {mijn && (
          <button type="button" className={"btn ghost small" + (alleenIk ? " active" : "")} aria-pressed={alleenIk} onClick={() => pageFilterStore.set({ people: alleenIk ? [] : [editorUser.id] })}>
            <UserRound aria-hidden /> {t("paginafilter.mijnItems")}
          </button>
        )}
        <Popover
          label={t("paginafilter.personen")}
          triggerClassName={"btn ghost small" + (filter.people.length ? " active" : "")}
          trigger={
            <>
              <Users aria-hidden />{" "}
              {filter.people.length === 0 ? t("paginafilter.personen") : filter.people.length === 1 ? (people[filter.people[0]] ?? t("paginafilter.personenN", { n: 1 })) : t("paginafilter.personenN", { n: filter.people.length })}
            </>
          }
          width={240}
        >
          <div className="menu pf-people">
            {names.length === 0 && <p className="muted small">{t("paginafilter.geenPersonen")}</p>}
            {names.map(([id, name]) => (
              <label key={id} className="menu-item">
                <input
                  type="checkbox"
                  checked={filter.people.includes(id)}
                  onChange={(e) => pageFilterStore.set({ people: e.target.checked ? [...filter.people, id] : filter.people.filter((x) => x !== id) })}
                />
                {name}
              </label>
            ))}
          </div>
        </Popover>
        <label className="pf-search">
          <Search aria-hidden />
          <input type="search" value={filter.text} maxLength={100} placeholder={t("paginafilter.zoeken")} aria-label={t("paginafilter.zoeken")} onChange={(e) => pageFilterStore.set({ text: e.target.value })} />
        </label>
        <label className={"pf-period" + (filter.from || filter.to ? " active" : "")}>
          <CalendarRange aria-hidden />
          <select value={custom ? "custom" : preset} aria-label={t("paginafilter.periode")} onChange={(e) => choosePeriod(e.target.value)}>
            <option value="">{t("paginafilter.altijd")}</option>
            {PERIOD_PRESETS.map((p) => <option key={p} value={p}>{t(`paginafilter.${p}`)}</option>)}
            <option value="custom">{t("paginafilter.eigen")}</option>
          </select>
        </label>
        {(custom || preset === "custom") && (
          <span className="pf-dates">
            <DateInput value={filter.from} aria-label={t("paginafilter.van")} onChange={(d) => pageFilterStore.set({ from: d })} />
            –
            <DateInput value={filter.to} aria-label={t("paginafilter.tot")} onChange={(d) => pageFilterStore.set({ to: d })} />
          </span>
        )}
        {active && (
          <button
            type="button"
            className="btn ghost small"
            onClick={() => {
              setCustom(false);
              pageFilterStore.set({ people: [], text: "", from: "", to: "" });
            }}
          >
            <X aria-hidden /> {t("paginafilter.wissen")}
          </button>
        )}
      </div>
    </section>
  );
}

function AddBoard({ present, onAdd }: { present: string[]; onAdd: (id: string) => string | null }) {
  return (
    <Popover label={t("paginafilter.bordToevoegen")} triggerClassName="btn ghost small pf-add" trigger={<><Plus aria-hidden /> {t("paginafilter.bordToevoegen")}</>} width={300}>
      {(close) => <AddBoardMenu present={present} onAdd={onAdd} close={close} />}
    </Popover>
  );
}

function AddBoardMenu({ present, onAdd, close }: { present: string[]; onAdd: (id: string) => string | null; close: () => void }) {
  const [targets, setTargets] = useState<Targets | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getRelationTargets().then(setTargets, () => setTargets([]));
  }, []);
  const list = (targets ?? []).filter((x) => !present.includes(x.id) && x.title.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 30);
  return (
    <div className="menu pf-add-menu">
      <p className="muted small">{t("paginafilter.bordToevoegenUitleg")}</p>
      <input autoFocus value={q} placeholder={t("paginafilter.zoekBord")} aria-label={t("paginafilter.zoekBord")} onChange={(e) => setQ(e.target.value)} />
      {targets && list.length === 0 && <p className="muted small">{t("paginafilter.geenBorden")}</p>}
      {list.map((x) => (
        <button
          key={x.id}
          type="button"
          className="menu-item"
          onClick={() => {
            const problem = onAdd(x.id);
            if (problem) setError(problem);
            else close();
          }}
        >
          <Kanban aria-hidden /> {x.title} <span className="muted small">· {x.spaceName}</span>
        </button>
      ))}
      {error && <p className="db-error">{error}</p>}
    </div>
  );
}
