"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { Property, PropValue, Row } from "@/lib/db-model";
import { copyText, inRange, isPastable, normRange, parseCellText, parseTsv, toTsv, type GridRange } from "@/lib/grid-model";
import { undoStep, type DatabaseApi } from "@/components/database/useDatabase";
import type { People } from "@/components/database/cells";
import { showToast } from "@/components/Toast";
import { t } from "@/lib/teksten";

/**
 * De hoofdtabel van een bord als spreadsheet (R20), per groep:
 * - een cel kiezen met klikken of de pijltjes; Shift+pijltje of Shift+klik maakt een selectie;
 * - Enter bewerkt de cel (zoals erop klikken), Esc gaat terug naar de cel;
 * - Ctrl/Cmd+C kopieert de selectie als tabel, Ctrl/Cmd+V plakt uit Excel of Google Sheets (meer regels dan er
 *   items zijn: er komen items bij);
 * - Ctrl/Cmd+D trekt de bovenste waarde door naar beneden; Delete maakt de selectie leeg;
 * - wat in één keer meer cellen verandert, krijgt een melding met Ongedaan maken, en is één stap voor Ctrl+Z
 *   (plakken met nieuwe items erbij ook).
 *
 * Kolom 0 is de naam van het item; kolom 1 en verder zijn `columns`.
 */

type Pos = { r: number; c: number };

/** Zit `el` in een element dat past bij `selector`, binnen de cel? (Een bord in een pagina zit zelf in de editor.) */
function within(el: HTMLElement, td: HTMLElement, selector: string) {
  const hit = el.closest(selector);
  return Boolean(hit && td.contains(hit));
}

