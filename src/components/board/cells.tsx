"use client";

import { t } from "@/lib/teksten";
import { awayLabel } from "@/lib/away-model";
import { memo, useRef, useState } from "react";
import { Check, Search, UserRound } from "lucide-react";
import { NUMBER_SUMMARY_LABELS, personColor, personColors, formatNumberValue, summarizeNumbers, type Option, type Property, type PropValue, type Row } from "@/lib/db-model";
import { Cell, formatDay, peopleIndex, type People } from "@/components/database/cells";
import { deadlineDag } from "@/lib/te-laat";
import { dueSummary, type CountedRow } from "./board-model";
import { useDbExt } from "@/components/database/context";
import { Popover } from "@/components/database/Popover";
import { useLijstKeuze } from "@/components/database/useLijstKeuze";
import { isTypteken, VEEL_KEUZES } from "@/lib/raster-toetsen";
import { AvatarFace } from "@/components/Avatar";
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

/**
 * Status of label als gekleurd vlak, zoals in Monday. Typen filtert de labels; het zoekveld staat er pas als er meer dan
 * zeven zijn, of als je begint te typen.
 */
function LabelCell({ column, value, editable, onChange }: { column: Property; value: PropValue; editable: boolean; onChange: (v: PropValue) => void }) {
  const [q, setQ] = useState("");
  const zoek = useRef<HTMLInputElement>(null);
  const options = column.options ?? [];
  const option = options.find((o) => o.id === value);
  const term = q.trim().toLowerCase();
  const lijst = term ? options.filter((o) => o.name.toLowerCase().includes(term)) : options;
  const keuze = useLijstKeuze(lijst.length, (i) => `lbl-${column.id}-${lijst[i]?.id}`);
  const face = <span className={`mb-label s-${option?.color ?? "empty"}`}>{option?.name ?? ""}</span>;
  if (!editable) return <div className="mb-label-wrap">{face}</div>;
  return (
    <Popover label={t("veld.kiezen", { naam: column.name })} triggerClassName="mb-label-wrap" trigger={face} width={220} onClose={() => (setQ(""), keuze.reset(true))}>
      {(close) => (
        <div className="mb-label-pick" onKeyDownCapture={(e) => {
          // Op een label: een letter gaat naar het zoekveld.
          if (e.target !== zoek.current && isTypteken(e)) zoek.current?.focus();
        }}>
          {lijst.map((o, i) => (
            <button key={o.id} id={`lbl-${column.id}-${o.id}`} type="button" className={`mb-label s-${o.color}${keuze.gemarkeerd(i) ? " active" : ""}`} onMouseEnter={() => keuze.hover(i)} aria-pressed={o.id === value} onClick={() => { onChange(o.id); close(); }}>
              {o.name || "Naamloos"}
            </button>
          ))}
          {value && !term && (
            <button type="button" className="mb-label s-empty mb-label-clear" onClick={() => { onChange(null); close(); }}>
              Leegmaken
            </button>
          )}
          {!options.length && <p className="muted pop-note">Nog geen labels. Voeg ze toe via het kolommenu.</p>}
          {term && options.length > 0 && !lijst.length && <p className="muted pop-note">{t("veld.nietsGevonden")}</p>}
          {/* Achteraan, zodat het venster met het toetsenbord op het gekozen of eerste label opent; het staat bovenaan. */}
          <div className={options.length > VEEL_KEUZES || q ? "pop-search mb-label-zoek" : "sr-only"}>
            <Search aria-hidden />
            <input ref={zoek} autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" className="pop-input" placeholder={t("veld.zoek")} aria-label={t("veld.zoek")} value={q}
              tabIndex={options.length > VEEL_KEUZES || q ? undefined : -1} onChange={(e) => (setQ(e.target.value), keuze.reset())} role="combobox" aria-expanded {...keuze.veld}
              onKeyDown={(e) => keuze.onKeyDown(e, (i) => { if (lijst[i]) { onChange(lijst[i]!.id); close(); } }, Boolean(term))} />
          </div>
        </div>
      )}
    </Popover>
  );
}

/** Kleuren over iedereen in de lijst verdeeld (#54), één keer per lijst. */
const colorsOf = new WeakMap<People, ReturnType<typeof personColors>>();
function colorIn(people: People, id: string) {
  let map = colorsOf.get(people);
  if (!map) colorsOf.set(people, (map = personColors(people.map((p) => p.id))));
  return map.get(id) ?? personColor(id, []);
}

