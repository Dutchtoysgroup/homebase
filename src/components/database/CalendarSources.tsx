"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { getRelationTargets } from "@/app/actions";
import { loadBlockDatabase, type BlockSource } from "@/components/editor/board-sources";
import { boardGroups, dateColumns, defaultDateColumn, hasSubitems, type CalendarSource } from "@/lib/calendar-block";
import type { DbSchema } from "@/lib/db-model";
import { t } from "@/lib/teksten";
import { visibleInterval } from "@/lib/visible-interval";
import { watchDatabase } from "./live-client";
import { FilterRow } from "./menus";

/**
 * Borden als bron van een kalender: voor het kalenderblok op een pagina en voor de kalenderweergave van een bord
 * (issue 69). Elk bord komt op met jouw eigen rechten; wat je daar niet mag zien, staat er niet in.
 */
export type Loaded = Record<string, BlockSource | "error">;
type Targets = { id: string; title: string; spaceName: string }[];

/** Haalt de borden op en houdt ze bij: meteen bij een wijziging, en anders elke minuut. */
export function useCalendarBoards(sources: CalendarSource[]) {
  const [loaded, setLoaded] = useState<Loaded>({});
  const ids = useMemo(() => [...new Set(sources.map((s) => s.databaseId))], [sources]);
  const key = ids.join(",");
  const load = useCallback((id: string) => loadBlockDatabase(id).then((d) => setLoaded((l) => ({ ...l, [id]: d })), () => setLoaded((l) => ({ ...l, [id]: "error" }))), []);

  useEffect(() => {
    if (!key) return;
    const list = key.split(",");
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    // Een reeks wijzigingen achter elkaar is één keer ophalen.
    const soon = (id: string) => {
      if (!timers.has(id)) timers.set(id, setTimeout(() => { timers.delete(id); void load(id); }, 400));
    };
    list.forEach((id) => void load(id));
    const stops = [...list.map((id) => watchDatabase(id, () => soon(id))), visibleInterval(60_000, () => list.forEach((id) => void load(id)))];
    return () => {
      stops.forEach((stop) => stop());
      timers.forEach(clearTimeout);
    };
  }, [key, load]);

  return { loaded, reload: load };
}

/** Kolommen met dezelfde naam bij items en subitems uit elkaar houden in de filterkeuze. */
function filterSchema(schema: DbSchema): DbSchema {
  return { ...schema, properties: schema.properties.filter((p) => !p.subitems).map((p) => (p.level === "subitem" ? { ...p, name: `${p.name} (${t("kalenderblok.subitem")})` } : p)) };
}

