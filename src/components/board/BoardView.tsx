"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, History, Layers, Lock, Plus, Search, X, Zap } from "lucide-react";
import { applyView, COLORS, columnFits, newId, startSubitems, subitemProperty, subitemsOf, type Option, type Row, type View } from "@/lib/db-model";
import { computeRows } from "@/lib/db-compute";
import type { DatabaseData } from "@/lib/databases";
import { TableSkeleton } from "@/components/Skeletons";
import { DbExtProvider, type DbExt } from "@/components/database/context";
import { TemplateMenu } from "@/components/database/TemplateMenu";
import { useDatabase, useUndoShortcut } from "@/components/database/useDatabase";
import { RulesDialog, type RuleTarget } from "./RulesDialog";
import { AutomationsDialog } from "./AutomationsDialog";
import { ActivityDialog } from "./ActivityDialog";
import { showToast } from "@/components/Toast";
import { restoreDatabaseRow } from "@/app/actions";
import { t } from "@/lib/teksten";
import { BoardForm, BoardTimeline } from "./BoardViews";
import { Group } from "./Group";
import { itemNameOf } from "@/lib/board-model";
import { BulkBar } from "./BulkBar";
import { boardTabs, draftDiffers, newBoardView, pickTab, regroupOptions, todayNl, withDraft, type ViewDraft } from "./board-model";
import { ViewTabs, Werkbalk } from "./Toolbar";
import { BoardHeader, type BoardHeaderProps } from "./BoardHeader";
import { Popover } from "@/components/database/Popover";
import { ToolbarSlotProvider } from "@/components/database/toolbar-slot";
import { filterPageRows, pageFilterActive, type PageFilter } from "@/lib/page-filter";
import { BoardView as KanbanView, CalendarView } from "@/components/database/views";

/**
 * Een bord in de stijl van Monday: groepen onder elkaar, items als regels, kolommen die je direct invult.
 * Wat je niet mag zien, stuurt de server niet mee; wat je niet mag aanpassen, staat hier op slot.
 */

const COLLAPSED_KEY = (id: string) => `homebase:bord:dicht:${id}`;
const WIDTHS_KEY = (id: string) => `homebase:bord:breedtes:${id}`;
const DRAFTS_KEY = (id: string) => `homebase:bord:werkbalk:${id}`;

