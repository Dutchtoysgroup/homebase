"use client";

import { t } from "@/lib/teksten";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleChevronDown,
  Clock,
  Copy,
  Eye,
  Filter as FilterIcon,
  Fingerprint,
  Hash,
  LayoutGrid,
  Link as LinkIcon,
  List,
  ListFilter,
  Loader,
  Lock,
  LockOpen,
  Mail,
  MapPin,
  Paperclip,
  Timer,
  PaintBucket,
  Phone,
  Plus,
  Rows3,
  Search,
  Sigma,
  SlidersHorizontal,
  SquareCheck,
  Table2,
  Trash2,
  Type,
  UserRound,
  Users,
  ArrowUpDown,
  X,
  Kanban,
  CalendarDays,
  ChartGantt,
  ClipboardList,
  Undo2, NotebookText, CalendarCheck } from "lucide-react";
import {
  COLORS,
  COLOR_LABELS,
  NUMBER_FORMATS,
  NUMBER_SUMMARIES,
  NUMBER_SUMMARY_LABELS,
  type NumberSummary,
  PROPERTY_TYPE_GROUPS,
  PROPERTY_TYPE_LABELS,
  ROLLUP_FNS,
  ROLLUP_FN_LABELS,
  STATUS_GROUPS,
  STATUS_GROUP_LABELS,
  VIEW_TYPES,
  VIEW_TYPE_LABELS,
  groupableProperties,
  newId,
  type Color,
  type DbSchema,
  type Filter,
  type FilterOp,
  type Option,
  type Property,
  type PropertyType,
  type View,
  type ViewType,
  isNotesDatabase,
  noteListProperty,
  withoutProperties,
} from "@/lib/db-model";
import { FormulaError, parseFormula, referencedProps } from "@/lib/formula";
import { getDeletedRows, getRelationTargets, propertyUsageAction, restoreDatabaseRow } from "@/app/actions";
import type { PropertyUse } from "@/lib/property-usage";
import { defaultForm } from "./FormView";
import { Popover } from "./Popover";
import type { People } from "./cells";
import { useDbExt } from "./context";

// ---------------------------------------------------------------------------------------------
// Typen
// ---------------------------------------------------------------------------------------------

export const TYPE_ICONS: Record<PropertyType, typeof Type> = {
  text: Type,
  number: Hash,
  select: CircleChevronDown,
  multiSelect: List,
  status: Loader,
  date: Calendar,
  person: Users,
  checkbox: SquareCheck,
  url: LinkIcon,
  phone: Phone,
  email: Mail,
  place: MapPin,
  files: Paperclip,
  timeTracking: Timer,
  relation: ArrowUpRight,
  rollup: Search,
  formula: Sigma,
  id: Fingerprint,
  createdTime: Clock,
  lastEditedTime: Clock,
  completedTime: CalendarCheck,
  createdBy: UserRound,
  lastEditedBy: UserRound,
};

const TYPE_HINTS: Partial<Record<PropertyType, string>> = {
  relation: "Koppel rijen aan rijen in een andere database",
  rollup: "Tel of reken met velden van gekoppelde rijen",
  formula: "Reken met andere velden, zoals prop(\"Prijs\") * 2",
  id: "Oplopend nummer per rij, zoals TAAK-12",
  place: "Adres, opent in Google Maps",
};