export function useGrid(opts: {
  api: DatabaseApi;
  rows: Row[];
  columns: Property[];
  people: People;
  editable: boolean;
  /** Kolommen die je niet mag aanpassen. */
  readOnly: Set<string>;
  /** Nieuwe items bij plakken onder de laatste regel: met deze waarden (de groep). */
  newRowProps?: Record<string, PropValue>;
}) {
  const { api, rows, columns, people, editable, readOnly, newRowProps } = opts;
  const [active, setActive] = useState<Pos | null>(null);
  const [anchor, setAnchor] = useState<Pos | null>(null);
  const tableRef = useRef<HTMLTableElement | null>(null);
  const range: GridRange | null = active ? normRange(anchor ?? active, active) : null;
  const maxC = columns.length;

  const cellEl = useCallback((p: Pos) => tableRef.current?.querySelector<HTMLElement>(`td[data-r="${p.r}"][data-c="${p.c}"]`) ?? null, []);
  const focusCell = useCallback(
    (p: Pos) => {
      // Na het renderen: de cel kan er net bij gekomen zijn.
      requestAnimationFrame(() => {
        const el = cellEl(p);
        el?.focus({ preventScroll: false });
        el?.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
    },
    [cellEl],
  );

  const select = useCallback(
    (p: Pos, extend = false) => {
      const next = { r: Math.max(0, Math.min(rows.length - 1, p.r)), c: Math.max(0, Math.min(maxC, p.c)) };
      if (extend) setAnchor((a) => a ?? active ?? next);
      else setAnchor(null);
      setActive(next);
      focusCell(next);
    },
    [rows.length, maxC, active, focusCell],
  );

  const prop = (c: number): Property | null => (c === 0 ? null : columns[c - 1] ?? null);
  const canWrite = (c: number) => {
    if (!editable) return false;
    const p = prop(c);
    return p ? isPastable(p) && !readOnly.has(p.id) : true;
  };
  const names = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p.name])), [people]);
  const valueAt = (row: Row, c: number): PropValue => (c === 0 ? row.title : (row.props[columns[c - 1]!.id] ?? null));
  const textAt = (row: Row, c: number) => (c === 0 ? row.title : copyText(columns[c - 1]!, row.props[columns[c - 1]!.id], names));

  /**
   * Veel cellen in één keer: één stap op de stapel, met één melding en Ongedaan maken. Met `keepOpen` horen latere
   * toevoegingen (via `bucket`) nog bij dezelfde stap.
   */
  const apply = useCallback(
    (changes: { row: Row; c: number; value: PropValue }[], label: (n: number) => string, opts: { keepOpen?: boolean; undoLabel?: string } = {}) => {
      const byRow = new Map<string, { row: Row; title?: string; props: Record<string, PropValue>; old: { title?: string; props: Record<string, PropValue> } }>();
      for (const ch of changes) {
        const e = byRow.get(ch.row.id) ?? { row: ch.row, props: {}, old: { props: {} } };
        if (ch.c === 0) {
          e.title = String(ch.value ?? "");
          e.old.title = ch.row.title;
        } else {
          const p = columns[ch.c - 1]!;
          e.props[p.id] = ch.value;
          e.old.props[p.id] = ch.row.props[p.id] ?? null;
        }
        byRow.set(ch.row.id, e);
      }
      const patch = (title: string | undefined, props: Record<string, PropValue>) => ({ ...(title !== undefined ? { title } : {}), ...(Object.keys(props).length ? { props } : {}) });
      const n = changes.length;
      const step = api.batch(
        n > 1 || opts.keepOpen ? (opts.undoLabel ?? t("ongedaanBord.cellen", { n })) : null,
        () => {
          for (const e of byRow.values()) void api.updateRow(e.row.id, patch(e.title, e.props));
        },
        { keepOpen: opts.keepOpen },
      );
      if (n > 1) showToast(label(n), { action: { label: t("ongedaan"), run: () => undoStep(api, step.stepId) } });
      return step;
    },
    [api, columns],
  );

  const clearRange = () => {
    if (!range) return;
    const changes: { row: Row; c: number; value: PropValue }[] = [];
    for (let r = range.r1; r <= range.r2; r++)
      for (let c = Math.max(1, range.c1); c <= range.c2; c++) {
        const row = rows[r];
        if (!row || !canWrite(c)) continue;
        const p = columns[c - 1]!;
        if ((row.props[p.id] ?? null) === null) continue;
        changes.push({ row, c, value: p.type === "checkbox" ? false : p.type === "multiSelect" || p.type === "person" ? [] : null });
      }
    apply(changes, (n) => t("raster.leeg", { n }));
  };

  const fillDown = () => {
    if (!range) return;
    // Eén cel: de waarde van de cel erboven. Een selectie: de bovenste regel naar de rest.
    const top = range.r1 === range.r2 ? range.r1 - 1 : range.r1;
    const from = rows[top];
    if (!from) return;
    const changes: { row: Row; c: number; value: PropValue }[] = [];
    for (let r = top + 1; r <= range.r2; r++)
      for (let c = range.c1; c <= range.c2; c++) {
        const row = rows[r];
        if (!row || !canWrite(c)) continue;
        changes.push({ row, c, value: valueAt(from, c) });
      }
    apply(changes, (n) => t("raster.doorgetrokken", { n }));
  };

  const copy = (e: ClipboardEvent) => {
    if (!range) return;
    const grid: string[][] = [];
    for (let r = range.r1; r <= range.r2; r++) {
      const row = rows[r];
      if (!row) continue;
      const line: string[] = [];
      for (let c = range.c1; c <= range.c2; c++) line.push(textAt(row, c));
      grid.push(line);
    }
    e.clipboardData?.setData("text/plain", toTsv(grid));
    e.preventDefault();
    if (grid.length * (grid[0]?.length ?? 0) > 1) showToast(t("raster.gekopieerd", { n: grid.length * (grid[0]?.length ?? 0) }));
  };

  const paste = async (e: ClipboardEvent) => {
    if (!active || !editable) return;
    const grid = parseTsv(e.clipboardData?.getData("text/plain") ?? "");
    if (!grid.length) return;
    e.preventDefault();
    // Eén waarde in een selectie: overal dezelfde (zoals Excel).
    const spread = grid.length === 1 && grid[0].length === 1 && range && (range.r2 > range.r1 || range.c2 > range.c1);
    const start = spread ? { r: range!.r1, c: range!.c1 } : active;
    const height = spread ? range!.r2 - range!.r1 + 1 : grid.length;
    const width = spread ? range!.c2 - range!.c1 + 1 : Math.max(...grid.map((g) => g.length));
    const changes: { row: Row; c: number; value: PropValue }[] = [];
    const created = new Map<string, string>(); // nieuwe keuze per veld en naam: één keer maken
    let skipped = 0;
    const extra: { title: string; props: Record<string, PropValue> }[] = [];
    for (let i = 0; i < height; i++) {
      const line = spread ? grid[0] : grid[i]!;
      const row = rows[start.r + i];
      const fresh = row ? null : { title: "", props: { ...(newRowProps ?? {}) } };
      for (let j = 0; j < width; j++) {
        const c = start.c + j;
        if (c > maxC) break;
        const text = spread ? line[0]! : (line[j] ?? "");
        if (!canWrite(c)) {
          if (text.trim()) skipped++;
          continue;
        }
        let value: PropValue;
        if (c === 0) value = text.trim();
        else {
          const p = columns[c - 1]!;
          const parsed = parseCellText(p, text, people);
          if (!parsed.ok) {
            skipped++;
            continue;
          }
          value = parsed.value;
          for (const name of parsed.newOptions ?? []) {
            const key = `${p.id}:${name.toLowerCase()}`;
            const id = created.get(key) ?? api.createOption(p.id, name)?.id;
            if (!id) continue;
            created.set(key, id);
            value = p.type === "multiSelect" ? [...((value as string[]) ?? []), id] : id;
          }
        }
        if (fresh) {
          if (c === 0) fresh.title = String(value ?? "");
          else fresh.props[columns[c - 1]!.id] = value;
        } else changes.push({ row: row!, c, value });
      }
      if (fresh && (fresh.title || Object.keys(fresh.props).length > Object.keys(newRowProps ?? {}).length)) extra.push(fresh);
    }
    // Plakken is één stap, ook met de items die erbij komen.
    const { bucket } = apply(changes, (n) => t("raster.geplakt", { n }), { keepOpen: extra.length > 0, undoLabel: t("ongedaanBord.plakken") });
    if (extra.length) {
      for (const x of extra.slice(0, 100)) await api.addRow({ title: x.title, props: x.props as never }, { undo: bucket });
      showToast(t("raster.nieuweItems", { n: Math.min(extra.length, 100) }));
    }
    if (skipped) showToast(t("raster.overgeslagen", { n: skipped }), { error: true });
  };

  /** Staat de focus op een cel (of op de knop in een cel), en niet in een tekstveld of uitklapvenster? */
  const onCell = (target: EventTarget | null) => {
    const el = target as HTMLElement | null;
    if (!el || !tableRef.current?.contains(el)) return null;
    const td = el.closest<HTMLElement>("td[data-c]");
    if (!td || within(el, td, "input, textarea, select, [contenteditable='true']")) return null;
    if (el.getAttribute("aria-expanded") === "true") return null;
    return td;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const td = onCell(e.target);
    if (!td) {
      // Esc in een tekstveld in de tabel: terug naar de cel.
      if (e.key === "Escape" && active && tableRef.current?.contains(e.target as Node)) requestAnimationFrame(() => cellEl(active)?.focus());
      return;
    }
    const here = { r: Number(td.dataset.r), c: Number(td.dataset.c) };
    const cur = active ?? here;
    const mod = e.metaKey || e.ctrlKey;
    const move: Record<string, Pos> = { ArrowUp: { r: -1, c: 0 }, ArrowDown: { r: 1, c: 0 }, ArrowLeft: { r: 0, c: -1 }, ArrowRight: { r: 0, c: 1 } };
    // Wat we hier afhandelen, hoort niet ook bij de editor eromheen (een bord in een pagina).
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (move[e.key]) {
      handled();
      select({ r: cur.r + move[e.key].r, c: cur.c + move[e.key].c }, e.shiftKey);
    } else if (e.key === "Tab") {
      if ((!e.shiftKey && cur.c >= maxC) || (e.shiftKey && cur.c <= 0)) return;
      handled();
      select({ r: cur.r, c: cur.c + (e.shiftKey ? -1 : 1) });
    } else if (e.key === "Enter" && e.target === td) {
      handled();
      // Bewerken: zoals op de cel klikken. Bij de naam: de potloodknop.
      const target = td.querySelector<HTMLElement>(cur.c === 0 ? ".rename" : "button, input, a, [tabindex='0']");
      if (target instanceof HTMLInputElement) target.focus();
      else target?.click();
    } else if ((e.key === "Delete" || e.key === "Backspace") && editable) {
      handled();
      clearRange();
    } else if (mod && e.key.toLowerCase() === "d" && editable) {
      handled();
      fillDown();
    } else if (e.key === "Escape") {
      setAnchor(null);
    }
  };

  /** Klikken op een cel kiest hem; met Shift erbij wordt het een selectie. */
  const onMouseDown = (e: MouseEvent) => {
    const td = (e.target as HTMLElement).closest<HTMLElement>("td[data-c]");
    if (!td || !tableRef.current?.contains(td)) return;
    const p = { r: Number(td.dataset.r), c: Number(td.dataset.c) };
    if (e.shiftKey && active) {
      e.preventDefault();
      setAnchor((a) => a ?? active);
      setActive(p);
      return;
    }
    setAnchor(null);
    setActive(p);
    // Op een lege plek in de cel: de cel krijgt de focus (anders pakt de editor eromheen hem).
    if (!within(e.target as HTMLElement, td, "button, input, a, textarea, select, [contenteditable='true'], [draggable='true']")) {
      e.preventDefault();
      td.focus({ preventScroll: true });
    }
  };

  const cellProps = (r: number, c: number, base: string) => {
    const current = active?.r === r && active.c === c;
    const selected = inRange(range, r, c);
    const multi = selected && range && (range.r2 > range.r1 || range.c2 > range.c1);
    return {
      "data-r": r,
      "data-c": c,
      tabIndex: current ? 0 : -1,
      "aria-selected": selected || undefined,
      className: base + (current ? " is-active" : "") + (multi ? " is-in-range" : ""),
    };
  };

  // Toetsen, kopiëren en plakken rechtstreeks op de tabel: zo komt de editor eromheen er niet tussen.
  const handlers = useRef({ onKeyDown, onMouseDown, copy, paste, onCell });
  handlers.current = { onKeyDown, onMouseDown, copy, paste, onCell };
  // React koppelt de luisteraars bij het plaatsen van de tabel en ruimt ze op bij inklappen.
  const setTable = useCallback((table: HTMLTableElement | null) => {
    tableRef.current = table;
    if (!table) return;
    const key = (e: KeyboardEvent) => handlers.current.onKeyDown(e);
    const down = (e: MouseEvent) => handlers.current.onMouseDown(e);
    const onCopy = (e: ClipboardEvent) => {
      if (!handlers.current.onCell(e.target)) return;
      e.stopPropagation();
      handlers.current.copy(e);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!handlers.current.onCell(e.target)) return;
      e.stopPropagation();
      void handlers.current.paste(e);
    };
    table.addEventListener("keydown", key);
    table.addEventListener("mousedown", down);
    table.addEventListener("copy", onCopy);
    table.addEventListener("paste", onPaste);
    return () => {
      tableRef.current = null;
      table.removeEventListener("keydown", key);
      table.removeEventListener("mousedown", down);
      table.removeEventListener("copy", onCopy);
      table.removeEventListener("paste", onPaste);
    };
  }, []);

  const tableProps = {
    ref: setTable,
    onBlur: (e: React.FocusEvent) => {
      // Weg uit de tabel (en niet naar een uitklapvenster van een cel): selectie weg.
      const to = e.relatedTarget as Node | null;
      if (to && (tableRef.current?.contains(to) || (to as HTMLElement).closest?.(".popover, [role=dialog], .pop"))) return;
      if (!to) return;
      setActive(null);
      setAnchor(null);
    },
  };

  /** Wat er van de actieve cel en de selectie op regel `r` valt (zodat een regel weet of hij opnieuw moet). */
  const rowKey = (r: number) => {
    const a = active && active.r === r ? `a${active.c}` : "";
    const multi = range && (range.r2 > range.r1 || range.c2 > range.c1);
    const inR = range && r >= range.r1 && r <= range.r2 ? `s${range.c1}-${range.c2}${multi ? "m" : ""}` : "";
    return a + inR;
  };

  return { cellProps, tableProps, active, rowKey };
}
