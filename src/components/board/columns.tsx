"use client";

import { CalendarClock, Lock, Plus, ShieldCheck, Sigma } from "lucide-react";
import { columnFits, newId, subitemProperty, type DbSchema, type Property } from "@/lib/db-model";
import { PropertyEditor, TYPE_ICONS } from "@/components/database/menus";
import { Popover } from "@/components/database/Popover";
import { type DatabaseApi } from "@/components/database/useDatabase";
import { type RuleTarget } from "./RulesDialog";
import { COLUMN_TYPES, newColumn, withColumn } from "./board-model";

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
      {(locked || readOnly) && <Lock className="mb-lock" aria-label={readOnly ? "Je mag deze kolom niet aanpassen" : "Op deze kolom staan rechten"} />}
    </span>
  );
  if (!editable && !manage) return label;
  return (
    <Popover label={`Kolom ${column.name}`} triggerClassName="mb-col-btn" trigger={label} width={300}>
      {(close) => (
        <div className="pop-form">
          {manage && (
            <button type="button" className="btn ghost" onClick={() => { close(); onRules({ targetType: "column", targetId: column.id, name: column.name }); }}>
              <ShieldCheck aria-hidden /> Wie ziet en bewerkt deze kolom?
            </button>
          )}
          {editable && hasSubitems && <LevelPicker column={column} onPick={(level) => void api.saveSchema({ ...schema, properties: schema.properties.map((p) => (p.id === column.id ? { ...p, level } : p)) })} />}
          {editable && <PropertyEditor property={column} schema={schema} onSave={(s) => void api.saveSchema(s)} close={close} />}
        </div>
      )}
    </Popover>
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
    <Popover label="Kolom toevoegen" triggerClassName="icon-btn" trigger={<Plus aria-hidden />} width={220}>
      {(close) => (
        <div className="menu">
          {COLUMN_TYPES.map(({ type, label }) => {
            const Icon = TYPE_ICONS[type];
            return (
              <button key={type} type="button" className="menu-item" onClick={() => { close(); void api.saveSchema(withColumn(schema, { ...newColumn(type, label), ...(level ? { level } : {}) })); }}>
                <Icon aria-hidden /> {label}
              </button>
            );
          })}
          {subProp && subDeadline && (
            <button
              type="button"
              className="menu-item"
              title="De vroegste deadline van de subitems die nog niet klaar zijn"
              onClick={() => { close(); addRollup("Volgende deadline", { relation: subProp.id, target: subDeadline.id, fn: "min", onlyOpen: true }); }}
            >
              <CalendarClock aria-hidden /> Volgende deadline
            </button>
          )}
          {subProp && (
            <button
              type="button"
              className="menu-item"
              title="Rekenen met de subitems: aantal, som, vroegste datum en meer"
              onClick={() => { close(); addRollup("Samentelling", { relation: subProp.id, target: "title", fn: "count" }); }}
            >
              <Sigma aria-hidden /> Samentelling
            </button>
          )}
        </div>
      )}
    </Popover>
  );
}