function TypePicker({ value, onPick }: { value?: PropertyType; onPick: (t: PropertyType) => void }) {
  const [q, setQ] = useState("");
  const match = (t: PropertyType) => !q || PROPERTY_TYPE_LABELS[t].toLowerCase().includes(q.toLowerCase());
  return (
    <div className="type-picker">
      <div className="pop-search"><Search aria-hidden /><input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" className="pop-input" placeholder="Type zoeken" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Type zoeken" /></div>
      {PROPERTY_TYPE_GROUPS.map((g) => {
        const types = g.types.filter(match);
        if (!types.length) return null;
        return (
          <div key={g.label} className="type-group">
            <div className="type-grid">
              {types.map((t) => {
                const Icon = TYPE_ICONS[t];
                return (
                  <button key={t} type="button" className={"type-option" + (value === t ? " active" : "")} onClick={() => onPick(t)} title={TYPE_HINTS[t]}>
                    <Icon aria-hidden /> {PROPERTY_TYPE_LABELS[t]}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Start-instellingen voor een nieuw veld van dit type. */
function initialFor(type: PropertyType): Partial<Property> {
  if (type === "select" || type === "multiSelect") return { options: [] };
  if (type === "status")
    return {
      options: [
        { id: newId("o"), name: "Te doen", color: "gray", group: "todo" },
        { id: newId("o"), name: "Bezig", color: "blue", group: "doing" },
        { id: newId("o"), name: "Klaar", color: "green", group: "done" },
      ] satisfies Option[],
    };
  if (type === "formula") return { formula: { expression: "" } };
  return {};
}

// ---------------------------------------------------------------------------------------------
// Instellingen per veldtype (relatie, samentelling, formule, ID, getal)
// ---------------------------------------------------------------------------------------------

function useRelationTargets(enabled: boolean) {
  const [targets, setTargets] = useState<{ id: string; title: string; spaceName: string }[] | null>(null);
  useEffect(() => {
    if (enabled && !targets) getRelationTargets().then(setTargets, () => setTargets([]));
  }, [enabled, targets]);
  return targets;
}

/** `live`: elke geldige wijziging meteen doorgeven (bij een nieuw veld, dat nog niet wordt opgeslagen). */
export function PropertyConfig({ property, schema, onChange, live = false }: { property: Property; schema: DbSchema; onChange: (patch: Partial<Property>) => void; live?: boolean }) {
  const { related, databaseId } = useDbExt();
  const targets = useRelationTargets(property.type === "relation");

  if (property.type === "number") {
    return (
      <>
        <label>
          {t("getal.tonenAls")}
          <select value={property.numberFormat ?? "plain"} onChange={(e) => onChange({ numberFormat: e.target.value as Property["numberFormat"] })}>
            {NUMBER_FORMATS.map((f) => <option key={f} value={f}>{f === "plain" ? "Getal" : f === "euro" ? "Euro (€)" : "Procent (%)"}</option>)}
          </select>
        </label>
        {(property.numberFormat ?? "plain") === "plain" && (
          <label>
            {t("getal.eenheid")}
            <input
              autoComplete="off"
              data-1p-ignore
              maxLength={12}
              placeholder={t("getal.eenheidVoorbeeld")}
              defaultValue={property.numberUnit ?? ""}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v !== (property.numberUnit ?? "")) onChange({ numberUnit: v || undefined });
              }}
              onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
            />
          </label>
        )}
        <label>
          {t("getal.samenvatting")}
          <select value={property.numberSummary ?? "sum"} onChange={(e) => onChange({ numberSummary: e.target.value as NumberSummary })}>
            {NUMBER_SUMMARIES.map((f) => <option key={f} value={f}>{NUMBER_SUMMARY_LABELS[f]}</option>)}
          </select>
        </label>
      </>
    );
  }
  if (property.type === "relation") {
    return (
      <label>
        Gekoppeld aan
        <select value={property.relation?.databaseId ?? ""} onChange={(e) => e.target.value && onChange({ relation: { databaseId: e.target.value } })}>
          <option value="">{targets ? "Kies een database…" : "Laden…"}</option>
          {databaseId && <option value={databaseId}>Deze database</option>}
          {(targets ?? []).filter((t) => t.id !== databaseId).map((t) => <option key={t.id} value={t.id}>{t.title} · {t.spaceName}</option>)}
        </select>
      </label>
    );
  }
  if (property.type === "rollup") {
    const relations = schema.properties.filter((p) => p.type === "relation" && p.relation);
    const relProp = relations.find((p) => p.id === property.rollup?.relation) ?? relations[0];
    const target = relProp?.relation && related[relProp.relation.databaseId];
    if (!relations.length) return <p className="muted pop-note">Voeg eerst een Relatie-veld toe; een samentelling rekent met de gekoppelde rijen.</p>;
    const cfg = { relation: relProp!.id, target: property.rollup?.target ?? "title", fn: property.rollup?.fn ?? "count", ...(property.rollup?.onlyOpen ? { onlyOpen: true } : {}) };
    const targetProp = target?.schema.properties.find((p) => p.id === cfg.target);
    return (
      <>
        <label>
          Via relatie
          <select value={cfg.relation} onChange={(e) => onChange({ rollup: { ...cfg, relation: e.target.value, target: "title" } })}>
            {relations.map((p) => <option key={p.id} value={p.id}>{p.subitems ? "Subitems" : p.name}</option>)}
          </select>
        </label>
        <label>
          Veld
          <select value={cfg.target} onChange={(e) => onChange({ rollup: { ...cfg, target: e.target.value } })} disabled={!target}>
            <option value="title">Naam</option>
            {(target?.schema.properties ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {!target && <span className="muted pop-note">Sla de relatie eerst op, of je hebt geen toegang tot die database.</span>}
        </label>
        <label>
          Berekening
          <select value={cfg.fn} onChange={(e) => onChange({ rollup: { ...cfg, fn: e.target.value as (typeof ROLLUP_FNS)[number] } })}>
            {ROLLUP_FNS.map((f) => <option key={f} value={f}>{ROLLUP_FN_LABELS[f]}</option>)}
          </select>
          {targetProp?.type === "date" && (cfg.fn === "min" || cfg.fn === "max") && (
            <span className="muted pop-note">{cfg.fn === "min" ? "De vroegste datum, bijvoorbeeld de volgende deadline." : "De laatste datum."}</span>
          )}
        </label>
        <label className="row-check">
          <input
            type="checkbox"
            checked={Boolean(cfg.onlyOpen)}
            onChange={(e) => {
              const { onlyOpen: _drop, ...rest } = cfg;
              void _drop;
              onChange({ rollup: e.target.checked ? { ...rest, onlyOpen: true } : rest });
            }}
          />
          Alleen open rijen (niet klaar of gestopt)
        </label>
      </>
    );
  }
  if (property.type === "formula") return <FormulaEditor property={property} schema={schema} onChange={onChange} live={live} />;
  if (property.type === "id") {
    return (
      <label>
        Voorvoegsel (optioneel)
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" className="pop-input" defaultValue={property.idPrefix ?? ""} maxLength={10} placeholder="Bijvoorbeeld TAAK" onBlur={(e) => onChange({ idPrefix: e.target.value.trim().toUpperCase() || undefined })} />
      </label>
    );
  }
  return null;
}

function FormulaEditor({ property, schema, onChange, live }: { property: Property; schema: DbSchema; onChange: (patch: Partial<Property>) => void; live: boolean }) {
  const [draft, setDraft] = useState(property.formula?.expression ?? "");
  const check = useMemo(() => {
    if (!draft.trim()) return { ok: false, msg: "Typ een formule." };
    try {
      const names = new Set(schema.properties.map((p) => p.name.toLowerCase()));
      const unknown = [...referencedProps(parseFormula(draft))].filter((n) => !names.has(n.toLowerCase()) && !["naam", "titel"].includes(n.toLowerCase()));
      return unknown.length ? { ok: false, msg: `Onbekend veld: ${unknown.join(", ")}` } : { ok: true, msg: "Klopt." };
    } catch (e) {
      return { ok: false, msg: e instanceof FormulaError ? e.message : "De formule klopt niet." };
    }
  }, [draft, schema]);
  useEffect(() => {
    if (live) onChange({ formula: { expression: check.ok ? draft : "" } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, draft, check.ok]);
  return (
    <div className="formula-editor">
      <label>
        Formule
        <textarea
          className="pop-input formula-input"
          rows={3}
          value={draft}
          spellCheck={false}
          placeholder='prop("Prijs") * prop("Aantal")'
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => !live && check.ok && draft !== property.formula?.expression && onChange({ formula: { expression: draft } })}
        />
      </label>
      <span className={"pop-note " + (check.ok ? "ok" : "muted")} role="status">{check.msg}</span>
      <div className="formula-props">
        {schema.properties.filter((p) => p.id !== property.id).map((p) => (
          <button key={p.id} type="button" className="chip c-gray" onClick={() => setDraft((d) => `${d}${d && !d.endsWith(" ") ? " " : ""}prop("${p.name}")`)}>{p.name}</button>
        ))}
      </div>
      <details className="pop-note muted">
        <summary>Functies</summary>
        if(a, b, c) · concat(…) · length · contains · empty · round(x, 2) · min · max · sum · today() · now() ·
        dateAdd(d, 1, &quot;days&quot;) · dateBetween(a, b, &quot;days&quot;) · year · month · day · and · or · not
      </details>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Veld toevoegen en veldmenu
// ---------------------------------------------------------------------------------------------

export function AddPropertyButton({ schema, view, onSave }: { schema: DbSchema; view: View; onSave: (s: DbSchema) => void }) {
  return (
    <Popover label="Veld toevoegen" trigger={<Plus size={15} aria-hidden />} triggerClassName="add-col" width={340}>
      {(close) => <NewPropertyForm schema={schema} view={view} onSave={(s) => { onSave(s); close(); }} />}
    </Popover>
  );
}

function NewPropertyForm({ schema, view, onSave }: { schema: DbSchema; view: View; onSave: (s: DbSchema) => void }) {
  const [draft, setDraft] = useState<Property | null>(null);
  if (!draft) {
    return <TypePicker onPick={(type) => setDraft({ id: newId("p"), name: PROPERTY_TYPE_LABELS[type], type, ...initialFor(type) })} />;
  }
  const Icon = TYPE_ICONS[draft.type];
  const ready =
    (draft.type !== "relation" || draft.relation) &&
    (draft.type !== "rollup" || draft.rollup || schema.properties.some((p) => p.type === "relation")) &&
    (draft.type !== "formula" || Boolean(draft.formula?.expression.trim()));
  return (
    <form
      className="pop-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        let prop = draft;
        if (prop.type === "rollup" && !prop.rollup) {
          const rel = schema.properties.find((p) => p.type === "relation");
          prop = { ...prop, rollup: { relation: rel!.id, target: "title", fn: "count" } };
        }
        // Ook zichtbaar maken in deze weergave als die een vaste lijst velden heeft.
        const views = schema.views.map((v) => (v.id === view.id && v.visible ? { ...v, visible: [...v.visible, prop.id] } : v));
        onSave({ ...schema, properties: [...schema.properties, prop], views });
      }}
    >
      <button type="button" className="btn ghost small" onClick={() => setDraft(null)}><ChevronLeft aria-hidden /> <Icon aria-hidden /> {PROPERTY_TYPE_LABELS[draft.type]}</button>
      <label>
        Naam
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" className="pop-input" value={draft.name} autoFocus onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
      </label>
      <PropertyConfig property={draft} schema={schema} live onChange={(patch) => setDraft((d) => (d ? { ...d, ...patch } : d))} />
      <button className="btn primary" type="submit" disabled={!ready}>Toevoegen</button>
    </form>
  );
}

/** Een veld weghalen, met alles wat er in dit schema naar wees (zie withoutProperties). */
export function removeProperty(schema: DbSchema, id: string): DbSchema {
  return withoutProperties(schema, [id]);
}

export function PropertyEditor({ property, schema, view, onSave, close }: { property: Property; schema: DbSchema; view?: View; onSave: (s: DbSchema) => void; close?: () => void }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { databaseId } = useDbExt();
  // R41: bij de eerste klik op Verwijderen ophalen wat er van dit veld afhangt.
  const [uses, setUses] = useState<PropertyUse[] | null>(null);
  const askDelete = () => {
    setConfirmDelete(true);
    if (databaseId) propertyUsageAction(databaseId, property.id).then(setUses, () => setUses([]));
    else setUses([]);
  };
  const blocked = uses?.some((u) => u.kind === "board") ?? false;
  const update = (patch: Partial<Property>) => onSave({ ...schema, properties: schema.properties.map((p) => (p.id === property.id ? { ...p, ...patch } : p)) });
  const updateOption = (id: string, patch: Partial<Option>) => update({ options: (property.options ?? []).map((o) => (o.id === id ? { ...o, ...patch } : o)) });
  const hasOptions = property.type === "select" || property.type === "multiSelect" || property.type === "status";
  const Icon = TYPE_ICONS[property.type];
  return (
    <div className="pop-form">
      <label>
        Naam
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" className="pop-input" defaultValue={property.name} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== property.name && update({ name: e.target.value.trim() })} />
      </label>
      <p className="muted pop-note"><Icon className="inline-icon" aria-hidden />{PROPERTY_TYPE_LABELS[property.type]}</p>
      <PropertyConfig property={property} schema={schema} onChange={update} />
      {hasOptions && (
        <div className="opt-editor">
          <strong>Keuzes</strong>
          {(property.options ?? []).map((o) => (
            <div key={o.id} className="opt-edit-row">
              <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" className="pop-input" defaultValue={o.name} aria-label="Naam van de keuze" onBlur={(e) => e.target.value.trim() && updateOption(o.id, { name: e.target.value.trim() })} />
              <select aria-label="Kleur" value={o.color} onChange={(e) => updateOption(o.id, { color: e.target.value as Option["color"] })}>
                {COLORS.map((c) => <option key={c} value={c}>{COLOR_LABELS[c]}</option>)}
              </select>
              {property.type === "status" && (
                <select aria-label="Groep" value={o.group ?? "todo"} onChange={(e) => updateOption(o.id, { group: e.target.value as Option["group"] })}>
                  {STATUS_GROUPS.map((g) => <option key={g} value={g}>{STATUS_GROUP_LABELS[g]}</option>)}
                </select>
              )}
              <button type="button" className="icon-btn" aria-label={`Keuze ${o.name} verwijderen`} onClick={() => update({ options: (property.options ?? []).filter((x) => x.id !== o.id), ...(property.defaultOption === o.id ? { defaultOption: undefined } : {}) })}>
                <X aria-hidden />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn ghost"
            onClick={() => update({ options: [...(property.options ?? []), { id: newId("o"), name: "Nieuwe keuze", color: "gray", ...(property.type === "status" ? { group: "todo" as const } : {}) }] })}
          >
            + Keuze
          </button>
          {(property.type === "select" || property.type === "status") && (
            <label>
              Standaard voor nieuwe rijen
              <select value={property.defaultOption ?? ""} onChange={(e) => update({ defaultOption: e.target.value || undefined })}>
                <option value="">{property.type === "status" ? "Eerste keuze in Te doen" : "Leeg"}</option>
                {(property.options ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </label>
          )}
          {property.type === "status" && <p className="muted pop-note">Keuzes in de groep &quot;Klaar&quot; tellen als afgerond in Notities &amp; taken.</p>}
        </div>
      )}
      {view && (
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            const visible = (view.visible ?? schema.properties.map((p) => p.id)).filter((id) => id !== property.id);
            onSave({ ...schema, views: schema.views.map((v) => (v.id === view.id ? { ...v, visible } : v)) });
            close?.();
          }}
        >
          <Eye aria-hidden /> Verbergen in deze weergave
        </button>
      )}
      {confirmDelete && (
        <div className="prop-usage" role="status">
          {uses === null ? (
            <p className="muted pop-note">Even kijken wat dit veld gebruikt…</p>
          ) : uses.length ? (
            <>
              <p className="pop-note"><strong>Dit veld wordt gebruikt:</strong></p>
              <ul>{uses.map((u, i) => <li key={i}>{u.text}</li>)}</ul>
              <p className="muted pop-note">
                {blocked
                  ? "Kies eerst een andere kolom voor de groepen."
                  : "Filters, sorteringen en formuliervragen met dit veld verdwijnen; automatiseringen die het gebruiken, gaan uit. Formules en samentellingen tonen daarna niets meer."}
              </p>
            </>
          ) : (
            <p className="muted pop-note">Nergens anders gebruikt.</p>
          )}
        </div>
      )}
      <button
        type="button"
        className="btn danger"
        disabled={confirmDelete && (uses === null || blocked)}
        onClick={() => {
          if (!confirmDelete) return askDelete();
          onSave(removeProperty(schema, property.id));
          close?.();
        }}
      >
        <Trash2 aria-hidden /> {confirmDelete ? "Zeker weten? Klik nog eens" : "Veld verwijderen"}
      </button>
    </div>
  );
}

export function PropertyHeader({ property, schema, view, editable, onSave }: { property: Property; schema: DbSchema; view: View; editable: boolean; onSave: (s: DbSchema) => void }) {
  const Icon = TYPE_ICONS[property.type];
  const label = <span className="th-label"><Icon className="th-icon" aria-hidden />{property.name}</span>;
  if (!editable) return label;
  return (
    <Popover label={`Veld ${property.name}`} trigger={label} triggerClassName="th-button" width={320}>
      {(close) => <PropertyEditor property={property} schema={schema} view={view} onSave={onSave} close={close} />}
    </Popover>
  );
}

// ---------------------------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------------------------

const OP_LABELS: Record<FilterOp, string> = {
  contains: "bevat",
  notContains: "bevat niet",
  is: "is",
  isNot: "is niet",
  isEmpty: "is leeg",
  isNotEmpty: "is niet leeg",
  eq: "is gelijk aan",
  gt: "is groter dan",
  lt: "is kleiner dan",
  checked: "is aangevinkt",
  unchecked: "is niet aangevinkt",
  today: "is vandaag",
  overdue: "is verlopen",
  next7: "in de komende 7 dagen",
  thisWeek: "is deze week",
  onOrBeforeToday: "is vandaag of eerder",
  isMe: "ben ik",
  notDone: "is nog open",
  done: "is klaar",
  isAnyOf: "is een van",
  isNoneOf: "is geen van",
  inGroup: "valt in groep",
};

function opsFor(type: PropertyType | "title"): FilterOp[] {
  switch (type) {
    case "title":
    case "text":
    case "url":
    case "phone":
    case "email":
    case "place":
      return ["contains", "notContains", "isEmpty", "isNotEmpty"];
    case "number":
    case "id":
    case "rollup":
      return ["eq", "gt", "lt", "isEmpty", "isNotEmpty"];
    case "formula":
      return ["contains", "notContains", "eq", "gt", "lt", "checked", "unchecked", "isEmpty", "isNotEmpty"];
    case "select":
      return ["is", "isNot", "isAnyOf", "isNoneOf", "isEmpty", "isNotEmpty"];
    case "status":
      return ["notDone", "done", "inGroup", "is", "isNot", "isAnyOf", "isNoneOf"];
    case "multiSelect":
      return ["contains", "notContains", "isAnyOf", "isNoneOf", "isEmpty", "isNotEmpty"];
    case "relation":
      return ["contains", "notContains", "isEmpty", "isNotEmpty"];
    case "files":
    case "timeTracking":
      return ["isEmpty", "isNotEmpty"];
    case "date":
    case "createdTime":
    case "lastEditedTime":
    case "completedTime":
      return ["today", "onOrBeforeToday", "overdue", "thisWeek", "next7", "isEmpty", "isNotEmpty"];
    case "person":
    case "createdBy":
    case "lastEditedBy":
      return ["isMe", "contains", "isEmpty", "isNotEmpty"];
    case "checkbox":
      return ["checked", "unchecked"];
  }
}

const NEEDS_VALUE: FilterOp[] = ["contains", "notContains", "is", "isNot", "eq", "gt", "lt"];

export function FilterRow({ filter, schema, people, onChange, onRemove, extra }: { filter: Filter; schema: DbSchema; people: People; onChange: (f: Filter) => void; onRemove: () => void; extra?: ReactNode }) {
  const { related } = useDbExt();
  const prop = schema.properties.find((p) => p.id === filter.property);
  const type = filter.property === "title" ? "title" : (prop?.type ?? "text");
  const ops = opsFor(type);
  const relRows = prop?.type === "relation" && prop.relation ? related[prop.relation.databaseId]?.rows : undefined;
  const numeric = prop && ["number", "id", "rollup"].includes(prop.type);
  return (
    <div className="filter-row">
      <select
        aria-label="Veld"
        value={filter.property}
        onChange={(e) => {
          const p = schema.properties.find((x) => x.id === e.target.value);
          onChange({ ...filter, property: e.target.value, op: opsFor(e.target.value === "title" ? "title" : (p?.type ?? "text"))[0], value: undefined });
        }}
      >
        <option value="title">Naam</option>
        {schema.properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <select aria-label="Voorwaarde" value={filter.op} onChange={(e) => onChange({ ...filter, op: e.target.value as FilterOp, value: undefined })}>
        {ops.map((op) => <option key={op} value={op}>{OP_LABELS[op]}</option>)}
      </select>
      {(filter.op === "isAnyOf" || filter.op === "isNoneOf") && prop?.options && (
        <MultiOptionPicker options={prop.options} value={Array.isArray(filter.value) ? (filter.value as string[]) : []} onChange={(value) => onChange({ ...filter, value })} />
      )}
      {filter.op === "inGroup" && (
        <select aria-label="Groep" value={String(filter.value ?? "")} onChange={(e) => onChange({ ...filter, value: e.target.value })}>
          <option value="">Kies…</option>
          {STATUS_GROUPS.map((g) => <option key={g} value={g}>{STATUS_GROUP_LABELS[g]}</option>)}
        </select>
      )}
      {NEEDS_VALUE.includes(filter.op) &&
        (prop && (prop.type === "select" || prop.type === "status" || prop.type === "multiSelect") ? (
          <select aria-label="Waarde" value={String(filter.value ?? "")} onChange={(e) => onChange({ ...filter, value: e.target.value })}>
            <option value="">Kies…</option>
            {prop.options?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        ) : prop && ["person", "createdBy", "lastEditedBy"].includes(prop.type) ? (
          <select aria-label="Waarde" value={String(filter.value ?? "")} onChange={(e) => onChange({ ...filter, value: e.target.value })}>
            <option value="">Kies…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        ) : relRows ? (
          <select aria-label="Waarde" value={String(filter.value ?? "")} onChange={(e) => onChange({ ...filter, value: e.target.value })}>
            <option value="">Kies…</option>
            {relRows.map((r) => <option key={r.id} value={r.id}>{r.title || "Naamloos"}</option>)}
          </select>
        ) : (
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
            className="pop-input"
            aria-label="Waarde"
            inputMode={numeric || filter.op === "eq" || filter.op === "gt" || filter.op === "lt" ? "decimal" : undefined}
            defaultValue={String(filter.value ?? "")}
            onBlur={(e) => onChange({ ...filter, value: ["eq", "gt", "lt"].includes(filter.op) ? Number(e.target.value.replace(",", ".")) : e.target.value })}
          />
        ))}
      {extra}
      <button type="button" className="icon-btn" aria-label="Verwijderen" onClick={onRemove}><X aria-hidden /></button>
    </div>
  );
}

/** Meerdere keuzes aanvinken, voor "is een van" en "is geen van". */
function MultiOptionPicker({ options, value, onChange }: { options: Option[]; value: string[]; onChange: (value: string[]) => void }) {
  const label = value.length === 0 ? "Kies…" : value.length === 1 ? (options.find((o) => o.id === value[0])?.name ?? "1 keuze") : `${value.length} keuzes`;
  return (
    <details className="multi-pick">
      <summary className="pop-input" aria-label="Waarden">{label}</summary>
      <div className="multi-pick-list" role="group" aria-label="Keuzes">
        {options.map((o) => (
          <label key={o.id} className="multi-pick-item">
            <input
              type="checkbox"
              checked={value.includes(o.id)}
              onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((x) => x !== o.id))}
            />
            <span className={`chip c-${o.color}`}>{o.name}</span>
          </label>
        ))}
      </div>
    </details>
  );
}

// ---------------------------------------------------------------------------------------------
// Weergave-instellingen, als menu met submenu's (zoals in Notion)
// ---------------------------------------------------------------------------------------------

type Panel = "main" | "layout" | "visibility" | "filter" | "sort" | "group" | "color" | "fields" | "field" | "deleted" | "deletedViews";

const VIEW_ICONS: Record<ViewType, typeof Table2> = { table: Table2, board: Kanban, calendar: CalendarDays, timeline: ChartGantt, list: Rows3, gallery: LayoutGrid, form: ClipboardList, ticktick: NotebookText };

function MenuItem({ icon: Icon, label, hint, onClick, danger }: { icon: typeof Table2; label: string; hint?: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" className={"menu-item" + (danger ? " danger" : "")} onClick={onClick}>
      <Icon aria-hidden />
      <span className="menu-label">{label}</span>
      {hint !== undefined && <span className="menu-hint">{hint}</span>}
      {hint !== undefined && <ChevronRight className="menu-chevron" aria-hidden />}
    </button>
  );
}

function Sub({ title, back, children }: { title: string; back: () => void; children: ReactNode }) {
  return (
    <div className="menu-sub">
      <button type="button" className="menu-back" onClick={back}><ChevronLeft aria-hidden /> {title}</button>
      <div className="pop-form">{children}</div>
    </div>
  );
}

export function ViewSettings({
  schema,
  view,
  people,
  databaseId,
  schemaEditable,
  databaseTitle,
  canManage,
  onSave,
  onDuplicate,
  onDeleteView,
  onRestoreView,
  onRestored,
}: {
  schema: DbSchema;
  view: View;
  people: People;
  databaseId: string;
  schemaEditable: boolean;
  /** Voor de TickTick-weergave, die alleen bij notitiedatabases wordt aangeboden. */
  databaseTitle?: string;
  canManage: boolean;
  onSave: (s: DbSchema) => void;
  onDuplicate: (s: DbSchema, viewId: string) => void;
  onDeleteView: (view: View) => void;
  onRestoreView: (view: View) => void;
  onRestored: () => void;
}) {
  const [panel, setPanel] = useState<Panel>("main");
  const [fieldId, setFieldId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);
  const [deleted, setDeleted] = useState<{ id: string; title: string; deletedAt: Date | null }[] | null>(null);
  const setView = (patch: Partial<View>) => onSave({ ...schema, views: schema.views.map((v) => (v.id === view.id ? { ...v, ...patch } : v)) });
  const groupable = groupableProperties(schema);
  const dates = schema.properties.filter((p) => ["date", "createdTime", "lastEditedTime", "completedTime"].includes(p.type));
  const visible = view.visible ?? schema.properties.map((p) => p.id);
  const reset = () => { setPanel("main"); setConfirmDelete(false); setCopied(false); };
  const ro = !schemaEditable;

  return (
    <Popover label="Weergave instellen" trigger={<><SlidersHorizontal aria-hidden /> Weergave</>} triggerClassName="btn ghost small" width={330} onClose={reset}>
      {(close) => {
        if (panel === "layout")
          return (
            <Sub title="Lay-out" back={() => setPanel("main")}>
              <div className="layout-grid">
                {VIEW_TYPES.filter((t) => t !== "ticktick" || view.type === t || isNotesDatabase(databaseTitle)).map((t) => {
                  const Icon = VIEW_ICONS[t];
                  return (
                    <button
                      key={t}
                      type="button"
                      className={"layout-option" + (view.type === t ? " active" : "")}
                      disabled={ro}
                      onClick={() =>
                        setView({
                          type: t,
                          ...(t === "board" && !view.groupBy ? { groupBy: groupable[0]?.id ?? null } : {}),
                          ...((t === "calendar" || t === "timeline") && !view.dateProperty ? { dateProperty: dates[0]?.id ?? null } : {}),
                          ...(t === "form" && !view.form ? { form: defaultForm(schema, "") } : {}),
                          ...(t === "ticktick" && !schema.properties.some((p) => p.id === view.groupBy && p.type === "select")
                            ? { groupBy: schema.properties.find((p) => p.type === "select")?.id ?? null }
                            : {}),
                        })
                      }
                    >
                      <Icon aria-hidden /> {VIEW_TYPE_LABELS[t]}
                    </button>
                  );
                })}
              </div>
              {view.type === "ticktick" && (
                <label>
                  Lijsten op basis van
                  <select value={noteListProperty(schema, view)?.id ?? ""} disabled={ro} onChange={(e) => setView({ groupBy: e.target.value || null })}>
                    {schema.properties.filter((p) => p.type === "select").map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  {!schema.properties.some((p) => p.type === "select") && <span className="muted pop-note">Voeg eerst een veld van het type Keuze toe; de opties worden de lijsten.</span>}
                </label>
              )}
              {view.type === "timeline" && (
                <>
                  <label>
                    Datumveld (begin en eind)
                    <select value={view.dateProperty ?? ""} disabled={ro} onChange={(e) => setView({ dateProperty: e.target.value || null })}>
                      {dates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    {!dates.length && <span className="muted pop-note">Voeg eerst een veld van het type Datum toe.</span>}
                  </label>
                  <label>
                    Kleur van de balken
                    <select value={view.groupBy ?? ""} disabled={ro} onChange={(e) => setView({ groupBy: e.target.value || null })}>
                      <option value="">Geen</option>
                      {schema.properties.filter((p) => p.type === "select" || p.type === "status").map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                </>
              )}
              {view.type === "calendar" && (
                <>
                  <label>
                    Datumveld
                    <select value={view.dateProperty ?? ""} disabled={ro} onChange={(e) => setView({ dateProperty: e.target.value || null })}>
                      {dates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    {!dates.length && <span className="muted pop-note">Voeg eerst een veld van het type Datum toe.</span>}
                  </label>
                  <div className="row">
                    <label>
                      Bereik
                      <select value={view.calendarRange ?? "month"} disabled={ro} onChange={(e) => setView({ calendarRange: e.target.value as "week" | "month" })}>
                        <option value="week">Week</option>
                        <option value="month">Maand</option>
                      </select>
                    </label>
                    <label className="row-check">
                      <input type="checkbox" checked={view.showWeekends !== false} disabled={ro} onChange={(e) => setView({ showWeekends: e.target.checked })} />
                      Weekend tonen
                    </label>
                  </div>
                </>
              )}
            </Sub>
          );
        if (panel === "visibility")
          return (
            <Sub title="Zichtbaarheid van eigenschappen" back={() => setPanel("main")}>
              {visible.map((id, i) => {
                const p = schema.properties.find((x) => x.id === id);
                if (!p) return null;
                const Icon = TYPE_ICONS[p.type];
                return (
                  <div key={id} className="vis-row">
                    <Icon aria-hidden /> <span className="grow">{p.name}</span>
                    <button type="button" className="icon-btn" aria-label={`${p.name} omhoog`} disabled={ro || i === 0} onClick={() => { const v = [...visible]; [v[i - 1], v[i]] = [v[i], v[i - 1]]; setView({ visible: v }); }}><ChevronUp aria-hidden /></button>
                    <button type="button" className="icon-btn" aria-label={`${p.name} omlaag`} disabled={ro || i === visible.length - 1} onClick={() => { const v = [...visible]; [v[i + 1], v[i]] = [v[i], v[i + 1]]; setView({ visible: v }); }}><ChevronDown aria-hidden /></button>
                    <button type="button" className="icon-btn" aria-label={`${p.name} verbergen`} disabled={ro} onClick={() => setView({ visible: visible.filter((x) => x !== id) })}><Eye aria-hidden /></button>
                  </div>
                );
              })}
              {schema.properties.filter((p) => !visible.includes(p.id)).length > 0 && <strong className="pop-note">Verborgen</strong>}
              {schema.properties.filter((p) => !visible.includes(p.id)).map((p) => {
                const Icon = TYPE_ICONS[p.type];
                return (
                  <div key={p.id} className="vis-row muted">
                    <Icon aria-hidden /> <span className="grow">{p.name}</span>
                    <button type="button" className="btn ghost small" disabled={ro} onClick={() => setView({ visible: [...visible, p.id] })}>Tonen</button>
                  </div>
                );
              })}
            </Sub>
          );
        if (panel === "filter")
          return (
            <Sub title="Filter" back={() => setPanel("main")}>
              {view.filters.map((f, i) => (
                <FilterRow key={i} filter={f} schema={schema} people={people} onChange={(nf) => setView({ filters: view.filters.map((x, j) => (j === i ? nf : x)) })} onRemove={() => setView({ filters: view.filters.filter((_, j) => j !== i) })} />
              ))}
              <button type="button" className="btn ghost small" disabled={ro} onClick={() => setView({ filters: [...view.filters, { property: "title", op: "contains", value: "" }] })}>+ Filter</button>
            </Sub>
          );
        if (panel === "sort")
          return (
            <Sub title="Sorteren" back={() => setPanel("main")}>
              {view.sorts.map((s, i) => (
                <div key={i} className="filter-row">
                  <select aria-label="Sorteren op" value={s.property} onChange={(e) => setView({ sorts: view.sorts.map((x, j) => (j === i ? { ...x, property: e.target.value } : x)) })}>
                    <option value="title">Naam</option>
                    {schema.properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <select aria-label="Richting" value={s.dir} onChange={(e) => setView({ sorts: view.sorts.map((x, j) => (j === i ? { ...x, dir: e.target.value as "asc" | "desc" } : x)) })}>
                    <option value="asc">Oplopend</option>
                    <option value="desc">Aflopend</option>
                  </select>
                  <button type="button" className="icon-btn" aria-label="Sortering verwijderen" onClick={() => setView({ sorts: view.sorts.filter((_, j) => j !== i) })}><X aria-hidden /></button>
                </div>
              ))}
              <button type="button" className="btn ghost small" disabled={ro} onClick={() => setView({ sorts: [...view.sorts, { property: "title", dir: "asc" }] })}>+ Sortering</button>
            </Sub>
          );
        if (panel === "group")
          return (
            <Sub title="Groep" back={() => setPanel("main")}>
              <label>
                {view.type === "board" ? "Kolommen op basis van" : "Groeperen op"}
                <select value={view.groupBy ?? ""} disabled={ro} onChange={(e) => setView({ groupBy: e.target.value || null })}>
                  {view.type !== "board" && <option value="">Niet groeperen</option>}
                  {groupable.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              {!groupable.length && <span className="muted pop-note">Groeperen kan op Keuze, Meerkeuze, Status, Persoon of Vinkje.</span>}
              {view.type !== "table" && view.type !== "board" && <span className="muted pop-note">Groeperen werkt in de tabel en op het bord.</span>}
            </Sub>
          );
        if (panel === "color")
          return (
            <Sub title="Voorwaardelijke kleur" back={() => setPanel("main")}>
              <p className="muted pop-note">Rijen en kaarten krijgen de kleur van de eerste regel die klopt.</p>
              {(view.colorRules ?? []).map((r, i) => (
                <FilterRow
                  key={i}
                  filter={r}
                  schema={schema}
                  people={people}
                  onChange={(nf) => setView({ colorRules: (view.colorRules ?? []).map((x, j) => (j === i ? { ...x, ...nf } : x)) })}
                  onRemove={() => setView({ colorRules: (view.colorRules ?? []).filter((_, j) => j !== i) })}
                  extra={
                    <select aria-label="Kleur" value={r.color} disabled={ro} onChange={(e) => setView({ colorRules: (view.colorRules ?? []).map((x, j) => (j === i ? { ...x, color: e.target.value as Color } : x)) })}>
                      {COLORS.map((c) => <option key={c} value={c}>{COLOR_LABELS[c]}</option>)}
                    </select>
                  }
                />
              ))}
              <button
                type="button"
                className="btn ghost small"
                disabled={ro}
                onClick={() => {
                  const status = schema.properties.find((p) => p.type === "status");
                  const rule = status ? { property: status.id, op: "done" as FilterOp, color: "green" as Color } : { property: "title", op: "isEmpty" as FilterOp, color: "red" as Color };
                  setView({ colorRules: [...(view.colorRules ?? []), rule] });
                }}
              >
                + Regel
              </button>
            </Sub>
          );
        if (panel === "fields")
          return (
            <Sub title="Eigenschappen bewerken" back={() => setPanel("main")}>
              {schema.properties.map((p, i) => {
                const Icon = TYPE_ICONS[p.type];
                return (
                  <div key={p.id} className="vis-row">
                    <Icon aria-hidden />
                    <button type="button" className="link-btn grow" disabled={ro} onClick={() => { setFieldId(p.id); setPanel("field"); }}>{p.name}</button>
                    <span className="muted menu-hint">{PROPERTY_TYPE_LABELS[p.type]}</span>
                    <button type="button" className="icon-btn" aria-label={`${p.name} omhoog`} disabled={ro || i === 0} onClick={() => { const ps = [...schema.properties]; [ps[i - 1], ps[i]] = [ps[i], ps[i - 1]]; onSave({ ...schema, properties: ps }); }}><ChevronUp aria-hidden /></button>
                  </div>
                );
              })}
              {schemaEditable && <NewPropertyInline schema={schema} view={view} onSave={onSave} />}
            </Sub>
          );
        if (panel === "field") {
          const p = schema.properties.find((x) => x.id === fieldId);
          return (
            <Sub title={p?.name ?? "Veld"} back={() => setPanel("fields")}>
              {p ? <PropertyEditor property={p} schema={schema} onSave={(s) => { onSave(s); if (!s.properties.some((x) => x.id === p.id)) setPanel("fields"); }} /> : <p className="muted">Dit veld bestaat niet meer.</p>}
            </Sub>
          );
        }
        if (panel === "deletedViews")
          return (
            <Sub title="Verwijderde weergaven" back={() => setPanel("main")}>
              {(schema.viewTrash ?? []).map((v) => (
                <div key={v.id} className="vis-row">
                  <span className="grow">
                    {v.name || "Naamloos"}
                    <span className="muted"> · {new Date(v.deletedAt).toLocaleString("nl-NL", { dateStyle: "short", timeStyle: "short" })}</span>
                  </span>
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={() => {
                      const { deletedAt: _d, deletedBy: _b, ...restored } = v;
                      onRestoreView(restored);
                      close();
                    }}
                  >
                    <Undo2 aria-hidden /> Terugzetten
                  </button>
                </div>
              ))}
              <p className="muted pop-note">Verwijderde weergaven blijven 30 dagen bewaard (de laatste 20).</p>
            </Sub>
          );
        if (panel === "deleted")
          return (
            <Sub title="Verwijderde rijen" back={() => setPanel("main")}>
              {!deleted && <span className="skeleton" style={{ height: 30 }} />}
              {deleted?.length === 0 && <p className="muted pop-note">Geen verwijderde rijen.</p>}
              {deleted?.map((r) => (
                <div key={r.id} className="vis-row">
                  <span className="grow">{r.title || "Naamloos"}</span>
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={async () => {
                      await restoreDatabaseRow(r.id);
                      setDeleted((d) => d?.filter((x) => x.id !== r.id) ?? null);
                      onRestored();
                    }}
                  >
                    <Undo2 aria-hidden /> Terugzetten
                  </button>
                </div>
              ))}
              <p className="muted pop-note">Na 30 dagen in de prullenbak zijn rijen definitief weg.</p>
            </Sub>
          );

        // Hoofdmenu
        const LayoutIcon = VIEW_ICONS[view.type];
        return (
          <div className="view-menu">
            <div className="view-name">
              <LayoutIcon aria-hidden />
              <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" className="pop-input" defaultValue={view.name} aria-label="Weergavenaam" disabled={ro} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== view.name && setView({ name: e.target.value.trim() })} />
            </div>
            <MenuItem icon={LayoutIcon} label="Lay-out" hint={VIEW_TYPE_LABELS[view.type]} onClick={() => setPanel("layout")} />
            <MenuItem icon={Eye} label="Zichtbaarheid van eigenschappen" hint={visible.length} onClick={() => setPanel("visibility")} />
            <MenuItem icon={FilterIcon} label="Filter" hint={view.filters.length || ""} onClick={() => setPanel("filter")} />
            <MenuItem icon={ArrowUpDown} label="Sorteren" hint={view.sorts.length || ""} onClick={() => setPanel("sort")} />
            {(view.type === "table" || view.type === "board") && (
              <MenuItem icon={ListFilter} label="Groep" hint={schema.properties.find((p) => p.id === view.groupBy)?.name ?? ""} onClick={() => setPanel("group")} />
            )}
            <MenuItem icon={PaintBucket} label="Voorwaardelijke kleur" hint={view.colorRules?.length || ""} onClick={() => setPanel("color")} />
            <MenuItem
              icon={LinkIcon}
              label={copied ? "Link gekopieerd" : "Link voor de weergave kopiëren"}
              onClick={async () => {
                const url = new URL(`/p/${databaseId}`, window.location.origin);
                url.searchParams.set("weergave", view.id);
                await navigator.clipboard.writeText(url.toString());
                setCopied(true);
              }}
            />
            {schemaEditable && (
              <MenuItem
                icon={Copy}
                label="Weergave dupliceren"
                onClick={() => {
                  const copy = { ...structuredClone(view), id: newId("v"), name: `${view.name} (kopie)` };
                  const i = schema.views.findIndex((v) => v.id === view.id);
                  onDuplicate({ ...schema, views: [...schema.views.slice(0, i + 1), copy, ...schema.views.slice(i + 1)] }, copy.id);
                  close();
                }}
              />
            )}
            {schemaEditable && schema.views.length > 1 && (
              <MenuItem
                icon={Trash2}
                danger
                label={confirmDelete ? `"${view.name}" verwijderen? Klik nog eens` : "Weergave verwijderen"}
                onClick={() => {
                  if (!confirmDelete) return setConfirmDelete(true);
                  onDeleteView(view);
                  close();
                }}
              />
            )}
            {schemaEditable && (schema.viewTrash?.length ?? 0) > 0 && (
              <MenuItem icon={Undo2} label="Verwijderde weergaven" hint={schema.viewTrash!.length} onClick={() => setPanel("deletedViews")} />
            )}
            <div className="menu-section">Instellingen voor gegevensbron</div>
            <MenuItem icon={List} label="Eigenschappen bewerken" hint={schema.properties.length} onClick={() => setPanel("fields")} />
            <MenuItem
              icon={Trash2}
              label="Verwijderde rijen"
              hint=""
              onClick={() => {
                setPanel("deleted");
                setDeleted(null);
                getDeletedRows(databaseId).then(setDeleted, () => setDeleted([]));
              }}
            />
            {canManage && (
              <MenuItem
                icon={schema.locked ? LockOpen : Lock}
                label={schema.locked ? "Database ontgrendelen" : "Database vergrendelen"}
                onClick={() => onSave({ ...schema, locked: !schema.locked })}
              />
            )}
            {!schemaEditable && <p className="muted pop-note">Deze database is vergrendeld: velden en weergaven past alleen iemand met volledige toegang aan.</p>}
          </div>
        );
      }}
    </Popover>
  );
}

function NewPropertyInline({ schema, view, onSave }: { schema: DbSchema; view: View; onSave: (s: DbSchema) => void }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn ghost small" onClick={() => setOpen(true)}><Plus aria-hidden /> Nieuw veld</button>;
  return <NewPropertyForm schema={schema} view={view} onSave={(s) => { onSave(s); setOpen(false); }} />;
}

export function AddViewButton({ schema, databaseTitle, onAdd }: { schema: DbSchema; databaseTitle?: string; onAdd: (s: DbSchema, viewId: string) => void }) {
  const add = (type: View["type"], close: () => void) => {
    const groupable = groupableProperties(schema);
    const date = schema.properties.find((p) => p.type === "date");
    const view: View = {
      id: newId("v"),
      name: VIEW_TYPE_LABELS[type],
      type,
      filters: [],
      sorts: [],
      ...(type === "board" ? { groupBy: groupable[0]?.id ?? null } : {}),
      ...(type === "calendar" ? { dateProperty: date?.id ?? null, calendarRange: "month" as const, showWeekends: true } : {}),
      ...(type === "timeline" ? { dateProperty: date?.id ?? null, timelineScale: "week" as const } : {}),
      ...(type === "form" ? { form: defaultForm(schema, "") } : {}),
      ...(type === "ticktick" ? { groupBy: schema.properties.find((p) => p.type === "select")?.id ?? null } : {}),
    };
    onAdd({ ...schema, views: [...schema.views, view] }, view.id);
    close();
  };
  return (
    <Popover label="Weergave toevoegen" trigger={<Plus size={14} aria-hidden />} triggerClassName="tab add-tab" width={200}>
      {(close) => (
        <ul className="opt-list">
          {VIEW_TYPES.filter((t) => t !== "ticktick" || isNotesDatabase(databaseTitle)).map((t) => {
            const Icon = VIEW_ICONS[t];
            return (
              <li key={t}>
                <button type="button" onClick={() => add(t, close)}><Icon className="inline-icon" aria-hidden /> {VIEW_TYPE_LABELS[t]}</button>
              </li>
            );
          })}
        </ul>
      )}
    </Popover>
  );
}
