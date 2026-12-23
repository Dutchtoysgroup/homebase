"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Property, PropValue } from "@/lib/db-model";
import { copyText, inRange, isPastable, normRange, parseCellText, parseTsv, toTsv, type GridRange } from "@/lib/grid-model";
import { undoStep, type DatabaseApi } from "@/components/database/useDatabase";
import type { People } from "@/components/database/cells";
import { showToast } from "@/components/Toast";
import { t } from "@/lib/teksten";
import { buurInBlok, regelsInBlok, verschoven, type Lijn } from "@/lib/raster-lijnen";
import { isTypteken, rasterToets, typbaarType, vensterType } from "@/lib/raster-toetsen";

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
 * Met het toetsenbord (batch 4R, BO-6, BO-11; de afspraken staan in src/lib/raster-toetsen.ts):
 * - het raster is één tabstop (roving tabindex): knoppen en vinkjes in de cellen zijn geen eigen tabstops meer;
 * - Enter op de naam (of Shift+Enter op elke cel) opent het item in het zijpaneel; Enter op een andere cel en F2
 *   bewerken; Spatie vinkt de rij aan (de bulkbalk); typen op een gekozen tekstcel begint met bewerken;
 * - Esc laat de cel los: dan zijn letters weer voor de sneltoetsen (T, N, G…);
 * - een celvenster krijgt de focus en geeft hem terug aan de cel (Popover, `data-focus-thuis`);
 * - een zichtbare celfocus alleen met het toetsenbord (besluit 31, `:focus-visible` in globals.css).
 *
 * Subitems van een uitgeklapt item en geplaatste items doen mee (src/lib/raster-lijnen.ts), en je privékolommen zijn
 * gewone kolommen achteraan. Geplaatste items pas je aan in het item zelf: daar kun je lopen, openen en kopiëren.
 *
 * Kolom 0 is de naam van het item; kolom 1 en verder zijn de kolommen van de regel.
 */

type Pos = { r: number; c: number };
type Wijziging = { r: number; c: number; value: PropValue };

/** Knoppen, links en vinkjes in de cellen van een item: geen eigen tabstop, het raster is er één (BO-11). */
const IN_CEL = ":is(a[href], button, input, select, textarea, [tabindex]):not([tabindex='-1'])";
/** Een subitem verwijderen kan alleen met die knop (Spatie en de bulkbalk zijn er voor items): die blijft bereikbaar. */
const GEEN_TABSTOP = `td[data-c] ${IN_CEL}:not(.mb-sub-delete), tr[data-row] > td.mb-edge ${IN_CEL}`;
/** Een celvenster dat openstaat. Het pijltje van een uitgeklapt item heeft ook aria-expanded, maar is geen venster. */
const OPEN_VENSTER = '[aria-haspopup="dialog"][aria-expanded="true"]';

/** Seintje: kies de naamcel van dit item (na N, een nieuw item met het toetsenbord). */
export const KIES_ITEM = "homebase:bord-kies-item";

/** Zet een getypt teken in een veld van React: via de echte setter en een input-event, zodat het component het ziet. */
function zetTeken(veld: HTMLInputElement, teken: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(veld, teken);
  veld.dispatchEvent(new Event("input", { bubbles: true }));
  veld.focus();
  try {
    veld.setSelectionRange(teken.length, teken.length);
  } catch {
    /* sommige veldsoorten kennen geen cursor */
  }
}

/** Het zoek- of datumveld van het celvenster dat bij deze cel openstaat. */
function vensterVeld(td: HTMLElement) {
  const id = td.querySelector(OPEN_VENSTER)?.getAttribute("aria-controls");
  return (id && document.getElementById(id)?.querySelector<HTMLInputElement>('input[role="combobox"], .date-panel input[type="text"]')) || null;
}

/**
 * Typen om te bewerken: het veld dat na de klik verschijnt, krijgt het getypte teken (zoals in Excel). Dat is het
 * tekstveld in de cel, of het zoek- of datumveld van het celvenster.
 */
function typIn(td: HTMLElement, teken: string, pogingen = 6) {
  const veld = td.querySelector<HTMLInputElement>("input.cell-input") ?? vensterVeld(td);
  if (veld) zetTeken(veld, teken);
  else if (pogingen > 0) requestAnimationFrame(() => typIn(td, teken, pogingen - 1));
}