function Avatars({ ids, people }: { ids: string[]; people: People }) {
  if (!ids.length) return <span className="mb-avatar empty" aria-label="Niemand"><UserRound aria-hidden /></span>;
  const byId = peopleIndex(people);
  return (
    <span className="mb-avatars">
      {ids.slice(0, 3).map((id) => {
        const p = byId.get(id);
        const name = p?.name ?? t("werkblok.onbekend");
        const color = colorIn(people, id);
        const away = p?.awayUntil ? awayLabel(p.awayUntil) : null;
        return (
          <span key={id} className={away ? "mb-avatar is-away" : "mb-avatar"} title={away ? `${name}, ${away}` : name}
            style={{ backgroundColor: `var(--c-${color}-bg)`, color: `var(--c-${color}-fg)` }}>
            <AvatarFace userId={id}>{initials(name)}</AvatarFace>
          </span>
        );
      })}
      {ids.length > 3 && <span className="mb-avatar more">+{ids.length - 3}</span>}
    </span>
  );
}

function PeopleCell({ column, value, people, editable, onChange }: { column: Property; value: PropValue; people: People; editable: boolean; onChange: (v: PropValue) => void }) {
  const selected = (value as string[] | null) ?? [];
  const [q, setQ] = useState("");
  const list = q ? people.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())) : people;
  // Pijltjes en Enter in de zoeklijst, zoals in RelationPicker (BO-6).
  const keuze = useLijstKeuze(list.length, (i) => `pp-${column.id}-${list[i]?.id}`);
  if (!editable) return <div className="mb-people"><Avatars ids={selected} people={people} /></div>;
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  return (
    <Popover label={t("veld.kiezen", { naam: column.name })} triggerClassName="mb-people" trigger={<Avatars ids={selected} people={people} />} width={280} onClose={() => (setQ(""), keuze.reset(true))}>
      {() => (
        <>
          <div className="pop-search"><Search aria-hidden /><input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" className="pop-input" placeholder={t("veld.zoekCollega")} value={q}
            onChange={(e) => (setQ(e.target.value), keuze.reset())} autoFocus role="combobox" aria-expanded aria-controls={`pp-list-${column.id}`} {...keuze.veld}
            onKeyDown={(e) => keuze.onKeyDown(e, (i) => list[i] && toggle(list[i]!.id), Boolean(q.trim()))} /></div>
          <ul className="opt-list" role="listbox" id={`pp-list-${column.id}`} aria-multiselectable>
            {list.map((p, i) => (
              <li key={p.id}>
                <button type="button" role="option" id={`pp-${column.id}-${p.id}`} aria-selected={selected.includes(p.id)} className={keuze.gemarkeerd(i) ? "active" : undefined} onMouseEnter={() => keuze.hover(i)} onClick={() => toggle(p.id)}>
                  <span className="check">{selected.includes(p.id) ? <Check aria-hidden /> : null}</span>
                  <span className="mb-avatar small" aria-hidden><AvatarFace userId={p.id}>{initials(p.name)}</AvatarFace></span> {p.name}
                  {p.awayUntil && <span className="person-away">{awayLabel(p.awayUntil)}</span>}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Popover>
  );
}

/** Onderaan een groep: de verdeling van een status of label, of de som van een getal. */
export const Summary = memo(function Summary({ column, rows }: { column: Property; rows: Row[] }) {
  if (column.type === "status" || column.type === "select") {
    const map = new Map<string, number>();
    for (const r of rows) {
      const v = r.props[column.id];
      if (typeof v === "string") map.set(v, (map.get(v) ?? 0) + 1);
    }
    const counts: { o: Option; n: number }[] = [];
    let matched = 0;
    for (const o of column.options ?? []) {
      const n = map.get(o.id) ?? 0;
      if (n) {
        counts.push({ o, n });
        matched += n;
      }
    }
    const empty = rows.length - matched;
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
    // Een gewone datumkolom: alleen de eerste en laatste datum. De deadlinekolom heeft DueSummary (besluit 26).
    const days = rows.map((r) => deadlineDag(r.props[column.id])).filter((d): d is string => Boolean(d)).sort();
    if (!days.length) return null;
    return <div className="mb-sum muted" title={t("teller.voetUitlegDatum")}>{t("teller.voetBereik", { van: formatDay(days[0]!), tot: formatDay(days.at(-1)!) })}</div>;
  }
  return null;
});

/**
 * Onder de deadlinekolom (besluit 26, BO-14): telt en noteert zoals de kop. "15 dec → 21 dec · 3 te laat", met
 * dezelfde regel en dezelfde "vandaag" als de kop; afgeronde items tellen niet als te laat. Ook de geplaatste items
 * van een ander bord tellen mee (besluit 27).
 */
export const DueSummary = memo(function DueSummary({ rows, today }: { rows: CountedRow[]; today: string }) {
  const sum = dueSummary(rows, today);
  if (!sum) return null;
  const range = t("teller.voetBereik", { van: formatDay(sum.first), tot: formatDay(sum.last) });
  return (
    <div className="mb-sum muted" title={t("teller.voetUitleg")}>
      {sum.late > 0 ? `${range} · ${t("teller.teLaat", { n: sum.late })}` : range}
    </div>
  );
});
