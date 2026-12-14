"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarCheck, CalendarClock, ChevronLeft, Lock, Plus, Search, ShieldCheck, Sigma } from "lucide-react";
import { columnFits, newId, PROPERTY_TYPE_LABELS, subitemProperty, type DbSchema, type Property, type Sort } from "@/lib/db-model";
import { t } from "@/lib/teksten";
import { PropertyConfig, PropertyEditor } from "@/components/database/menus";
import { TYPE_ICONS } from "@/components/database/property-icons";
import { Popover } from "@/components/database/Popover";
import { type DatabaseApi } from "@/components/database/useDatabase";
import { statusDueProperty } from "@/lib/notes-model";
import { canBeRequired, isRequired, toggleRequired } from "@/lib/required-fields";
import { type RuleTarget } from "./RulesDialog";
import { addChoice, COLUMN_GROUPS, findColumnChoices, freeName, newColumn, withColumn } from "./board-model";

/** Kolomkoppen van een bord: hernoemen, type, regels, voor items of subitems, en een kolom toevoegen. */

// ---------------------------------------------------------------------------------------------
// Kolommen
// ---------------------------------------------------------------------------------------------

export function ColumnHeader({ api, schema, column, editable, locked, readOnly, manage, onRules, hasSubitems = false }: { api: DatabaseApi; schema: DbSchema; column: Property; editable: boolean; locked: boolean; readOnly: boolean; manage: boolean; onRules: (t: RuleTarget) => void; hasSubitems?: boolean }) {
  const Icon = TYPE_ICONS[column.type];
  const label = (
    <span className="mb-col-label">
      <Icon className="th-icon" aria-hidden />
      <span>{column.name}</span>
      {isRequired(schema, column.id) && canBeRequired(column) && <span className="mb-required-mark" title={t("verplicht.markering")} aria-label={t("verplicht.markering")}>*</span>}
      {(locked || readOnly) && <Lock className="mb-lock" aria-label={readOnly ? "Je mag deze kolom niet aanpassen" : "Op deze kolom staan rechten"} />}
    </span>
  );
  if (!editable && !manage) return label;
  return (
    <Popover label={`Kolom ${column.name}`} triggerClassName="mb-col-btn" trigger={label} width={360}>
      {(close) => (
        <div className="pop-form">
          {manage && (
            <button type="button" className="btn ghost" onClick={() => { close(); onRules({ targetType: "column", targetId: column.id, name: column.name }); }}>
              <ShieldCheck aria-hidden /> Wie ziet en bewerkt deze kolom?
            </button>
          )}
          {editable && column.type === "date" && schema.board && (
            statusDueProperty(schema)?.id === column.id ? (
              <p className="muted pop-note"><CalendarCheck aria-hidden className="inline-icon" /> Dit is de deadline van het bord: Mijn werk, herinneringen en de agenda gebruiken deze kolom.</p>
            ) : (
              <button type="button" className="btn ghost" onClick={() => { close(); void api.saveSchema({ ...schema, board: { ...schema.board!, dueProperty: column.id } }); }}>
                <CalendarCheck aria-hidden /> Gebruik als deadline van het bord
              </button>
            )
          )}
          {editable && schema.board && canBeRequired(column) && (
            <label className="mb-required-toggle">
              <input
                type="checkbox"
                checked={isRequired(schema, column.id)}
                onChange={(e) => void api.saveSchema(toggleRequired(schema, column.id, e.target.checked, new Date().toISOString()))}
              />
              <span>
                {t("verplicht.schakelaar")}
                <small className="muted">{t("verplicht.schakelaarUitleg")}</small>
              </span>
            </label>
          )}
          {editable && hasSubitems && <LevelPicker column={column} onPick={(level) => void api.saveSchema({ ...schema, properties: schema.properties.map((p) => (p.id === column.id ? { ...p, level } : p)) })} />}
          {editable && <PropertyEditor property={column} schema={schema} onSave={(s) => void api.saveSchema(s)} close={close} />}
        </div>
      )}
    </Popover>
  );
}

/**
 * Het sorteerpijltje in een kolomkop (zoals in Monday): klikken sorteert oplopend, nog eens aflopend, en dan weer
 * niet. Het werkt via de werkbalk, dus het geldt eerst alleen voor jou en je kunt het opslaan in de weergave.
 */
export function SortToggle({ name, dir, onSort }: { name: string; dir: Sort["dir"] | null; onSort: () => void }) {
  const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ArrowUpDown;
  const label = dir === "asc" ? t("werkbalk.kopOplopend", { kolom: name }) : dir === "desc" ? t("werkbalk.kopAflopend", { kolom: name }) : t("werkbalk.kopSorteren", { kolom: name });
  return (
    <button type="button" className={"mb-sort" + (dir ? " active" : "")} aria-label={label} title={label} aria-pressed={Boolean(dir)} onClick={onSort}>
      <Icon aria-hidden />
    </button>
  );
}