export function CalendarSources({ sources, loaded, onChange, exclude, title, max = 10 }: {
  sources: CalendarSource[];
  loaded: Loaded;
  onChange: (next: CalendarSource[]) => void;
  /** Het bord waar je al op staat. */
  exclude?: string;
  title?: string;
  max?: number;
}) {
  const [targets, setTargets] = useState<Targets | null>(null);
  useEffect(() => {
    getRelationTargets().then(setTargets, () => setTargets([]));
  }, []);
  const patch = (i: number, p: Partial<CalendarSource>) => onChange(sources.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const used = new Set([...sources.map((s) => s.databaseId), exclude]);

  return (
    <fieldset className="calblock-sources">
      <legend>{title ?? t("kalenderblok.borden")}</legend>
      {sources.map((s, i) => {
        const d = loaded[s.databaseId];
        const data = d && d !== "error" ? d : null;
        const name = data?.title ?? targets?.find((x) => x.id === s.databaseId)?.title ?? "…";
        const groups = data ? boardGroups(data.schema) : [];
        const mode = Array.isArray(s.groups) ? "custom" : (s.groups ?? "all");
        const itemDefault = data ? defaultDateColumn(data.schema, false) : null;
        const subDefault = data ? defaultDateColumn(data.schema, true) : null;
        return (
          <div key={s.databaseId} className="calblock-source">
            <div className="calblock-source-head">
              <strong>{name}</strong>
              <button type="button" className="icon-btn" aria-label={t("kalenderblok.bordWeg", { naam: name })} onClick={() => onChange(sources.filter((_, j) => j !== i))}><X aria-hidden /></button>
            </div>
            {data && (
              <>
                <label>
                  {t("kalenderblok.datum")}
                  <select value={s.dateProperty === null ? "-" : (s.dateProperty ?? "")} onChange={(e) => patch(i, { dateProperty: e.target.value === "-" ? null : e.target.value || undefined })}>
                    <option value="">{t("kalenderblok.deadlineBord", { naam: itemDefault?.name ?? "—" })}</option>
                    {dateColumns(data.schema, false).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      {hasSubitems(data.schema, data.id) && <option value="-">{t("kalenderblok.geenItems")}</option>}
                  </select>
                </label>
                {hasSubitems(data.schema, data.id) && (
                  <label>
                    {t("kalenderblok.datumSub")}
                    <select value={s.subitemDateProperty === null ? "-" : (s.subitemDateProperty ?? "")} onChange={(e) => patch(i, { subitemDateProperty: e.target.value === "-" ? null : e.target.value || undefined })}>
                      <option value="">{t("kalenderblok.deadlineBord", { naam: subDefault?.name ?? "—" })}</option>
                      {dateColumns(data.schema, true).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      <option value="-">{t("kalenderblok.geenSubitems")}</option>
                    </select>
                  </label>
                )}
                {groups.length > 0 && (
                  <label>
                    {t("kalenderblok.groepen")}
                    <select value={mode} onChange={(e) => patch(i, { groups: e.target.value === "custom" ? groups.filter((g) => !g.archive).map((g) => g.id) : (e.target.value as "all" | "top") })}>
                      <option value="all">{t("kalenderblok.alleGroepen")}</option>
                      <option value="top">{t("kalenderblok.bovensteGroep")}</option>
                      <option value="custom">{t("kalenderblok.eigenKeuze")}</option>
                    </select>
                  </label>
                )}
                {Array.isArray(s.groups) && (
                  <div className="calblock-groups">
                    {groups.map((g) => (
                      <label key={g.id} className="check-row">
                        <input
                          type="checkbox"
                          checked={(s.groups as string[]).includes(g.id)}
                          onChange={(e) => patch(i, { groups: e.target.checked ? [...(s.groups as string[]), g.id] : (s.groups as string[]).filter((x) => x !== g.id) })}
                        />
                        {g.name}
                      </label>
                    ))}
                  </div>
                )}
                {(s.filters ?? []).map((f, n) => (
                  <FilterRow
                    key={n}
                    filter={f}
                    schema={filterSchema(data.schema)}
                    people={data.people}
                    onChange={(nf) => patch(i, { filters: s.filters!.map((x, j) => (j === n ? nf : x)) })}
                    onRemove={() => patch(i, { filters: s.filters!.filter((_, j) => j !== n) })}
                  />
                ))}
                {(s.filters?.length ?? 0) < 10 && (
                  <button type="button" className="btn ghost small" onClick={() => patch(i, { filters: [...(s.filters ?? []), { property: "title", op: "contains", value: "" }] })}>
                    <Plus aria-hidden /> {t("kalenderblok.filter")}
                  </button>
                )}
              </>
            )}
          </div>
        );
      })}
      {sources.length < max && (
        <label>
          {t("kalenderblok.bordToevoegen")}
          <select value="" onChange={(e) => e.target.value && onChange([...sources, { databaseId: e.target.value }])}>
            <option value="">{t("kalenderblok.kiesBord")}</option>
            {(targets ?? []).filter((x) => !used.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.title} · {x.spaceName}</option>)}
          </select>
        </label>
      )}
    </fieldset>
  );
}