/** `pageFilter`: de gedeelde filters uit de kopregel van de pagina waar dit bord als blok op staat (4.8 punt 4). */
export function BoardView({ databaseId, initial, me, pageFilter, header }: { databaseId: string; initial: DatabaseData; me: string; pageFilter?: PageFilter; header?: BoardHeaderProps }) {
  const api = useDatabase(databaseId, initial, { lazyArchive: true });
  const { data, error } = api;
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  /** Hier zet een weergave (tijdlijn, kalender) zijn eigen knoppen neer, rechts in de werkbalk. */
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [rules, setRules] = useState<RuleTarget | null>(null);
  const [automations, setAutomations] = useState(false);
  const [activity, setActivity] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  /** Archiefgroepen staan standaard dicht; deze heb je in dit bezoek opengeklapt (R5). */
  const [openArchive, setOpenArchive] = useState<Set<string>>(new Set());
  /** Het gekozen tabblad (een opgeslagen weergave, of de ingebouwde Hoofdtabel, Tijdlijn of Formulier). Per bord, per browser. */
  const [tabKey, setTabKey] = useState<string | null>(null);
  /** Werkbalk: jouw aanpassingen per weergave, nog niet voor iedereen opgeslagen. Per bord, per browser. */
  const [drafts, setDrafts] = useState<Record<string, ViewDraft>>({});
  /** Werkbalk *Persoon*: alleen de items van deze persoon. */
  const [person, setPerson] = useState<string | null>(null);
  /** Aangevinkte items (2.1: meerdere items tegelijk aanpassen). */
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const onSelect = useCallback((ids: string[], on: boolean) => {
    setSelected((cur) => {
      const next = new Set(cur);
      for (const id of ids) if (on) next.add(id); else next.delete(id);
      return next;
    });
  }, []);
  const clearSelection = useCallback(() => setSelected(new Set()), []);
  useEffect(() => {
    try {
      // Een gedeelde link naar een weergave (?weergave=…) gaat voor wat je zelf het laatst koos.
      setTabKey(new URLSearchParams(window.location.search).get("weergave") ?? localStorage.getItem(`hb-board-layout-${databaseId}`));
      setDrafts(JSON.parse(localStorage.getItem(DRAFTS_KEY(databaseId)) ?? "{}"));
    } catch {
      /* geen opslag */
    }
  }, [databaseId]);
  const chooseTab = (key: string) => {
    setTabKey(key);
    try {
      localStorage.setItem(`hb-board-layout-${databaseId}`, key);
    } catch {
      /* geen opslag */
    }
  };
  const saveDrafts = (next: Record<string, ViewDraft>) => {
    setDrafts(next);
    try {
      localStorage.setItem(DRAFTS_KEY(databaseId), JSON.stringify(next));
    } catch {
      /* geen opslag */
    }
  };
  useUndoShortcut(api, databaseId, (label) => showToast(label));

  /**
   * Kolombreedtes (R20). Wie het bord mag inrichten, slaat ze op in het bord (voor iedereen); anderen houden hun
   * eigen breedtes in deze browser.
   */
  const [ownWidths, setOwnWidths] = useState<Record<string, number>>({});
  useEffect(() => {
    try {
      setOwnWidths(JSON.parse(localStorage.getItem(WIDTHS_KEY(databaseId)) ?? "{}"));
    } catch {
      /* geen opslag */
    }
  }, [databaseId]);
  const resizeColumn = (key: string, width: number | null) => {
    const schema = data?.schema;
    if (!schema?.board) return;
    const merge = (w: Record<string, number> | undefined) => {
      const next = { ...(w ?? {}) };
      if (width === null) delete next[key];
      else next[key] = Math.round(Math.max(60, Math.min(800, width)));
      return next;
    };
    if (data?.canEditSchema) {
      const withWidths = (s: typeof schema) => (s.board ? { ...s, board: { ...s.board, widths: merge(s.board.widths) } } : s);
      void api.saveSchema(withWidths(schema), { apply: withWidths, noUndo: true });
      return;
    }
    setOwnWidths((cur) => {
      const next = merge(cur);
      try {
        localStorage.setItem(WIDTHS_KEY(databaseId), JSON.stringify(next));
      } catch {
        /* geen opslag */
      }
      return next;
    });
  };

  useEffect(() => {
    try {
      setCollapsed(new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY(databaseId)) ?? "[]")));
    } catch {
      /* geen opslag */
    }
  }, [databaseId]);
  const toggleCollapsed = (id: string) =>
    setCollapsed((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(COLLAPSED_KEY(databaseId), JSON.stringify([...next]));
      } catch {
        /* geen opslag */
      }
      return next;
    });

  const people = useMemo(() => Object.fromEntries((data?.people ?? []).map((p) => [p.id, p.name])), [data?.people]);
  const computed = useMemo(() => (data ? computeRows(data.rows, data.schema, { people, related: data.related ?? {} }) : null), [data, people]);
  const ext: DbExt = useMemo(
    () => ({ databaseId, related: data?.related ?? {}, errors: computed?.errors ?? {}, colorOf: () => null, schemaEditable: Boolean(data?.canEditSchema), commentCounts: data?.commentCounts, time: data?.time, reload: () => void api.reload(true) }),
    [databaseId, data, computed],
  );

  if (!data || !computed || !data.schema.board) {
    return <div className="mb">{error ? <p className="db-error">{error}</p> : <TableSkeleton rows={5} />}</div>;
  }

  const schema = data.schema;
  const groupProp = schema.properties.find((p) => p.id === schema.board!.groupProperty)!;
  const subProp = subitemProperty(schema, databaseId);
  const allColumns = schema.properties.filter((p) => p.id !== groupProp.id && p.id !== subProp?.id);
  // Items en subitems hebben elk hun eigen kolommen (een kolom zonder niveau hoort bij allebei).
  const columns = allColumns.filter((p) => columnFits(p, false));
  const subColumns = allColumns.filter((p) => columnFits(p, true));
  const subitems = subitemsOf(computed.rows, subProp);
  const isSubitem = new Set([...subitems.values()].flat().map((r) => r.id));
  const access: NonNullable<DatabaseData["board"]> = data.board ?? { manage: data.canManage, readOnlyColumns: [], readOnlyGroups: [], lockedColumns: [], lockedGroups: [], buttons: [], automationCount: 0 };
  const roCols = new Set(access.readOnlyColumns);
  const roGroups = new Set(access.readOnlyGroups);
  const lockedCols = new Set(access.manage ? (access.rules ?? []).filter((r) => r.targetType === "column").map((r) => r.targetId) : access.lockedColumns);
  const lockedGroups = new Set(access.manage ? (access.rules ?? []).filter((r) => r.targetType === "group").map((r) => r.targetId) : access.lockedGroups);
  const personCols = allColumns.filter((c) => c.type === "person");
  const isMine = (r: Row) => personCols.some((c) => ((r.props[c.id] as string[] | null) ?? []).includes(me));

  const hasPerson = (r: Row, id: string) => personCols.some((c) => ((r.props[c.id] as string[] | null) ?? []).includes(id));
  const personIds = [...new Set(computed.rows.flatMap((r) => personCols.flatMap((c) => (r.props[c.id] as string[] | null) ?? [])))].filter((id) => data.people.some((p) => p.id === id));

  // Weergaven (tabbladen) en de werkbalk.
  const tabs = boardTabs(schema);
  const tab = pickTab(tabs, tabKey);
  const savedView: View = tab.view ?? { id: tab.key, name: tab.label, type: tab.type, filters: [], sorts: [], groupBy: groupProp.id, ...(tab.mine ? { mine: true } : {}) };
  const draft = tab.view ? drafts[tab.view.id] : drafts[tab.key];
  const view = withDraft(savedView, draft);
  const dirty = draftDiffers(savedView, draft);
  const ctx = { today: todayNl(), me, people };

  const q = query.trim().toLowerCase();
  const pageActive = Boolean(pageFilter && pageFilterActive(pageFilter));
  const visible = applyView(
    (pageActive ? filterPageRows(computed.rows, schema, databaseId, pageFilter!) : computed.rows).filter(
      (r) =>
        !isSubitem.has(r.id) &&
        (!q || r.title.toLowerCase().includes(q)) &&
        // Mijn weergave en *Persoon* (met Mijn items): ook een item waarvan iemand eigenaar is van een subitem.
        (!view.mine || isMine(r) || (subitems.get(r.id) ?? []).some(isMine)) &&
        (!person || hasPerson(r, person) || (subitems.get(r.id) ?? []).some((c) => hasPerson(c, person))),
    ),
    { ...view, groupBy: null },
    schema,
    ctx,
  );
  // Groeperen op een andere kolom (werkbalk). Niet op een bord met rechten per groep.
  const regroupBlocked = lockedGroups.size > 0 || roGroups.size > 0;
  const regroupBy = !regroupBlocked && view.type === "table" && view.groupBy && view.groupBy !== groupProp.id ? regroupOptions(schema, columns).find((p) => p.id === view.groupBy) : undefined;
  const hidden = new Set(view.type === "table" ? (view.hidden ?? []) : []);
  const filtering = Boolean(q || view.mine || person || view.filters.length || pageActive);
  const groups = groupProp.options ?? [];
  const orphans = visible.filter((r) => !groups.some((g) => g.id === r.props[groupProp.id]));
  const firstEditableGroup = groups.find((g) => !roGroups.has(g.id));

  const saveGroups = (options: Option[]) =>
    api.saveSchema({ ...schema, properties: schema.properties.map((p) => (p.id === groupProp.id ? { ...p, options } : p)) });

  const addGroup = () => {
    const used = new Set(groups.map((g) => g.color));
    const color = COLORS.find((c) => !used.has(c) && c !== "gray") ?? "blue";
    void saveGroups([{ id: newId("o"), name: "Nieuwe groep", color }, ...groups]);
  };

  const onExpand = (rowId: string) =>
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  /** Subitem toevoegen. De eerste keer maakt dat het verborgen veld "Hoofditem" aan (een relatie naar dit bord). */
  const onAddSubitem = async (parent: Row, title: string) => {
    let prop = subProp;
    if (!prop) {
      // De eerste keer: subitems krijgen hun eigen kolommen (Eigenaar, Status, Deadline), zoals in Monday.
      const started = startSubitems(schema, databaseId);
      prop = started.prop;
      const r = await api.saveSchema(started.schema, { undoLabel: "Subitems weggehaald" });
      if (!r || !r.ok) return;
    }
    await api.addRow({ title, props: { [prop.id]: [parent.id], [groupProp.id]: parent.props[groupProp.id] ?? null } });
  };
  /** Een item weg = zijn subitems ook weg, zoals in Monday. */
  const onDelete = (row: Row) => {
    for (const c of subitems.get(row.id) ?? []) void api.removeRow(c.id);
    void api.removeRow(row.id);
    showToast(`"${row.title || "Naamloos"}" verwijderd`, { action: { label: "Ongedaan maken", run: () => void api.undo().then((l) => l && showToast(l)) } });
  };

  const chosen = visible.filter((r) => selected.has(r.id));
  const itemName = itemNameOf(schema);
  const shared = { selected, onSelect, api, schema, columns: columns.filter((c) => !hidden.has(c.id)), subColumns, hasSubitems: Boolean(subProp), people: data.people, roCols, lockedCols, manage: access.manage, onRules: setRules, buttons: access.buttons, subitems, expanded, onExpand, onAddSubitem, onDelete, widths: { ...(schema.board?.widths ?? {}), ...ownWidths }, onResize: resizeColumn };

  return (
    <DbExtProvider value={ext}>
      <ToolbarSlotProvider value={slot}>
      <div className={selected.size ? "mb has-selection" : "mb"} onKeyDown={(e) => e.stopPropagation()}>
        {header && <BoardHeader {...header} onActivity={() => setActivity(true)} onAutomations={() => setAutomations(true)} />}
        <div className="mb-tabs-line">
          <ViewTabs
            tabs={tabs}
            active={tab}
            onPick={(x) => chooseTab(x.key)}
            canEdit={Boolean(data.canEditSchema)}
            onAdd={(type) => {
              const v = newBoardView(schema, type);
              void api.saveSchema({ ...schema, views: [...schema.views, v] }, { undoLabel: t("weergave.verwijderd", { naam: v.name }) });
              chooseTab(v.id);
            }}
            onRename={(x, name) => void api.saveSchema({ ...schema, views: schema.views.map((v) => (v.id === x.key ? { ...v, name } : v)) })}
            onDelete={(x) => {
              void api.saveSchema({ ...schema, views: schema.views.filter((v) => v.id !== x.key) }, { undoLabel: t("weergave.toegevoegd", { naam: x.label }) });
              chooseTab("table");
              showToast(t("weergave.verwijderd", { naam: x.label }), { action: { label: t("ongedaan"), run: () => void api.undo().then((l) => l && showToast(l)) } });
            }}
          />
          <span className="mb-tabs-right">
            {!access.manage && (lockedCols.size > 0 || lockedGroups.size > 0) && (
              <span className="tag neutral" title={t("bordkop.afgeschermdUitleg")}>
                <Lock aria-hidden /> <span className="lbl">{t("bordkop.afgeschermd")}</span>
              </span>
            )}
            {/* Zonder titelregel (een bord als blok op een pagina) staat Activiteit hier. */}
            {!header && (
              <button type="button" className="btn ghost small" onClick={() => setActivity(true)} title={t("activiteit.titel")}>
                <History aria-hidden /> <span className="lbl">{t("activiteit.titel")}</span>
              </button>
            )}
            <button type="button" className="btn ghost small" onClick={() => setAutomations(true)} title={t("bordkop.automatiseren")}>
              <Zap aria-hidden /> <span className="lbl">{t("bordkop.automatiseren")}</span>
              {access.automationCount ? <span className="mb-auto-count">{access.automationCount}</span> : null}
            </button>
          </span>
        </div>
        <div className="mb-werkbalk" role="toolbar" aria-label={t("werkbalk.naam")}>
          {data.canEdit && firstEditableGroup && (
            <span className="mb-new">
              <button type="button" className="btn primary small mb-new-main" onClick={() => void api.addRow({ title: itemName.custom ? itemName.cap : "Nieuw item", props: { [groupProp.id]: firstEditableGroup.id } })}>
                <Plus aria-hidden /> <span className="lbl">{itemName.custom ? t("itemnaam.knop", { naam: itemName.cap }) : t("bordkop.nieuwItem")}</span>
              </button>
              <Popover label={t("bordkop.nieuwMeer")} triggerClassName="btn primary small mb-new-more" width={280} trigger={<ChevronDown aria-hidden />}>
                {(close) => (
                  <div className="menu">
                    {data.canEditSchema && (
                      <button type="button" className="menu-item" onClick={() => { close(); addGroup(); if (view.type !== "table") chooseTab("table"); }}>
                        <Layers aria-hidden /> {t("bordkop.nieuweGroep")}
                      </button>
                    )}
                    <TemplateMenu databaseId={databaseId} schema={schema} canEdit={data.canEdit} schemaEditable={Boolean(data.canEditSchema)} extra={{ [groupProp.id]: firstEditableGroup.id }} onChanged={() => void api.reload(true)} inline />
                  </div>
                )}
              </Popover>
            </span>
          )}
          {searching || query ? (
            <label className="mb-search">
              <Search aria-hidden />
              <input
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                data-bwignore
                data-form-type="other"
                placeholder={t("bordkop.zoeken")}
                value={query}
                autoFocus
                onChange={(e) => setQuery(e.target.value)}
                onBlur={() => !query && setSearching(false)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setQuery("");
                    setSearching(false);
                  }
                }}
                aria-label={t("bordkop.zoekenLabel")}
              />
              {query && <button type="button" className="icon-btn" aria-label={t("bordkop.zoekenWissen")} onClick={() => { setQuery(""); setSearching(false); }}><X aria-hidden /></button>}
            </label>
          ) : (
            <button type="button" className="btn ghost small" onClick={() => setSearching(true)} title={t("bordkop.zoeken")}>
              <Search aria-hidden /> <span className="lbl">{t("bordkop.zoeken")}</span>
            </button>
          )}
        {(view.type === "table" || view.type === "board" || view.type === "calendar" || view.type === "timeline") && (
          <Werkbalk
            schema={schema}
            view={view}
            columns={columns}
            people={data.people}
            personIds={personIds}
            me={me}
            person={person}
            onPerson={setPerson}
            onChange={(patch) => saveDrafts({ ...drafts, [savedView.id]: { ...(draft ?? {}), ...patch } })}
            dirty={dirty}
            canSave={Boolean(data.canEditSchema)}
            onSave={() => {
              if (!draft) return;
              const { [savedView.id]: _done, ...rest } = drafts;
              if (tab.view) void api.saveSchema({ ...schema, views: schema.views.map((v) => (v.id === tab.view!.id ? withDraft(v, draft) : v)) });
              else {
                // Een ingebouwd tabblad wordt zo een echte weergave.
                const v = withDraft({ ...newBoardView(schema, tab.type), name: tab.label, ...(tab.mine ? { mine: true } : {}) }, draft);
                void api.saveSchema({ ...schema, views: [...schema.views, v] });
                chooseTab(v.id);
              }
              saveDrafts(rest);
              showToast(t("werkbalk.opgeslagen"));
            }}
            onReset={() => {
              const { [savedView.id]: _done, ...rest } = drafts;
              saveDrafts(rest);
            }}
            regroupBlocked={regroupBlocked}
          />
        )}
          <span className="mb-view-tools" ref={setSlot} />
        </div>
        {error && (
          <p className="db-error" role="alert">
            {error} <button type="button" className="btn ghost small" onClick={() => api.setError(null)}>Sluiten</button>
          </p>
        )}

        {view.type === "timeline" && (
          <BoardTimeline
            api={api}
            schema={schema}
            rows={visible}
            people={data.people}
            editable={data.canEdit}
            readOnlyColumns={roCols}
            me={me}
            groupProp={groupProp}
            newGroup={firstEditableGroup?.id ?? null}
          />
        )}
        {view.type === "form" && (
          <BoardForm api={api} data={data} schema={schema} rows={visible} me={me} canEditSchema={Boolean(data.canEditSchema)} />
        )}
        {view.type === "board" && <KanbanView api={api} schema={schema} view={view} rows={visible} people={data.people} editable={data.canEdit} ctx={ctx} />}
        {view.type === "calendar" && <CalendarView api={api} schema={schema} view={view} rows={visible} people={data.people} editable={data.canEdit} ctx={ctx} />}
        {view.type === "table" && regroupBy && [...(regroupBy.options ?? []), { id: "", name: `Zonder ${regroupBy.name.toLowerCase()}`, color: "gray" as const }].map((g) => {
          const rowsIn = visible.filter((r) => (g.id ? r.props[regroupBy.id] === g.id : !regroupBy.options?.some((o) => o.id === r.props[regroupBy.id])));
          // Zoals in Monday: alleen groepen met items.
          if (!rowsIn.length) return null;
          return (
            <Group
              key={`rg-${g.id}`}
              {...shared}
              group={g}
              groupProp={regroupBy}
              rows={rowsIn}
              allGroups={regroupBy.options ?? []}
              editable={data.canEdit}
              schemaEditable={false}
              locked={false}
              collapsed={collapsed.has(`rg-${g.id}`)}
              onToggle={() => toggleCollapsed(`rg-${g.id}`)}
              canMoveTo={() => data.canEdit}
            />
          );
        })}
        {view.type === "table" && !regroupBy && groups.map((g) => (
          <Group
            key={g.id}
            {...shared}
            group={g}
            groupProp={groupProp}
            rows={visible.filter((r) => r.props[groupProp.id] === g.id)}
            archived={access.archived?.[g.id]}
            allGroups={groups}
            editable={data.canEdit && !roGroups.has(g.id)}
            schemaEditable={data.canEditSchema && (access.manage || !lockedGroups.has(g.id))}
            locked={lockedGroups.has(g.id)}
            collapsed={g.archive ? !openArchive.has(g.id) : collapsed.has(g.id)}
            onToggle={() => {
              if (!g.archive) return toggleCollapsed(g.id);
              setOpenArchive((cur) => {
                const next = new Set(cur);
                if (next.has(g.id)) next.delete(g.id);
                else next.add(g.id);
                return next;
              });
              void api.openGroup(g.id);
            }}
            onSaveGroup={(patch) => saveGroups(groups.map((x) => (x.id === g.id ? { ...x, ...patch } : x)))}
            onDeleteGroup={async () => {
              // Een dichte archiefgroep: eerst de items ophalen, anders blijven ze achter zonder groep.
              const unloaded = access.archived?.[g.id] !== undefined ? await api.openGroup(g.id) : [];
              const ids = new Set([...computed.rows.filter((x) => x.props[groupProp.id] === g.id), ...unloaded].map((r) => r.id));
              for (const id of ids) void api.removeRow(id);
              const before = groups;
              await saveGroups(groups.filter((x) => x.id !== g.id));
              // R21: één klik terug, groep en items samen (niet stuk voor stuk uit de prullenbak).
              showToast(t("archief.groepVerwijderd", { groep: g.name, n: ids.size }), {
                action: {
                  label: t("ongedaan"),
                  run: () =>
                    void (async () => {
                      const cur = api.data?.schema ?? schema;
                      await api.saveSchema({ ...cur, properties: cur.properties.map((p) => (p.id === groupProp.id ? { ...p, options: before } : p)) }, { noUndo: true });
                      for (const id of ids) await restoreDatabaseRow(id);
                      await api.reload(true);
                    })(),
                },
              });
            }}
            canMoveTo={(id) => data.canEdit && !roGroups.has(id)}
          />
        ))}
        {view.type === "table" && !regroupBy && orphans.length > 0 && (
          <Group
            {...shared}
            group={{ id: "", name: "Zonder groep", color: "gray" }}
            groupProp={groupProp}
            rows={orphans}
            allGroups={groups}
            editable={data.canEdit}
            schemaEditable={false}
            locked={false}
            collapsed={collapsed.has("")}
            onToggle={() => toggleCollapsed("")}
            canMoveTo={(id) => data.canEdit && !roGroups.has(id)}
          />
        )}
        {view.type === "table" && !regroupBy && !groups.length && !orphans.length && <p className="muted empty-db">Dit bord heeft nog geen groepen.</p>}

        {view.type === "table" && !regroupBy && data.canEditSchema && (
          <button type="button" className="btn ghost mb-add-group" onClick={addGroup}>
            <Plus aria-hidden /> Nieuwe groep
          </button>
        )}

        {view.type === "table" && chosen.length > 0 && data.canEdit && (
          <BulkBar
            api={api}
            rows={chosen}
            columns={columns}
            readOnly={roCols}
            people={data.people}
            groupProp={groupProp}
            groups={regroupBy ? [] : groups.filter((g) => !roGroups.has(g.id))}
            subitems={subitems}
            onClear={clearSelection}
          />
        )}
        {automations && (
          <AutomationsDialog
            boardId={databaseId}
            schema={schema}
            people={data.people}
            readOnlyColumns={roCols}
            onClose={() => setAutomations(false)}
            onChanged={() => void api.reload()}
          />
        )}
        {activity && <ActivityDialog boardId={databaseId} onClose={() => setActivity(false)} onReverted={() => void api.reload(true)} />}
        {rules && <RulesDialog boardId={databaseId} target={rules} onClose={() => setRules(null)} onSaved={() => void api.reload()} />}
      </div>
      </ToolbarSlotProvider>
    </DbExtProvider>
  );
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