/** Zit `el` in een element dat past bij `selector`, binnen de cel? (Een bord in een pagina zit zelf in de editor.) */
function within(el: HTMLElement, td: HTMLElement, selector: string) {
  const hit = el.closest(selector);
  return Boolean(hit && td.contains(hit));
}

/** Wat het raster van de privékolommen nodig heeft (`usePrivateColumns`). */
export interface PriveCellen {
  waarde: (rowId: string, kolom: string) => string;
  /** Bewaren, met een stap voor Ongedaan maken (in een lopende `batch` samen met de rest). */
  zet: (rowId: string, kolom: string, waarde: string, opts?: { undo?: false }) => void;
}
/** Id van een privékolom in het raster; komt nooit in de gegevens van het bord. */
export const PRIVE = "prive:";
const isPrive = (p: Property) => p.id.startsWith(PRIVE);
/** Zoveel tekens passen er in een privécel (src/lib/personal-columns.ts). */
export const PRIVE_MAX = 1000;

export function useGrid(opts: {
  api: DatabaseApi;
  /** De regels zoals ze op het scherm staan (`rasterLijnen`); onthouden met useMemo. */
  lijnen: Lijn[];
  people: People;
  editable: boolean;
  /** Kolommen die je niet mag aanpassen. */
  readOnly: Set<string>;
  /** Nieuwe regels bij plakken onder de laatste van een blok: met deze waarden (de groep, het hoofditem). */
  nieuweRegel: (lijn: Lijn) => Record<string, PropValue>;
  /** Spatie op een cel: het item aan- of uitvinken (de bestaande selectie met de bulkbalk). */
  onToggleRow?: (row: Lijn["row"]) => void;
  /** Je privékolommen (BO-13): die staan niet in `row.props` en mag je ook invullen op een bord dat je alleen leest. */
  prive: PriveCellen | null;
}) {
  const { api, lijnen, people, editable, readOnly, nieuweRegel, onToggleRow, prive } = opts;
  const [active, setActive] = useState<Pos | null>(null);
  const [anchor, setAnchor] = useState<Pos | null>(null);
  /** De ene tabstop van het raster: de laatst gekozen cel, of de eerste (roving tabindex). */
  const [stop, setStop] = useState<Pos>({ r: 0, c: 0 });
  const breedte = (r: number) => lijnen[r]?.kolommen.length ?? 0;
  const stopNu = active ?? (stop.r < lijnen.length && stop.c <= breedte(stop.r) ? stop : { r: 0, c: 0 });
  const tableRef = useRef<HTMLTableElement | null>(null);
  const range: GridRange | null = active ? normRange(anchor ?? active, active) : null;
  /** De kolom waar je was: door een subitemtabel met minder kolommen lopen brengt je er weer terug. */
  const wens = useRef(0);

  // Regels verschuiven (uitklappen, sorteren, een item erbij): de gekozen cel gaat met zijn regel mee.
  const vorige = useRef(lijnen);
  useLayoutEffect(() => {
    const oud = vorige.current;
    if (oud === lijnen) return;
    vorige.current = lijnen;
    const mee = <P extends Pos | null>(p: P): P => {
      if (!p) return p;
      const r = verschoven(oud, lijnen, p.r);
      return r === p.r ? p : ({ ...p, r } as P);
    };
    setActive(mee);
    setAnchor(mee);
    setStop(mee);
  }, [lijnen]);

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
      const r = Math.max(0, Math.min(lijnen.length - 1, p.r));
      const next = { r, c: Math.max(0, Math.min(lijnen[r]?.kolommen.length ?? 0, p.c)) };
      if (extend) setAnchor((a) => a ?? active ?? next);
      else setAnchor(null);
      setActive(next);
      setStop(next);
      focusCell(next);
    },
    [lijnen, active, focusCell],
  );

  const prop = (r: number, c: number): Property | null => (c === 0 ? null : lijnen[r]?.kolommen[c - 1] ?? null);
  /** Mag je deze kolom hier aanpassen? (Ook kolommen die je niet kunt plakken, zoals een koppeling.) */
  const mag = (r: number, c: number) => {
    const p = prop(r, c);
    if (lijnen[r]?.soort === "geplaatst") return false;
    return p && isPrive(p) ? true : editable && !(p && readOnly.has(p.id));
  };
  const canWrite = (r: number, c: number) => {
    const p = prop(r, c);
    return mag(r, c) && (!p || isPastable(p));
  };
  const names = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p.name])), [people]);
  const valueAt = (r: number, c: number): PropValue => {
    const { row, kolommen } = lijnen[r]!;
    if (c === 0) return row.title;
    const p = kolommen[c - 1]!;
    return isPrive(p) ? (prive?.waarde(row.id, p.id) || null) : (row.props[p.id] ?? null);
  };
  const textAt = (r: number, c: number) => (c === 0 ? lijnen[r]!.row.title : copyText(prop(r, c)!, valueAt(r, c), names));

  /**
   * Veel cellen in één keer: één stap op de stapel, met één melding en Ongedaan maken. Met `keepOpen` horen latere
   * toevoegingen (via `bucket`) nog bij dezelfde stap.
   */
  const apply = useCallback(
    (changes: Wijziging[], label: (n: number) => string, opts: { keepOpen?: boolean; undoLabel?: string } = {}) => {
      const byRow = new Map<string, { title?: string; props: Record<string, PropValue> }>();
      const eigen: { rowId: string; kolom: string; waarde: string }[] = [];
      for (const { r, c, value } of changes) {
        const { row, kolommen } = lijnen[r]!;
        const p = c === 0 ? null : kolommen[c - 1]!;
        if (p && isPrive(p)) {
          eigen.push({ rowId: row.id, kolom: p.id, waarde: String(value ?? "") });
          continue;
        }
        let e = byRow.get(row.id);
        if (!e) byRow.set(row.id, (e = { props: {} }));
        if (p) e.props[p.id] = value;
        else e.title = String(value ?? "");
      }
      const patch = (title: string | undefined, props: Record<string, PropValue>) => ({ ...(title !== undefined ? { title } : {}), ...(Object.keys(props).length ? { props } : {}) });
      const n = changes.length;
      const step = api.batch(
        n > 1 || opts.keepOpen ? (opts.undoLabel ?? t("ongedaanBord.cellen", { n })) : null,
        () => {
          for (const [id, e] of byRow) void api.updateRow(id, patch(e.title, e.props));
          for (const e of eigen) prive?.zet(e.rowId, e.kolom, e.waarde);
        },
        { keepOpen: opts.keepOpen },
      );
      if (n > 1) showToast(label(n), { action: { label: t("ongedaan"), run: () => undoStep(api, step.stepId) } });
      return step;
    },
    [api, lijnen, prive],
  );

  const clearRange = () => {
    if (!range) return;
    const changes: Wijziging[] = [];
    for (const r of regelsInBlok(lijnen, range.r1, range.r2))
      for (let c = Math.max(1, range.c1); c <= range.c2; c++) {
        const p = prop(r, c);
        if (!p || !canWrite(r, c) || valueAt(r, c) === null) continue;
        changes.push({ r, c, value: p.type === "checkbox" ? false : p.type === "multiSelect" || p.type === "person" ? [] : null });
      }
    apply(changes, (n) => t("raster.leeg", { n }));
  };

  const fillDown = () => {
    if (!range) return;
    // Eén cel: de waarde van de cel erboven. Een selectie: de bovenste regel naar de rest.
    const top = range.r1 === range.r2 ? buurInBlok(lijnen, range.r1, -1) : range.r1;
    const changes: Wijziging[] = [];
    for (const r of regelsInBlok(lijnen, top, range.r2)) {
      if (r === top) continue;
      for (let c = range.c1; c <= range.c2; c++) if (canWrite(r, c)) changes.push({ r, c, value: valueAt(top, c) });
    }
    apply(changes, (n) => t("raster.doorgetrokken", { n }));
  };

  const copy = (e: ClipboardEvent) => {
    if (!range) return;
    const grid = regelsInBlok(lijnen, range.r1, range.r2).map((r) => {
      const line: string[] = [];
      for (let c = range.c1; c <= range.c2; c++) line.push(textAt(r, c));
      return line;
    });
    e.clipboardData?.setData("text/plain", toTsv(grid));
    e.preventDefault();
    if (grid.length * (grid[0]?.length ?? 0) > 1) showToast(t("raster.gekopieerd", { n: grid.length * (grid[0]?.length ?? 0) }));
  };

  const paste = async (e: ClipboardEvent) => {
    const eerste = active && lijnen[active.r];
    if (!active || !eerste) return;
    const kolommen = eerste.kolommen;
    if (!editable && !kolommen.some(isPrive)) return;
    const grid = parseTsv(e.clipboardData?.getData("text/plain") ?? "");
    if (!grid.length) return;
    e.preventDefault();
    // Eén waarde in een selectie: overal dezelfde (zoals Excel).
    const spread = grid.length === 1 && grid[0].length === 1 && range && (range.r2 > range.r1 || range.c2 > range.c1);
    const start = spread ? { r: range!.r1, c: range!.c1 } : active;
    // De regels waar het in komt: van dit blok, dus nooit in subitems die er toevallig tussen openstaan.
    const doel = regelsInBlok(lijnen, start.r, spread ? range!.r2 : lijnen.length - 1);
    const height = spread ? doel.length : grid.length;
    const width = spread ? range!.c2 - range!.c1 + 1 : Math.max(...grid.map((g) => g.length));
    const magErbij = editable && eerste.soort !== "geplaatst";
    const standaard = magErbij ? nieuweRegel(eerste) : {};
    const changes: Wijziging[] = [];
    const created = new Map<string, string>(); // nieuwe keuze per veld en naam: één keer maken
    let skipped = 0;
    const extra: { title: string; props: Record<string, PropValue>; eigen: { kolom: string; waarde: string }[] }[] = [];
    for (let i = 0; i < height; i++) {
      const line = spread ? grid[0] : grid[i]!;
      const r = doel[i];
      if (r === undefined && !magErbij) break;
      const fresh = r === undefined ? { title: "", props: { ...standaard }, eigen: [] as { kolom: string; waarde: string }[] } : null;
      for (let j = 0; j < width; j++) {
        const c = start.c + j;
        if (c > kolommen.length) break;
        const text = spread ? line[0]! : (line[j] ?? "");
        const p = c === 0 ? null : kolommen[c - 1]!;
        if (!canWrite(r ?? start.r, c) || (p && isPrive(p) && text.trim().length > PRIVE_MAX)) {
          if (text.trim()) skipped++;
          continue;
        }
        let value: PropValue;
        if (!p) value = text.trim();
        else {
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
        if (!fresh) changes.push({ r: r!, c, value });
        else if (!p) fresh.title = String(value ?? "");
        else if (!isPrive(p)) fresh.props[p.id] = value;
        else if (value) fresh.eigen.push({ kolom: p.id, waarde: String(value) });
      }
      if (fresh && (fresh.title || fresh.eigen.length || Object.keys(fresh.props).length > Object.keys(standaard).length)) extra.push(fresh);
    }
    // Plakken is één stap, ook met de items die erbij komen.
    const { bucket } = apply(changes, (n) => t("raster.geplakt", { n }), { keepOpen: extra.length > 0, undoLabel: t("ongedaanBord.plakken") });
    if (extra.length) {
      for (const x of extra.slice(0, 100)) {
        const row = await api.addRow({ title: x.title, props: x.props as never }, { undo: bucket });
        // Gaat het nieuwe item weer weg, dan gaan deze waarden mee: geen eigen stap.
        if (row) for (const v of x.eigen) prive?.zet(row.id, v.kolom, v.waarde, { undo: false });
      }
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
    if (el.matches(OPEN_VENSTER)) return null;
    return td;
  };

  /** Kun je in deze cel beginnen met typen (naam, tekst, getal, of het zoek- of datumveld van het celvenster)? */
  const typbaar = (r: number, c: number) => {
    const p = prop(r, c);
    return mag(r, c) && (c === 0 || Boolean(p && (typbaarType(p.type) || vensterType(p.type))));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    // Er staat een celvenster open (met de muis geopend, de focus nog op de cel): een letter gaat naar het zoekveld.
    const open = (e.target as HTMLElement).closest?.<HTMLElement>("td[data-c]");
    if (open && isTypteken(e) && !(e.target as HTMLElement).matches("input, textarea")) {
      const veld = vensterVeld(open);
      if (veld) {
        e.preventDefault();
        e.stopPropagation();
        return zetTeken(veld, e.key);
      }
    }
    const td = onCell(e.target);
    if (!td) {
      const el = e.target as HTMLElement;
      const inCel = tableRef.current?.contains(el) && el.closest?.("td[data-c]");
      if (!inCel) return;
      if (e.key === "Escape" && active) {
        // Esc in een tekstveld in de tabel: terug naar de cel.
        requestAnimationFrame(() => cellEl(active)?.focus());
      } else if (e.key === "Enter" && active) {
        // Enter legt het veld vast; daarna staat de focus weer op de cel (en niet nergens).
        const cel = active;
        requestAnimationFrame(() => {
          const nu = document.activeElement;
          if (!nu || nu === document.body || !tableRef.current?.contains(nu)) cellEl(cel)?.focus({ preventScroll: true });
        });
      } else if (e.key === "Tab" && !e.altKey && !e.ctrlKey && !e.metaKey && el.matches?.("input, textarea, select")) {
        // Tab in een veld: vastleggen (het veld verliest de focus) en naar de volgende cel, zoals in Excel.
        const here = { r: Number((inCel as HTMLElement).dataset.r), c: Number((inCel as HTMLElement).dataset.c) };
        const next = here.c + (e.shiftKey ? -1 : 1);
        if (next < 0 || next > breedte(here.r)) return;
        e.preventDefault();
        e.stopPropagation();
        wens.current = next;
        select({ r: here.r, c: next });
      }
      return;
    }
    // Er staat een celvenster open (met de muis geopend, de focus nog op de cel): het raster blijft staan (BO-6).
    if (td.querySelector(OPEN_VENSTER)) return;
    const here = { r: Number(td.dataset.r), c: Number(td.dataset.c) };
    const cur = active ?? here;
    const multi = Boolean(range && (range.r2 > range.r1 || range.c2 > range.c1));
    const actie = rasterToets(e, {
      pos: cur,
      opCel: e.target === td,
      gekozen: active !== null,
      bereik: multi,
      typbaar: typbaar(cur.r, cur.c),
      // Leegmaken en doortrekken letten per cel op je rechten; je privékolommen mag je altijd aanpassen.
      bewerkbaar: editable || mag(cur.r, cur.c),
      maxR: lijnen.length - 1,
      maxC: breedte(cur.r),
    });
    if (!actie) return;
    // Wat we hier afhandelen, hoort niet ook bij de editor eromheen (een bord in een pagina), en ook niet bij de
    // sneltoetsen van de werkplek. Esc gaat wel door: dan sluit ook het zijpaneel, zoals altijd.
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    const cell = cellEl(cur) ?? td;
    switch (actie.soort) {
      case "naar":
        handled();
        if (actie.pos.r === cur.r) {
          wens.current = actie.pos.c;
          select(actie.pos, actie.uitbreiden);
        } else {
          // Een selectie blijft binnen het blok (de items, of de subitems van één item); gewoon lopen gaat overal langs.
          const r = actie.uitbreiden ? buurInBlok(lijnen, cur.r, actie.pos.r > cur.r ? 1 : -1) : actie.pos.r;
          select({ r, c: cur.c === breedte(cur.r) ? Math.max(cur.c, wens.current) : cur.c }, actie.uitbreiden);
        }
        break;
      case "bewerk": {
        handled();
        if (!active) setActive(cur);
        // Bewerken: zoals op de cel klikken. Bij de naam: de potloodknop.
        const target = cell.querySelector<HTMLElement>(cur.c === 0 ? ".rename" : "button, input, a");
        if (target instanceof HTMLInputElement) target.focus();
        else target?.click();
        break;
      }
      case "open": {
        handled();
        // Zoals op de naam klikken: het item in het zijpaneel. De focus blijft op de cel.
        const naam = cell.closest("tr")?.querySelector<HTMLElement>('td[data-c="0"] a.row-link');
        naam?.click();
        break;
      }
      case "rij": {
        handled();
        const lijn = lijnen[cur.r];
        if (lijn?.soort === "item") onToggleRow?.(lijn.row);
        break;
      }
      case "typ": {
        handled();
        const knop = cell.querySelector<HTMLElement>(cur.c === 0 ? ".rename" : '.cell-button, [aria-haspopup="dialog"]');
        if (!knop) break;
        // Meteen tekenen: dan staat het veld er al en valt er bij snel typen geen letter weg.
        flushSync(() => knop.click());
        typIn(cell, actie.teken);
        break;
      }
      case "slik":
        handled();
        break;
      case "los":
        // De cel loslaten; de focus blijft staan, zodat je weet waar je bent.
        setActive(null);
        setAnchor(null);
        break;
      case "bereikWeg":
        setAnchor(null);
        break;
      case "leeg":
        handled();
        clearRange();
        break;
      case "doortrekken":
        handled();
        fillDown();
        break;
    }
  };

  /** Klikken op een cel kiest hem; met Shift erbij wordt het een selectie. */
  const onMouseDown = (e: MouseEvent) => {
    const td = (e.target as HTMLElement).closest<HTMLElement>("td[data-c]");
    if (!td || !tableRef.current?.contains(td)) return;
    const p = { r: Number(td.dataset.r), c: Number(td.dataset.c) };
    wens.current = p.c;
    // Shift en klikken selecteert binnen hetzelfde blok; in een ander blok is het een gewone klik.
    if (e.shiftKey && active && lijnen[active.r]?.blok === lijnen[p.r]?.blok) {
      e.preventDefault();
      setAnchor((a) => a ?? active);
      setActive(p);
      return;
    }
    setAnchor(null);
    setActive(p);
    setStop(p);
    // Op een lege plek in de cel: de cel krijgt de focus (anders pakt de editor eromheen hem).
    if (!within(e.target as HTMLElement, td, "button, input, a, textarea, select, [contenteditable='true'], [draggable='true']")) {
      e.preventDefault();
      td.focus({ preventScroll: true });
    }
  };

  /** Hoort regel `r` bij de selectie? Een subitem tussen twee gekozen items niet. */
  const inBlok = (r: number) => Boolean(active && lijnen[r]?.blok === lijnen[active.r]?.blok);
  const cellProps = (r: number, c: number, base: string) => {
    const current = active?.r === r && active.c === c;
    const selected = inRange(range, r, c) && inBlok(r);
    const multi = selected && range && (range.r2 > range.r1 || range.c2 > range.c1);
    return {
      "data-r": r,
      "data-c": c,
      // Eén tabstop voor het hele raster (BO-11).
      tabIndex: stopNu.r === r && stopNu.c === c ? 0 : -1,
      // Een celvenster geeft de focus na een toets terug aan deze cel (Popover).
      "data-focus-thuis": "",
      "aria-selected": selected || undefined,
      className: base + (current ? " is-active" : "") + (multi ? " is-in-range" : ""),
    };
  };

  // Toetsen, kopiëren en plakken rechtstreeks op de tabel: zo komt de editor eromheen er niet tussen.
  /** Kies de naamcel van een item (na N), zodra het er staat. */
  const wachtOp = useRef<string | null>(null);
  const kiesItem = () => {
    const id = wachtOp.current;
    if (!id) return;
    const r = lijnen.findIndex((x) => x.row.id === id && x.soort !== "geplaatst");
    if (r < 0) return;
    wachtOp.current = null;
    select({ r, c: 0 });
  };
  const handlers = useRef({ onKeyDown, onMouseDown, copy, paste, onCell, kiesItem });
  handlers.current = { onKeyDown, onMouseDown, copy, paste, onCell, kiesItem };
  useEffect(() => {
    const op = (e: Event) => {
      wachtOp.current = (e as CustomEvent<{ rowId: string }>).detail?.rowId ?? null;
      handlers.current.kiesItem();
    };
    window.addEventListener(KIES_ITEM, op);
    return () => window.removeEventListener(KIES_ITEM, op);
  }, []);
  useEffect(() => handlers.current.kiesItem(), [lijnen]);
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
    // Knoppen in de cellen uit de tabvolgorde, ook als ze er later bij komen (BO-11). Klikken blijft gewoon werken.
    const geenTabstop = () => {
      for (const el of table.querySelectorAll<HTMLElement>(GEEN_TABSTOP)) el.tabIndex = -1;
    };
    geenTabstop();
    const kijker = new MutationObserver(geenTabstop);
    kijker.observe(table, { childList: true, subtree: true });
    return () => {
      kijker.disconnect();
      tableRef.current = null;
      table.removeEventListener("keydown", key);
      table.removeEventListener("mousedown", down);
      table.removeEventListener("copy", onCopy);
      table.removeEventListener("paste", onPaste);
    };
  }, []);

  const tableProps = {
    ref: setTable,
    onFocus: (e: React.FocusEvent) => {
      // Met Tab in het raster gekomen (of na een celvenster terug): die cel is de gekozen cel.
      const td = e.target as HTMLElement;
      if (!td.matches?.("td[data-c]") || !tableRef.current?.contains(td)) return;
      const p = { r: Number(td.dataset.r), c: Number(td.dataset.c) };
      setStop(p);
      if (active?.r === p.r && active.c === p.c) return;
      wens.current = p.c;
      setAnchor(null);
      setActive(p);
    },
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
    const a = (active && active.r === r ? `a${active.c}` : "") + (stopNu.r === r ? `t${stopNu.c}` : "");
    const multi = range && (range.r2 > range.r1 || range.c2 > range.c1);
    const inR = range && r >= range.r1 && r <= range.r2 && inBlok(r) ? `s${range.c1}-${range.c2}${multi ? "m" : ""}` : "";
    return a + inR;
  };

  return { cellProps, tableProps, active, rowKey };
}
