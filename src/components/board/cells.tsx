"use client";

import { awayLabel } from "@/lib/away-model";
import { useState } from "react";
import { Check, Search, UserRound } from "lucide-react";
import { NUMBER_SUMMARY_LABELS, dayKey, formatNumberValue, summarizeNumbers, type Option, type Property, type PropValue, type Row } from "@/lib/db-model";
import { Cell, type People } from "@/components/database/cells";
import { useDbExt } from "@/components/database/context";
import { Popover } from "@/components/database/Popover";
import { initials } from "./BoardView";

/** De cellen van een bord: label, personen, en de samenvatting onder een groep. Andere types gebruiken de cellen van de tabel. */

// ---------------------------------------------------------------------------------------------
// Cellen
// ---------------------------------------------------------------------------------------------

export function BoardCell({ column, value, people, editable, onChange, onCreateOption, rowId }: { column: Property; value: PropValue; people: People; editable: boolean; onChange: (v: PropValue) => void; onCreateOption: (name: string) => Option | null; rowId?: string }) {
  const { schemaEditable } = useDbExt();
  if (column.type === "status" || column.type === "select") return <LabelCell column={column} value={value} editable={editable} onChange={onChange} />;
  if (column.type === "person") return <PeopleCell column={column} value={value} people={people} editable={editable} onChange={onChange} />;
  // Vergrendeld zonder volledige toegang (schemaEditable uit): geen nieuwe keuzes; de server weigert ze ook.
  return <Cell property={column} value={value} people={people} editable={editable} onChange={onChange} onCreateOption={schemaEditable ? onCreateOption : undefined} rowId={rowId} fit />;
}

/** Status of label als gekleurd vlak, zoals in Monday. */
function LabelCell({ column, value, editable, onChange }: { column: Property; value: PropValue; editable: boolean; onChange: (v: PropValue) => void }) {
  const option = column.options?.find((o) => o.id === value);
  const face = <span className={`mb-label s-${option?.color ?? "empty"}`}>{option?.name ?? ""}</span>;
  if (!editable) return <div className="mb-label-wrap">{face}</div>;
  return (
    <Popover label={`${column.name} kiezen`} triggerClassName="mb-label-wrap" trigger={face} width={220}>
      {(close) => (
        <div className="mb-label-pick">
          {(column.options ?? []).map((o) => (
            <button key={o.id} type="button" className={`mb-label s-${o.color}`} aria-pressed={o.id === value} onClick={() => { onChange(o.id); close(); }}>
              {o.name || "Naamloos"}
            </button>
          ))}
          {value && (
            <button type="button" className="mb-label s-empty mb-label-clear" onClick={() => { onChange(null); close(); }}>
              Leegmaken
            </button>
          )}
          {!column.options?.length && <p className="muted pop-note">Nog geen labels. Voeg ze toe via het kolommenu.</p>}
        </div>
      )}
    </Popover>
  );
}

function Avatars({ ids, people }: { ids: string[]; people: People }) {
  if (!ids.length) return <span className="mb-avatar empty" aria-label="Niemand"><UserRound aria-hidden /></span>;
  return (
    <span className="mb-avatars">
      {ids.slice(0, 3).map((id) => {
        const p = people.find((x) => x.id === id);
        const name = p?.name ?? "Onbekend";
        const away = p?.awayUntil ? awayLabel(p.awayUntil) : null;
        return <span key={id} className={away ? "mb-avatar is-away" : "mb-avatar"} title={away ? `${name}, ${away}` : name}>{initials(name)}</span>;
      })}
      {ids.length > 3 && <span className="mb-avatar more">+{ids.length - 3}</span>}
    </span>
  );
}

function PeopleCell({ column, value, people, editable, onChange }: { column: Property; value: PropValue; people: People; editable: boolean; onChange: (v: PropValue) => void }) {
  const selected = (value as string[] | null) ?? [];
  const [q, setQ] = useState("");
  if (!editable) return <div className="mb-people"><Avatars ids={selected} people={people} /></div>;
  const list = people.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Popover label={`${column.name} kiezen`} triggerClassName="mb-people" trigger={<Avatars ids={selected} people={people} />} width={280} onClose={() => setQ("")}>
      <div className="pop-search"><Search aria-hidden /><input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" className="pop-input" placeholder="Zoek een collega" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
      <ul className="opt-list" role="listbox" aria-multiselectable>
        {list.map((p) => (
          <li key={p.id}>
            <button type="button" role="option" aria-selected={selected.includes(p.id)} onClick={() => onChange(selected.includes(p.id) ? selected.filter((s) => s !== p.id) : [...selected, p.id])}>
              <span className="check">{selected.includes(p.id) ? <Check aria-hidden /> : null}</span>
              <span className="mb-avatar small" aria-hidden>{initials(p.name)}</span> {p.name}
              {p.awayUntil && <span className="person-away">{awayLabel(p.awayUntil)}</span>}
            </button>
          </li>
        ))}
      </ul>
    </Popover>
  );
}

/** Onderaan een groep: de verdeling van een status of label, of de som van een getal. */
export function Summary({ column, rows }: { column: Property; rows: Row[] }) {
  if (column.type === "status" || column.type === "select") {
    const counts = (column.options ?? []).map((o) => ({ o, n: rows.filter((r) => r.props[column.id] === o.id).length })).filter((x) => x.n);
    const empty = rows.length - counts.reduce((a, b) => a + b.n, 0);
    return (
      <div className="mb-battery" role="img" aria-label={counts.map((c) => `${c.o.name}: ${c.n}`).join(", ") || "Leeg"}>
        {counts.map(({ o, n }) => <span key={o.id} className={`s-${o.color}`} style={{ flexGrow: n }} title={`${o.name}: ${n}`} />)}
        {empty > 0 && <span className="s-empty" style={{ flexGrow: empty }} title={`Leeg: ${empty}`} />}
      </div>
    );
  }
  if (column.type === "number") {
    const fn = column.numberSummary ?? "sum";
    const n = summarizeNumbers(rows.map((r) => r.props[column.id]), fn);
    if (n === null) return null;
    const text = fn === "count" ? n.toLocaleString("nl-NL") : formatNumberValue(column, n);
    return (
      <div className="mb-sum" title={NUMBER_SUMMARY_LABELS[fn]}>
        {text}
        <span className="mb-sum-fn">{NUMBER_SUMMARY_LABELS[fn].toLowerCase()}</span>
      </div>
    );
  }
  if (column.type === "date") {
    const days = rows.map((r) => (r.props[column.id] as { start?: string } | null)?.start?.slice(0, 10)).filter(Boolean).sort() as string[];
    if (!days.length) return null;
    const today = dayKey(new Date());
    const late = days.filter((d) => d < today).length;
    return <div className="mb-sum muted" title="Eerste en laatste datum">{days[0]!.slice(5).split("-").reverse().join("-")} → {days.at(-1)!.slice(5).split("-").reverse().join("-")}{late ? ` · ${late} verlopen` : ""}</div>;
  }
  return null;
}
