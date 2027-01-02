"use client";

import { useLangDrukken } from "@/components/useVegen";
import dynamic from "next/dynamic";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ChevronDown, History, Layers, Lock, Plus, Zap } from "lucide-react";
import { applyView, COLORS, columnFits, newId, startSubitems, subitemProperty, sortedSubitems, type Option, type Property, type Props, type Row, type Sort, type View } from "@/lib/db-model";
import { computeRows } from "@/lib/db-compute";
import type { BoardTableData } from "@/lib/databases";
import type { InitialBoard } from "@/lib/board-transfer";
import { TableSkeleton } from "@/components/Skeletons";
import { DbExtProvider, type DbExt } from "@/components/database/context";
import { TemplateMenu } from "@/components/database/TemplateMenu";
import { handleUndoKey, undoStep, useDatabase } from "@/components/database/useDatabase";
import type { RuleTarget } from "./RulesDialog";
import { showToast } from "@/components/Toast";
import { boardPeopleAction, restoreDatabaseRow } from "@/app/actions";
import { openItem } from "@/components/ItemPanel";
import { showUndoToast } from "@/components/UndoLayer";
import { invoerKolommen, metVast, standaardUitFilter, waardenUit } from "@/lib/bord-invoer";
import type { Persoon, Regel } from "@/lib/invoer-model";
import { stableKey } from "@/lib/optimistisch";
import { listNames, missingRequired } from "@/lib/required-fields";
import { zetTeBenoemen, type Toevoegen, type VastItem } from "./nieuw-item";
import { t } from "@/lib/teksten";
import { PlacementContext, PlacementDialog, removePlacement, usePlacements } from "./Placements";
import { PrivateContext, PrivateMenu, usePrivateColumns } from "./PrivateColumns";
import { Group } from "./Group";
import { useBordPalet } from "./useBordPalet";
import { itemNameOf, moveGroup } from "@/lib/board-model";
import { boardTabs, deferredTables, draftDiffers, newBoardView, nextHeaderSort, pickTab, regroupOptions, todayNl, withDraft, type ViewDraft } from "./board-model";
import { BoardTools } from "./BoardTools";
import { BoardSearch, ViewTabs, Werkbalk } from "./Toolbar";
import { BoardHeader, type BoardHeaderProps } from "./BoardHeader";
import { useOpenPlek } from "../open-plek";
import { Popover } from "@/components/database/Popover";
import { ToolbarSlotProvider } from "@/components/database/toolbar-slot";
import { filterPageRows, pageFilterActive, type PageFilter } from "@/lib/page-filter";
import { useCommando, useToetsScope } from "@/components/Toetsen";
import { isTextField, type UndoStep } from "@/lib/undo-stack";
import { naarSneltoetsen } from "@/lib/raster-toetsen";
import { KIES_ITEM } from "./grid";

const RulesDialog = dynamic(() => import("./RulesDialog").then((m) => m.RulesDialog), { ssr: false });
const AutomationsDialog = dynamic(() => import("./AutomationsDialog").then((m) => m.AutomationsDialog), { ssr: false });
const ActivityDialog = dynamic(() => import("./ActivityDialog").then((m) => m.ActivityDialog), { ssr: false });
const ArchiveDialog = dynamic(() => import("./ArchiveDialog").then((m) => m.ArchiveDialog), { ssr: false });
const BulkBar = dynamic(() => import("./BulkBar").then((m) => m.BulkBar), { ssr: false });
// De tabel blijft staan zolang de code voor het gekozen tabblad binnenkomt.
// Eén vaste Suspense-grens voorkomt een extra laadscherm bij elke eerste tabwissel.
const BoardTimeline = lazy(() => import("./BoardViews").then((m) => ({ default: m.BoardTimeline })));
const BoardForm = lazy(() => import("./BoardViews").then((m) => ({ default: m.BoardForm })));
const KanbanView = lazy(() => import("@/components/database/views").then((m) => ({ default: m.BoardView })));
const CalendarView = lazy(() => import("@/components/database/views").then((m) => ({ default: m.CalendarView })));

/**
 * Een bord in de stijl van Monday: groepen onder elkaar, items als regels, kolommen die je direct invult.
 * Wat je niet mag zien, stuurt de server niet mee; wat je niet mag aanpassen, staat hier op slot.
 */

const EMPTY_ROWS: Row[] = [];
const EMPTY_DRAFTS: Record<string, ViewDraft> = {};
const EMPTY_WIDTHS: Record<string, number> = {};
const EMPTY_COLLAPSED = new Set<string>();
const COLLAPSED_KEY = (id: string) => `homebase:bord:dicht:${id}`;
const WIDTHS_KEY = (id: string) => `homebase:bord:breedtes:${id}`;
const DRAFTS_KEY = (id: string) => `homebase:bord:werkbalk:${id}`;
const NO_SORTS: Sort[] = [];
const NIETS_VAST: VastItem[] = [];
const NIEMAND: Persoon[] = [];