/** Hoort deze kolom bij de items, bij de subitems of bij allebei? */
function LevelPicker({ column, onPick }: { column: Property; onPick: (level: Property["level"]) => void }) {
  const choices: { level: Property["level"]; label: string }[] = [
    { level: "item", label: "Items" },
    { level: "subitem", label: "Subitems" },
    { level: undefined, label: "Allebei" },
  ];
  return (
    <div className="mb-level">
      <span className="muted">Kolom bij</span>
      <div className="segmented" role="group" aria-label="Kolom hoort bij">
        {choices.map((c) => (
          <button key={c.label} type="button" className={"btn ghost small" + (column.level === c.level ? " active" : "")} aria-pressed={column.level === c.level} onClick={() => onPick(c.level)}>
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AddColumn({ api, schema, level }: { api: DatabaseApi; schema: DbSchema; level?: Property["level"] }) {
  // Bij de items van een bord met subitems: rekenen met de subitems (R7).
  const subProp = level === "item" && api.data ? subitemProperty(schema, api.data.id) : null;
  const subDates = schema.properties.filter((p) => p.type === "date" && columnFits(p, true) && p.level === "subitem");
  const subDeadline = subDates.find((p) => p.name.trim().toLowerCase() === "deadline") ?? subDates[0];
  const addRollup = (name: string, rollup: NonNullable<Property["rollup"]>) =>
    void api.saveSchema(withColumn(schema, { id: newId("p"), name, type: "rollup", rollup, level: "item" }));
  return (
    <Popover label="Kolom toevoegen" triggerClassName="icon-btn" trigger={<Plus aria-hidden />} width={340}>
      {(close) => (
        <ColumnPicker
          schema={schema}
          onAdd={(next) => {
            close();
            void api.saveSchema(next);
          }}
          level={level}
          extra={
            <>
              {subProp && subDeadline && (
                <button type="button" className="col-choice" onClick={() => { close(); addRollup("Volgende deadline", { relation: subProp.id, target: subDeadline.id, fn: "min", onlyOpen: true }); }}>
                  <CalendarClock aria-hidden />
                  <span><strong>Volgende deadline</strong><small>De vroegste deadline van de subitems die nog niet klaar zijn</small></span>
                </button>
              )}
              {subProp && (
                <button type="button" className="col-choice" onClick={() => { close(); addRollup("Samentelling", { relation: subProp.id, target: "title", fn: "count" }); }}>
                  <Sigma aria-hidden />
                  <span><strong>Samentelling</strong><small>Rekenen met de subitems: aantal, som, vroegste datum en meer</small></span>
                </button>
              )}
            </>
          }
        />
      )}
    </Popover>
  );
}

/**
 * De kolomkiezer van een bord (plan 2.3), zoals die van Monday: zoeken, categorieën, uitleg per type en
 * kant-en-klare pakketjes. Kolommen die iets moeten weten (welk bord, welke formule) vragen dat in een tweede stap.
 */
function ColumnPicker({ schema, onAdd, level, extra }: { schema: DbSchema; onAdd: (next: DbSchema) => void; level?: Property["level"]; extra?: React.ReactNode }) {
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState<Property | null>(null);
  const choices = findColumnChoices(q);
  if (draft) {
    const Icon = TYPE_ICONS[draft.type];
    const ready =
      (draft.type !== "relation" || draft.relation) &&
      (draft.type !== "rollup" || draft.rollup) &&
      (draft.type !== "formula" || Boolean(draft.formula?.expression.trim()));
    return (
      <form
        className="pop-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onAdd(withColumn(schema, { ...draft, name: draft.name.trim() || freeName(schema, PROPERTY_TYPE_LABELS[draft.type]) }));
        }}
      >
        <button type="button" className="btn ghost small" onClick={() => setDraft(null)}><ChevronLeft aria-hidden /> <Icon aria-hidden /> {draft.name}</button>
        <label>
          Naam
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" className="pop-input" value={draft.name} autoFocus onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        {draft.type === "rollup" && !schema.properties.some((p) => p.type === "relation") ? (
          <p className="muted pop-note">Spiegelen kan pas als dit bord aan een ander bord gekoppeld is. Voeg eerst een kolom <em>Bord koppelen</em> toe.</p>
        ) : (
          <PropertyConfig property={draft} schema={schema} live onChange={(patch) => setDraft((d) => (d ? { ...d, ...patch } : d))} />
        )}
        <button className="btn primary" type="submit" disabled={!ready}>Toevoegen</button>
      </form>
    );
  }
  return (
    <div className="col-picker">
      <div className="pop-search"><Search aria-hidden /><input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" className="pop-input" placeholder="Kolom zoeken" aria-label="Kolom zoeken" value={q} autoFocus onChange={(e) => setQ(e.target.value)} /></div>
      <div className="col-picker-list">
        {COLUMN_GROUPS.map((g) => {
          const list = choices.filter((c) => c.group === g);
          if (!list.length) return null;
          return (
            <section key={g} className="col-picker-group" aria-label={g}>
              <h4>{g}</h4>
              {list.map((c) => {
                const Icon = TYPE_ICONS[c.type];
                return (
                  <button
                    key={c.key}
                    type="button"
                    className="col-choice"
                    onClick={() => {
                      if (!c.setup) return onAdd(addChoice(schema, c, level));
                      const rel = schema.properties.find((p) => p.type === "relation");
                      setDraft({
                        ...newColumn(c.type, freeName(schema, c.label)),
                        ...(level ? { level } : {}),
                        ...(c.type === "rollup" && rel ? { rollup: { relation: rel.id, target: "title", fn: "list" } } : {}),
                      });
                    }}
                  >
                    <Icon aria-hidden />
                    <span><strong>{c.label}</strong><small>{c.hint}</small></span>
                  </button>
                );
              })}
            </section>
          );
        })}
        {!q && extra}
        {!choices.length && <p className="muted pop-note">Geen kolom gevonden.</p>}
      </div>
    </div>
  );
}