/** `pageFilter`: de gedeelde filters uit de kopregel van de pagina waar dit bord als blok op staat (4.8 punt 4). */
export function BoardView({ databaseId, initial, initialTable, me, pageFilter, header, materials }: { databaseId: string; initial: InitialBoard; initialTable?: BoardTableData; me: string; pageFilter?: PageFilter; header?: BoardHeaderProps; materials?: React.ReactNode }) {
  const placement = usePlacements(databaseId, initialTable?.placements);
  const personal = usePrivateColumns(databaseId, initialTable?.columns);
  const { sortRows } = personal;
  const api = useDatabase(databaseId, initial, { lazyArchive: true, undoAll: true });
  const { data, error } = api;
  const [query, setQuery] = useState("");
  /** Telt op om het zoekveld leeg te maken ("Toon" na toevoegen buiten je filter). */
  const [zoekveld, setZoekveld] = useState(0);
  /** Hier zet een weergave (tijdlijn, kalender) zijn eigen knoppen neer, rechts in de werkbalk. */
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [collapsed, setCollapsed] = useState(EMPTY_COLLAPSED);
  const [rules, setRules] = useState<RuleTarget | null>(null);
  const [automations, setAutomations] = useState(false);
  const [activity, setActivity] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  /** Archiefgroepen staan standaard dicht; deze heb je in dit bezoek opengeklapt (R5). */
  const [archiveOpen, setArchiveOpen] = useState(false);
  /** Het gekozen tabblad (een opgeslagen weergave, of de ingebouwde Hoofdtabel, Tijdlijn of Formulier). Per bord, per browser. */
  const [tabKey, setTabKey] = useState<string | null>(null);
  const [switching, switchView] = useTransition();
  /** Werkbalk: jouw aanpassingen per weergave, nog niet voor iedereen opgeslagen. Per bord, per browser. */
  const [drafts, setDrafts] = useState(EMPTY_DRAFTS);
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
      const savedTab = new URLSearchParams(window.location.search).get("weergave") ?? localStorage.getItem(`hb-board-layout-${databaseId}`);
      if (savedTab) switchView(() => setTabKey(savedTab));
      const saved = localStorage.getItem(DRAFTS_KEY(databaseId));
      setDrafts(saved ? JSON.parse(saved) : EMPTY_DRAFTS);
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

  /**
   * Kolombreedtes (R20). Wie het bord mag inrichten, slaat ze op in het bord (voor iedereen); anderen houden hun
   * eigen breedtes in deze browser.
   */
  const [ownWidths, setOwnWidths] = useState(EMPTY_WIDTHS);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(WIDTHS_KEY(databaseId));
      setOwnWidths(saved ? JSON.parse(saved) : EMPTY_WIDTHS);
    } catch {
      /* geen opslag */
    }
  }, [databaseId]);
  const resizeColumn = useCallback(
    (key: string, width: number | null) => {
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
    },
    [api, data?.canEditSchema, data?.schema, databaseId],
  );

  useEffect(() => {
    try {
      const saved = localStorage.getItem(COLLAPSED_KEY(databaseId));
      setCollapsed(saved ? new Set(JSON.parse(saved)) : EMPTY_COLLAPSED);
    } catch {
      /* geen opslag */
    }
  }, [databaseId]);
  const toggleCollapsed = useCallback(
    (id: string) =>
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
      }),
    [databaseId],
  );

  const people = useMemo(() => Object.fromEntries((data?.people ?? []).map((p) => [p.id, p.name])), [data?.people]);
  const schema = data?.schema;
  const rows = data?.rows;
  const related = data?.related;
  const computed = useMemo(() => (rows && schema ? computeRows(rows, schema, { people, related: related ?? {} }) : null), [rows, schema, people, related]);
  const { reload } = api;
  const { canEditSchema, commentCounts, time } = data ?? {};
  const ext: DbExt = useMemo(
    () => ({ databaseId, related: related ?? {}, errors: computed?.errors ?? {}, colorOf: () => null, schemaEditable: Boolean(canEditSchema), commentCounts, time, reload: () => void reload(true) }),
    [databaseId, related, canEditSchema, commentCounts, time, computed, reload],
  );

  const groupProp = useMemo(() => (schema?.board ? schema.properties.find((p) => p.id === schema.board!.groupProperty) : undefined), [schema]);
  const subProp = useMemo(() => (schema ? subitemProperty(schema, databaseId) : null), [schema, databaseId]);
  const { columns, subColumns, personCols } = useMemo(() => {
    if (!schema || !groupProp) return { columns: [], subColumns: [], personCols: [] };
    const all = schema.properties.filter((p) => p.id !== groupProp.id && p.id !== subProp?.id);
    return {
      columns: all.filter((p) => columnFits(p, false)),
      subColumns: all.filter((p) => columnFits(p, true)),
      personCols: all.filter((c) => c.type === "person"),
    };
  }, [schema, groupProp, subProp]);

  // Mogelijke dubbelen (1.60): alle items van het bord (niet alleen wat de weergave toont), met hun groep erbij.
  const similar = useMemo(() => {
    if (!data || !groupProp) return [];
    const names = new Map((groupProp.options ?? []).map((o) => [o.id, o.name]));
    return data.rows
      .filter((r) => !(subProp && Array.isArray(r.props[subProp.id]) && (r.props[subProp.id] as unknown[]).length))
      .map((r) => ({ id: r.id, title: r.title, hint: names.get(r.props[groupProp.id] as string) }));
  }, [data, groupProp, subProp]);

  const access: NonNullable<InitialBoard["board"]> = useMemo(
    () => data?.board ?? { manage: Boolean(data?.canManage), readOnlyColumns: [], readOnlyGroups: [], lockedColumns: [], lockedGroups: [], buttons: [], automationCount: 0 },
    [data?.board, data?.canManage],
  );
  const roCols = useMemo(() => new Set(access.readOnlyColumns), [access.readOnlyColumns]);
  const roGroups = useMemo(() => new Set(access.readOnlyGroups), [access.readOnlyGroups]);
  const lockedCols = useMemo(
    () => new Set(access.manage ? (access.rules ?? []).filter((r) => r.targetType === "column").map((r) => r.targetId) : access.lockedColumns),
    [access],
  );
  const lockedGroups = useMemo(
    () => new Set(access.manage ? (access.rules ?? []).filter((r) => r.targetType === "group").map((r) => r.targetId) : access.lockedGroups),
    [access],
  );

  const personIds = useMemo(() => {
    if (!computed) return [];
    const known = new Set(Object.keys(people));
    const seen = new Set<string>();
    for (const r of computed.rows) {
      for (const c of personCols) {
        const list = r.props[c.id] as string[] | null;
        if (!list) continue;
        for (const id of list) if (known.has(id)) seen.add(id);
      }
    }
    return [...seen];
  }, [computed, people, personCols]);

  // Weergaven (tabbladen) en de werkbalk.
  const tabs = useMemo(() => (schema ? boardTabs(schema) : []), [schema]);
  const tab = useMemo(() => (tabs.length ? pickTab(tabs, tabKey) : null), [tabs, tabKey]);
  const savedView: View | null = useMemo(
    () => (tab && groupProp ? (tab.view ?? { id: tab.key, name: tab.label, type: tab.type, filters: [], sorts: [], groupBy: groupProp.id, ...(tab.mine ? { mine: true } : {}) }) : null),
    [tab, groupProp],
  );
  const draft = tab ? (tab.view ? drafts[tab.view.id] : drafts[tab.key]) : undefined;
  const view = useMemo(() => (savedView ? withDraft(savedView, draft) : null), [savedView, draft]);
  const dirty = savedView ? draftDiffers(savedView, draft) : false;
  // Sorteren vanuit de kolomkop: net als de werkbalk eerst alleen voor jou, op te slaan in de weergave.
  const onSort = useCallback(
    (property: string) => {
      if (!savedView) return;
      setDrafts((cur) => {
        const own = cur[savedView.id];
        const next = { ...cur, [savedView.id]: { ...(own ?? {}), sorts: nextHeaderSort(withDraft(savedView, own).sorts, property) } };
        try {
          localStorage.setItem(DRAFTS_KEY(databaseId), JSON.stringify(next));
        } catch {
          /* geen opslag */
        }
        return next;
      });
    },
    [savedView, databaseId],
  );
  const sorts = view?.sorts ?? NO_SORTS;
  const ctx = useMemo(() => ({ today: todayNl(), me, people }), [me, people]);

  const { subitems, isSubitem } = useMemo(() => {
    const map = computed && schema && view
      ? sortedSubitems(computed.rows, subProp, schema, view, ctx)
      : new Map<string, Row[]>();
    const set = new Set<string>();
    for (const [id, list] of map) {
      if (view?.type === "table") map.set(id, sortRows(list));
      for (const r of list) set.add(r.id);
    }
    return { subitems: map, isSubitem: set };
  }, [computed, subProp, schema, view, ctx, sortRows]);

  const q = query.trim().toLowerCase();
  const pageActive = Boolean(pageFilter && pageFilterActive(pageFilter));
  const passend = useMemo(() => {
    if (!computed || !schema || !view) return [];
    const hasPerson = (r: Row, id: string) => personCols.some((c) => ((r.props[c.id] as string[] | null) ?? []).includes(id));
    const isMine = (r: Row) => hasPerson(r, me);
    const base = pageActive ? filterPageRows(computed.rows, schema, databaseId, pageFilter!) : computed.rows;
    const filtered = base.filter(
      (r) =>
        !isSubitem.has(r.id) &&
        (!q || r.title.toLowerCase().includes(q)) &&
        // Mijn weergave en *Persoon* (met Mijn items): ook een item waarvan iemand eigenaar is van een subitem.
        (!view.mine || isMine(r) || (subitems.get(r.id) ?? []).some(isMine)) &&
        (!person || hasPerson(r, person) || (subitems.get(r.id) ?? []).some((c) => hasPerson(c, person))),
    );
    const ordered = applyView(filtered, { ...view, groupBy: null }, schema, ctx);
    return view.type === "table" ? sortRows(ordered) : ordered;
  }, [computed, schema, view, personCols, me, pageActive, pageFilter, databaseId, isSubitem, q, subitems, person, ctx, sortRows]);

  // Wat je net toevoegde, blijft staan tot je ergens anders klikt, ook als het niet in je filter past (besluit 29).
  const [vast, setVast] = useState<VastItem[]>(NIETS_VAST);
  const { visible, buiten } = useMemo(() => metVast(passend, computed?.rows ?? EMPTY_ROWS, vast), [passend, computed, vast]);

  // Kalender op een datumkolom van subitems (bv. publicatiedatum): de subitems van de zichtbare items.
  const calendarRows = useMemo(() => {
    if (view?.type !== "calendar" || !schema) return visible;
    const col = schema.properties.find((p) => p.id === view.dateProperty);
    return col?.level === "subitem" ? visible.flatMap((r) => subitems.get(r.id) ?? []) : visible;
  }, [view, schema, visible, subitems]);

  // Zoeken, *Persoon*, Mijn weergave en de paginafilters gelden ook voor de andere borden in een kalender.
  const narrow = useMemo(
    () => ({ query, people: [...new Set([view?.mine ? me : null, person])].filter((x) => x !== null), ...(pageFilter ? { page: pageFilter } : {}) }),
    [query, view?.mine, me, person, pageFilter],
  );

  // Groeperen op een andere kolom (werkbalk). Niet op een bord met rechten per groep.
  const regroupBlocked = lockedGroups.size > 0 || roGroups.size > 0;
  const regroupBy = useMemo(
    () => (!regroupBlocked && schema && view?.type === "table" && view.groupBy && groupProp && view.groupBy !== groupProp.id ? regroupOptions(schema, columns).find((p) => p.id === view.groupBy) : undefined),
    [regroupBlocked, schema, view, groupProp, columns],
  );
  const visibleColumns = useMemo(() => {
    const hidden = new Set(view?.type === "table" ? (view.hidden ?? []) : []);
    return hidden.size ? columns.filter((c) => !hidden.has(c.id)) : columns;
  }, [columns, view]);
  const groups = useMemo(() => groupProp?.options ?? [], [groupProp]);
  // 1.60: archiefgroepen staan niet op het bord maar in het archief (knop Archief in de bordkop).
  const liveGroups = useMemo(() => groups.filter((g) => !g.archive), [groups]);
  const { rowsByGroup, orphans } = useMemo(() => {
    const map = new Map<string, Row[]>();
    const valid = new Set(groups.map((g) => g.id));
    const missing: Row[] = [];
    if (groupProp) {
      for (const r of visible) {
        const gid = r.props[groupProp.id];
        if (typeof gid === "string" && valid.has(gid)) {
          let list = map.get(gid);
          if (!list) map.set(gid, (list = []));
          list.push(r);
        } else {
          missing.push(r);
        }
      }
    }
    return { rowsByGroup: map, orphans: missing };
  }, [visible, groups, groupProp]);

  const regroupRows = useMemo(() => {
    if (!regroupBy) return null;
    const valid = new Set((regroupBy.options ?? []).map((o) => o.id));
    const map = new Map<string, Row[]>();
    for (const r of visible) {
      const val = r.props[regroupBy.id];
      const key = typeof val === "string" && valid.has(val) ? val : "";
      let list = map.get(key);
      if (!list) map.set(key, (list = []));
      list.push(r);
    }
    return map;
  }, [regroupBy, visible]);

  const deferred = useMemo(() => {
    if (regroupBy && regroupRows) {
      return deferredTables([...(regroupBy.options ?? []).map(g => g.id), ""], regroupRows, collapsed, true);
    }
    return deferredTables(liveGroups.map(g => g.id), rowsByGroup, collapsed, false);
  }, [liveGroups, rowsByGroup, regroupBy, regroupRows, collapsed]);

  const onExpand = useCallback(
    (rowId: string) =>
      setExpanded((cur) => {
        const next = new Set(cur);
        if (next.has(rowId)) next.delete(rowId);
        else next.add(rowId);
        return next;
      }),
    [],
  );
  /**
   * Eén of meer subitems toevoegen, als één stap; een getypte dag of @naam vult de kolommen van de subitems. De eerste
   * keer maakt dat het verborgen veld "Hoofditem" aan (een relatie naar dit bord), met eigen kolommen voor de subitems
   * (Eigenaar, Status, Deadline), zoals in Monday.
   */
  const onAddSubitem = useCallback(
    async (parent: Row, items: { titel: string; regel?: Regel }[]) => {
      if (!schema || !groupProp || !items.length) return;
      const begin = subProp ? { schema, prop: subProp } : startSubitems(schema, databaseId);
      const kolommen = invoerKolommen(begin.schema, roCols, true);
      const n = items.length;
      const maak = (undo?: UndoStep[]) => {
        for (const i of items)
          void api.addRow(
            { title: i.titel, props: { ...(i.regel ? waardenUit(i.regel, kolommen) : {}), [begin.prop.id]: [parent.id], [groupProp.id]: parent.props[groupProp.id] ?? null } },
            { undo },
          );
      };
      const label = n > 1 ? t("bordInvoer.subRegelsTerug", { n }) : t("ongedaanBord.toegevoegd");
      let stepId: string | null;
      if (subProp) stepId = api.batch(label, () => maak()).stepId;
      else {
        const stap = api.batch(label, () => api.saveSchema(begin.schema, { undoLabel: t("subitem.weggehaald") }), { keepOpen: true });
        stepId = stap.stepId;
        if (!(await stap.result)?.ok) return;
        maak(stap.bucket);
      }
      if (n > 1) showUndoToast(t("bordInvoer.subRegelsGemaakt", { n }), stepId);
    },
    [schema, groupProp, subProp, databaseId, api, roCols],
  );
  /**
   * Subitem naar een ander hoofditem slepen (#62), ook als dat in een andere groep staat. Het subitem krijgt de groep
   * van zijn nieuwe hoofditem. `beforeId`: vóór welk subitem (null = achteraan); niet gegeven = op het hoofditem
   * zelf losgelaten, dan alleen achteraan zetten als het hoofditem verandert.
   */
  const onMoveSubitem = useCallback(
    (subId: string, parent: Row, beforeId?: string | null) => {
      if (!subProp || !groupProp || subId === parent.id) return;
      const sub = api.data?.rows.find((r) => r.id === subId);
      if (!sub) return;
      const fromParent = ((sub.props[subProp.id] as string[] | null) ?? [])[0] ?? null;
      const fromGroup = (sub.props[groupProp.id] as string | null) ?? null;
      const toGroup = (parent.props[groupProp.id] as string | null) ?? null;
      const changed = fromParent !== parent.id;
      // Ander hoofditem, andere groep en andere plek: samen één stap (Ctrl+Z of de knop in de melding).
      const { stepId } = api.batch(t("ongedaanBord.verplaatst"), () => {
        if (changed || fromGroup !== toGroup) void api.updateRow(subId, { props: { [subProp.id]: [parent.id], [groupProp.id]: toGroup } });
        if (beforeId !== undefined ? beforeId !== subId : changed) void api.moveRow(subId, beforeId ?? null);
      });
      if (!changed) return;
      setExpanded((cur) => (cur.has(parent.id) ? cur : new Set(cur).add(parent.id)));
      showToast(t("subitem.verplaatst", { item: sub.title || t("item.naamloos"), naar: parent.title || t("item.naamloos") }), {
        action: { label: t("ongedaan"), run: () => undoStep(api, stepId) },
      });
    },
    [subProp, groupProp, api],
  );
  /** Een item weg = zijn subitems ook weg, zoals in Monday. Samen één stap: terug komt alles terug (BO-3). */
  const onDelete = useCallback(
    (row: Row) => {
      const { stepId } = api.batch(t("ongedaanBord.item"), () => {
        for (const c of subitems.get(row.id) ?? []) void api.removeRow(c.id);
        void api.removeRow(row.id);
      });
      showToast(`"${row.title || "Naamloos"}" verwijderd`, { action: { label: "Ongedaan maken", run: () => undoStep(api, stepId, true) } });
    },
    [subitems, api],
  );

  // --- Toevoegen (batch 5, besluit 28, 29 en 30) ---------------------------------------------------------------
  const kolommen = useMemo(() => (schema ? invoerKolommen(schema, roCols) : {}), [schema, roCols]);
  // "+" op de telefoon zet een nieuw item op dit bord, met dezelfde herkende dag en collega.
  useOpenPlek("bord", header && data?.canEdit ? { id: databaseId, naam: header.title || t("item.naamloos"), dag: kolommen.dag?.id, persoon: kolommen.persoon?.id } : null);
  const subKolommen = useMemo(
    () => (schema ? invoerKolommen(subProp ? schema : startSubitems(schema, databaseId).schema, roCols, true) : {}),
    [schema, subProp, databaseId, roCols],
  );
  const [personen, setPersonen] = useState<Persoon[] | null>(null);
  const personenVraag = useRef<Promise<Persoon[]> | null>(null);
  /** Wie bij dit bord kan, voor @naam: pas opgehaald als je een @ typt. */
  const haalPersonen = useCallback(() => {
    personenVraag.current ??= boardPeopleAction(databaseId).then(
      (lijst) => (setPersonen(lijst), lijst),
      () => ((personenVraag.current = null), []),
    );
    return personenVraag.current;
  }, [databaseId]);

  const firstEditableGroup = liveGroups.find((g) => !roGroups.has(g.id));
  const eersteGroep = firstEditableGroup?.id;
  /**
   * De groep waar een nieuw item in komt. Staat het bord op een andere kolom gegroepeerd, dan krijgt het ook een plek op
   * het bord zelf: de eerste groep die je mag aanpassen.
   */
  const inGroep = useCallback(
    (groep: { prop: Property; id: string }): Props => ({
      ...(groupProp && eersteGroep && groep.prop.id !== groupProp.id ? { [groupProp.id]: eersteGroep } : {}),
      [groep.prop.id]: groep.id,
    }),
    [groupProp, eersteGroep],
  );

  /**
   * Items toevoegen, als één stap. De standaard komt uit wat je ziet (filters van de weergave, "Mijn items", Persoon);
   * de groep en wat je zelf typte gaan voor. `boven`: bovenaan de groep met de naam in bewerkstand ("+ Nieuw item").
   */
  const voegToe = (groep: { prop: Property; id: string }, items: { titel: string; props?: Props }[], boven = false) => {
    if (!schema || !view || !data) return;
    const standaard = standaardUitFilter(view, schema, ctx, { persoon: person, alleenLezen: roCols });
    const toevoeging: VastItem["toevoeging"] = { stap: null, aantal: items.length, gemeld: false };
    const eerste = boven ? data.rows.find((r) => r.props[groep.prop.id] === groep.id && !isSubitem.has(r.id))?.id : undefined;
    let uit: { stepId: string | null; bucket: UndoStep[] } | null = null;
    uit = api.batch(items.length > 1 ? t("bordInvoer.regelsTerug", { n: items.length }) : t("ongedaanBord.toegevoegd"), () => {
      for (const i of items) {
        void api.addRow({ title: i.titel, props: { ...inGroep(groep), ...standaard, ...i.props, [groep.prop.id]: groep.id } }, {
          onTemp: (temp) => {
            const key = stableKey(temp);
            setVast((cur) => [...cur, { key, sinds: Date.now(), boven, toevoeging }]);
            if (!boven) return;
            zetTeBenoemen(key, () => uit?.bucket);
            if (eerste) void api.moveRow(temp, eerste, { undo: false });
          },
        }).then((row) => {
          const missing = row && items.length === 1 && !boven ? missingRequired(schema, row) : [];
          if (row && missing.length)
            showToast(t("verplicht.nogInvullen", { velden: listNames(missing.map((c) => c.name)) }), {
              action: { label: t("verplicht.invullen"), run: () => openItem(row.id) },
            });
        });
      }
    }, { keepOpen: boven });
    toevoeging.stap = uit.stepId;
  };
  const voegRef = useRef(voegToe);
  voegRef.current = voegToe;
  const toevoegen: Toevoegen = useMemo(
    () => ({ voeg: (groep, items) => voegRef.current(groep, items), standaard: inGroep, kolommen, subKolommen, personen, haalPersonen }),
    [inGroep, kolommen, subKolommen, personen, haalPersonen],
  );

  /** "Toon": je filter, zoekwoord en persoon weg (alleen voor jou), en het item gekozen. */
  const toonAlles = (key: string) => {
    const id = api.data?.rows.find((r) => stableKey(r.id) === key)?.id;
    if (!view || !savedView || !id) return;
    // Filters die de pagina eromheen zet, kun je hier niet weghalen: dan het item zelf.
    if (pageActive) return openItem(id);
    setZoekveld((n) => n + 1);
    setQuery("");
    setPerson(null);
    // Mijn items staat in de weergave zelf: daarvoor naar de Hoofdtabel.
    const naar = view.mine ? tabs.find((x) => !x.mine && x.type === "table") : tab;
    if (naar && naar.key !== tab?.key) chooseTab(naar.key);
    const sleutel = naar?.view?.id ?? naar?.key ?? savedView.id;
    if ((naar?.view?.filters.length || drafts[sleutel]?.filters?.length)) saveDrafts({ ...drafts, [sleutel]: { ...drafts[sleutel], filters: [] } });
    setVast(NIETS_VAST);
    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent(KIES_ITEM, { detail: { rowId: id } })));
  };
  const toonRef = useRef(toonAlles);
  toonRef.current = toonAlles;
  // Eén melding per toevoeging, en alleen als er iets te zeggen is: buiten je filter, of meer regels tegelijk.
  useEffect(() => {
    const nieuw = vast.filter((v) => !v.toevoeging.gemeld);
    for (const toevoeging of new Set(nieuw.map((v) => v.toevoeging))) {
      const items = nieuw.filter((v) => v.toevoeging === toevoeging);
      if (items.length < toevoeging.aantal) continue;
      toevoeging.gemeld = true;
      const weg = items.find((v) => buiten.has(v.key));
      const meer = toevoeging.aantal > 1;
      if (weg) showUndoToast(meer ? t("bordInvoer.regelsBuitenFilter", { n: toevoeging.aantal }) : t("bordInvoer.buitenFilter"), toevoeging.stap, { actions: [{ label: t("bordInvoer.toon"), run: () => toonRef.current(weg.key) }] });
      else if (meer) showUndoToast(t("bordInvoer.regelsGemaakt", { n: toevoeging.aantal }), toevoeging.stap);
    }
  }, [vast, buiten]);
  // Klik je ergens anders, dan gelden je filter en sortering weer.
  const heeftVast = vast.length > 0;
  useEffect(() => {
    if (!heeftVast) return;
    const klik = (e: MouseEvent) => {
      const el = e.target as Element | null;
      if (!el?.isConnected || el.closest(".mb-add-wrap, .mb-new, .toast, .popover, .item-panel, [role=dialog]")) return;
      const key = stableKey(el.closest<HTMLElement>("tr[data-item]")?.dataset.item ?? "");
      const nu = Date.now();
      setVast((cur) => (cur.some((v) => v.key === key) ? cur : cur.filter((v) => nu - v.sinds < 600)));
    };
    document.addEventListener("click", klik);
    return () => document.removeEventListener("click", klik);
  }, [heeftVast]);

  const widths = useMemo(() => ({ ...(schema?.board?.widths ?? {}), ...ownWidths }), [schema?.board?.widths, ownWidths]);
  const chosen = useMemo(() => (selected.size ? visible.filter((r) => selected.has(r.id)) : []), [visible, selected]);
  const shared = useMemo(
    () =>
      schema && data
        ? {
            selected,
            onSelect,
            api,
            schema,
            columns: visibleColumns,
            subColumns,
            subProp,
            hasSubitems: Boolean(subProp),
            people: data.people,
            roCols,
            lockedCols,
            manage: access.manage,
            onRules: setRules,
            buttons: access.buttons,
            subitems,
            expanded,
            onExpand,
            onAddSubitem,
            onMoveSubitem,
            onDelete,
            toevoegen,
            widths,
            onResize: resizeColumn,
            sorts,
            onSort,
            similar,
          }
        : null,
    [selected, onSelect, api, schema, data, visibleColumns, subColumns, subProp, roCols, lockedCols, access.manage, access.buttons, subitems, expanded, onExpand, onAddSubitem, onMoveSubitem, onDelete, toevoegen, widths, resizeColumn, sorts, onSort, similar],
  );

  /**
   * Sneltoetsen (batch 4R, docs/ux-visie.md 3.2). Alleen op een zelfstandig bord (met titelregel): een bord als blok
   * op een pagina laat de toetsen aan de pagina. N maakt een nieuw item, zoals "+ Nieuw item"; op een gekozen cel
   * gaat typen om te bewerken voor, dus daar werkt N na Esc of via Ctrl+K.
   */
  const bordRef = useRef<HTMLDivElement>(null);
  useToetsScope("bord", Boolean(header));
  // J brengt je zonder muis in het raster, op de cel waar je het laatst was (M2). Daarna zijn het de pijltjes; staat de
  // focus al in een cel of een venster, dan is J gewoon een letter.
  useToetsScope("lijst", Boolean(header));
  useCommando("lijst.volgende", (e) => {
    if (e?.key.toLowerCase() !== "j" || document.activeElement?.closest("table, .item-panel, [role=dialog]")) return false;
    const bord = bordRef.current;
    const thuis = bord?.querySelector<HTMLElement>('td[data-r][tabindex="0"]');
    // Begint de groep met een geplaatst item van een ander bord, dan het eerste eigen item: daar kun je iets mee.
    const cel = thuis?.closest(".mb-placed") ? bord?.querySelector<HTMLElement>("tr[data-item] td[data-r]") ?? thuis : thuis;
    cel?.focus();
    return Boolean(cel);
  }, { enabled: Boolean(header) });
  const nieuwMetToets = useRef<() => boolean>(() => false);
  useCommando("lijst.nieuw", () => nieuwMetToets.current(), { enabled: Boolean(header && data?.canEdit) });

  // Ctrl+K kent dit bord: nieuw item in een groep, en status, deadline, toewijzen en groep voor de gekozen items (BO-10).
  useBordPalet({
    aan: Boolean(header), databaseId, naam: data?.title ?? "", api, schema, roCols, roGroups, groupProp, groepen: liveGroups, gekozen: chosen, isSubitem, haalPersonen,
    personen: data?.people ?? NIEMAND, toonPersoon: setPerson, wis: clearSelection,
  });
  const klaar = Boolean(data && computed && schema?.board && groupProp && tab && savedView && view && shared);
  // Op een telefoon opent lang drukken het menu van een item (besluit 32). Pas zodra het bord er staat.
  useLangDrukken(bordRef, ".mb-title", ".mb-item-menu", klaar);

  if (!data || !computed || !schema?.board || !groupProp || !tab || !savedView || !view || !shared) {
    return <div className="mb">{error ? <p className="db-error">{error}</p> : <TableSkeleton rows={5} />}</div>;
  }

  const saveGroups = (options: Option[], opts: { noUndo?: boolean } = {}) =>
    api.saveSchema({ ...schema, properties: schema.properties.map((p) => (p.id === groupProp.id ? { ...p, options } : p)) }, opts);

  const movableGroups = data.canEditSchema ? liveGroups.filter(g => access.manage || !lockedGroups.has(g.id)) : [];
  const reorder = (from: string, to: string) => {
    const next = moveGroup(groups, from, to, access.manage ? [] : access.lockedGroups);
    if (next !== groups) void saveGroups(next);
  };

  const addGroup = () => {
    const used = new Set(groups.map((g) => g.color));
    const color = COLORS.find((c) => !used.has(c) && c !== "gray") ?? "blue";
    void saveGroups([{ id: newId("o"), name: "Nieuwe groep", color }, ...groups]);
  };

  const itemName = itemNameOf(schema);
  const addLabel = itemName.custom ? t("itemnaam.knop", { naam: itemName.cap }) : t("bordkop.nieuwItem");
  /**
   * "+ Nieuw item" en N (besluit 28): een rij bovenaan de eerste groep die je mag aanpassen, met de naam in bewerkstand.
   * Filter je op een groep, dan die. In een andere weergave dan de tabel is er geen rij om in te typen: daar opent het
   * nieuwe item in het paneel.
   */
  const nieuwItem = () => {
    const gefilterd = standaardUitFilter(view, schema, ctx)[groupProp.id];
    const groep = liveGroups.find((g) => g.id === gefilterd && !roGroups.has(g.id)) ?? firstEditableGroup;
    if (!groep) return;
    const titel = itemName.custom ? itemName.cap : t("bordkop.nieuwItem");
    if (view.type !== "table") {
      void api.addRow({ title: titel, props: { ...standaardUitFilter(view, schema, ctx, { persoon: person, alleenLezen: roCols }), [groupProp.id]: groep.id } }, { onTemp: openItem });
      return;
    }
    if (!regroupBy && collapsed.has(groep.id)) toggleCollapsed(groep.id);
    voegToe({ prop: groupProp, id: groep.id }, [{ titel }], true);
  };
  nieuwMetToets.current = () => {
    // Niet vanuit het zijpaneel of een venster: daar hoort de toets bij wat daar open staat.
    if (!data.canEdit || !firstEditableGroup || document.activeElement?.closest(".item-panel, [role=dialog]")) return false;
    nieuwItem();
    return true;
  };

  return (
    <DbExtProvider value={ext}>
      <PrivateContext.Provider value={personal}>
      <PlacementContext.Provider value={!regroupBy && !pageActive && !person && !view.mine && !view.filters.length
        ? { edit: placement.edit, remove: (link) => void removePlacement(link, placement.reload, api, placement.change), links: placement.links.filter(l => !q || l.title.toLowerCase().includes(q)) } : null}>
      <ToolbarSlotProvider value={slot}>
      <div ref={bordRef} className={selected.size ? "mb has-selection" : "mb"} onKeyDown={(e) => {
        // Ctrl+Z met de focus in het bord: de laatste stap van dit bord terug (BO-2).
        if (handleUndoKey(e, api)) return;
        // Laat op een zelfstandig bord de sneltoets voor zoeken de werkplek bereiken.
        if (header && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") return;
        // En ook ?, de G-reeksen, T en N, zolang je niets bewerkt (batch 4R). Wat het raster zelf afhandelt (typen om
        // te bewerken op een gekozen cel) komt hier niet langs.
        const el = e.target as HTMLElement;
        if (header && naarSneltoetsen(e, { tekstveld: isTextField(el), vensterOpen: Boolean(el.closest?.('[aria-haspopup][aria-expanded="true"], [role=dialog]')) })) return;
        e.stopPropagation();
      }}>
        {header && <BoardHeader {...header} onActivity={() => setActivity(true)} onAutomations={() => setAutomations(true)} onArchive={() => setArchiveOpen(true)} archivedCount={Object.values(access.archived ?? {}).reduce((n, x) => n + x, 0)} />}
        {materials}
        <div className="mb-tabs-line" aria-busy={switching || undefined}>
          <ViewTabs
            tabs={tabs}
            active={tab}
            onPick={(x) => switchView(() => chooseTab(x.key))}
            canEdit={Boolean(data.canEditSchema)}
            onAdd={(type) => {
              const v = newBoardView(schema, type);
              void api.saveSchema({ ...schema, views: [...schema.views, v] }, { undoLabel: t("weergave.verwijderd", { naam: v.name }) });
              chooseTab(v.id);
            }}
            onRename={(x, name) => void api.saveSchema({ ...schema, views: schema.views.map((v) => (v.id === x.key ? { ...v, name } : v)) })}
            onDelete={(x) => {
              const { stepId } = api.batch(t("weergave.toegevoegd", { naam: x.label }), () =>
                void api.saveSchema({ ...schema, views: schema.views.filter((v) => v.id !== x.key) }, { undoLabel: t("weergave.toegevoegd", { naam: x.label }) }),
              );
              chooseTab("table");
              showToast(t("weergave.verwijderd", { naam: x.label }), { action: { label: t("ongedaan"), run: () => undoStep(api, stepId, true) } });
            }}
          />
          <span className="mb-tabs-right">
            {!access.manage && (lockedCols.size > 0 || lockedGroups.size > 0) && (
              <span className="tag neutral" title={t("bordkop.afgeschermdUitleg")}>
                <Lock aria-hidden /> <span className="lbl">{t("bordkop.afgeschermd")}</span>
              </span>
            )}
            {/* Zonder titelregel (een bord als blok op een pagina) staat de geschiedenis hier. */}
            {!header && (
              <button type="button" className="btn ghost small" onClick={() => setActivity(true)} title={t("activiteit.bordTitel")}>
                <History aria-hidden /> <span className="lbl">{t("activiteit.bordKort")}</span>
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
              <button type="button" className="btn primary small mb-new-main" aria-label={addLabel} onClick={nieuwItem}>
                <Plus aria-hidden /> <span className="lbl">{addLabel}</span>
              </button>
              <Popover label={t("bordkop.nieuwMeer")} triggerClassName="btn primary small mb-new-more" width={280} trigger={<ChevronDown aria-hidden />}>
                {(close) => (
                  <div className="menu">
                    {data.canEditSchema && (
                      <button type="button" className="menu-item" onClick={() => { close(); addGroup(); if (view.type !== "table") chooseTab("table"); }}>
                        <Layers aria-hidden /> {t("bordkop.nieuweGroep")}
                      </button>
                    )}
                    {view.type === "table" && !regroupBy && !pageActive && !view.mine && !view.filters.length && !person && (
                      <button type="button" className="menu-item" onClick={() => { close(); placement.edit("new"); }}>{t("plaats.titel")}</button>
                    )}
                    <TemplateMenu databaseId={databaseId} schema={schema} canEdit={data.canEdit} schemaEditable={Boolean(data.canEditSchema)} extra={{ [groupProp.id]: firstEditableGroup.id }} onChanged={() => void api.reload(true)} inline />
                  </div>
                )}
              </Popover>
            </span>
          )}
          <BoardSearch key={zoekveld} onQuery={setQuery} toets={Boolean(header)} />
          <BoardTools boardId={databaseId} schema={schema} editable={data.canEdit} locked={access.readOnlyColumns}
            groups={liveGroups.filter(g => !roGroups.has(g.id))} reload={() => void api.reload(true)} />
          {view.type === "table" && <PrivateMenu />}
        {(view.type === "table" || view.type === "board" || view.type === "calendar" || view.type === "timeline") && (
          <Werkbalk
            databaseId={databaseId}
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

        <Suspense fallback={<TableSkeleton rows={5} />}>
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
              saved={tab?.view ?? null}
            />
          )}
          {view.type === "form" && (
            <BoardForm api={api} data={data} schema={schema} rows={visible} me={me} canEditSchema={Boolean(data.canEditSchema)} current={tab?.view ?? null} />
          )}
          {view.type === "board" && <KanbanView api={api} schema={schema} view={view} rows={visible} people={data.people} editable={data.canEdit} ctx={ctx} />}
          {view.type === "calendar" && <CalendarView api={api} schema={schema} view={view} rows={calendarRows} people={data.people} editable={data.canEdit && calendarRows === visible} ctx={ctx} narrow={narrow} />}
        </Suspense>
        {view.type === "table" && regroupBy && regroupRows && [...(regroupBy.options ?? []), { id: "", name: `Zonder ${regroupBy.name.toLowerCase()}`, color: "gray" as const }].map((g) => {
          const rowsIn = regroupRows.get(g.id) ?? [];
          // Zoals in Monday: alleen groepen met items.
          if (!rowsIn.length) return null;
          return (
            <Group
              key={`rg-${g.id}`}
              {...shared}
              group={g}
              groupProp={regroupBy}
              rows={rowsIn}
              deferTable={deferred.has(g.id)}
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
        {view.type === "table" && !regroupBy && liveGroups.map((g) => (
          <Group
            key={g.id}
            {...shared}
            group={g}
            groupProp={groupProp}
            rows={rowsByGroup.get(g.id) ?? EMPTY_ROWS}
            deferTable={deferred.has(g.id)}
            onReorder={movableGroups.length > 1 && movableGroups.includes(g) ? reorder : undefined}
            movableGroups={movableGroups}
            allGroups={liveGroups}
            editable={data.canEdit && !roGroups.has(g.id)}
            schemaEditable={data.canEditSchema && (access.manage || !lockedGroups.has(g.id))}
            locked={lockedGroups.has(g.id)}
            collapsed={collapsed.has(g.id)}
            onToggle={() => toggleCollapsed(g.id)}
            onSaveGroup={(patch) => saveGroups(groups.map((x) => (x.id === g.id ? { ...x, ...patch } : x)))}
            onDeleteGroup={async () => {
              // Een dichte archiefgroep: eerst de items ophalen, anders blijven ze achter zonder groep.
              const unloaded = access.archived?.[g.id] !== undefined ? await api.openGroup(g.id) : [];
              const ids = new Set([...computed.rows.filter((x) => x.props[groupProp.id] === g.id), ...unloaded].map((r) => r.id));
              for (const id of ids) void api.removeRow(id, { undo: false });
              const before = groups;
              await saveGroups(groups.filter((x) => x.id !== g.id), { noUndo: true });
              // R21: één klik terug, groep en items samen (niet stuk voor stuk uit de prullenbak). Ook met Ctrl+Z.
              const stepId = api.remember({
                label: t("ongedaanBord.groep"),
                run: async () => {
                  const cur = api.data?.schema ?? schema;
                  await api.saveSchema({ ...cur, properties: cur.properties.map((p) => (p.id === groupProp.id ? { ...p, options: before } : p)) }, { noUndo: true });
                  for (const id of ids) await restoreDatabaseRow(id);
                  return { restored: ids.size + 1, skipped: 0, reload: true };
                },
              });
              showToast(t("archief.groepVerwijderd", { groep: g.name, n: ids.size }), {
                action: { label: t("ongedaan"), run: () => undoStep(api, stepId) },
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
            allGroups={liveGroups}
            editable={data.canEdit}
            schemaEditable={false}
            locked={false}
            collapsed={collapsed.has("")}
            onToggle={() => toggleCollapsed("")}
            canMoveTo={(id) => data.canEdit && !roGroups.has(id)}
          />
        )}
        {view.type === "table" && !regroupBy && !liveGroups.length && !orphans.length && <p className="muted empty-db">Dit bord heeft nog geen groepen.</p>}

        {view.type === "table" && !regroupBy && data.canEditSchema && (
          <button type="button" className="btn ghost mb-add-group" onClick={addGroup}>
            <Plus aria-hidden /> Nieuwe groep
          </button>
        )}

        {view.type === "table" && chosen.length > 0 && data.canEdit && (
          <BulkBar
            boardId={databaseId}
            api={api}
            rows={chosen}
            columns={columns}
            readOnly={roCols}
            people={data.people}
            groupProp={groupProp}
            groups={regroupBy ? [] : liveGroups.filter((g) => !roGroups.has(g.id))}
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
        {archiveOpen && <ArchiveDialog boardId={databaseId} title={data.title} onClose={() => setArchiveOpen(false)} onChanged={() => void api.reload(true)} />}
        {rules && <RulesDialog boardId={databaseId} target={rules} onClose={() => setRules(null)} onSaved={() => void api.reload()} />}
      </div>
      </ToolbarSlotProvider>
      {placement.editing && <PlacementDialog boardId={databaseId} current={placement.editing} groups={liveGroups.filter(g => !roGroups.has(g.id))}
        itemsIn={(id) => (q ? computed.rows.filter((r) => r.props[groupProp.id] === id && !isSubitem.has(r.id)) : rowsByGroup.get(id)) ?? EMPTY_ROWS}
        onClose={() => placement.edit(null)} reload={placement.reload} api={api} change={placement.change} />}
      </PlacementContext.Provider>
      </PrivateContext.Provider>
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
