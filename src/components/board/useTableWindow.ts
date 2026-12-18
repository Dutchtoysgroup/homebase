"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Row } from "@/lib/db-model";
import { LARGE } from "./board-model";

const HEIGHT = 38; // .mb-table td
const BATCH = 5;
const FIRST = 20;

/** Geschatte ruimte van kop, rijen, invoerregel en totalen bij de standaard rijhoogte. */
export function tableHeight(rows: number, canAdd: boolean, summary: boolean) {
  return 35 + rows * HEIGHT + (canAdd ? 36 : 0) + (summary ? 39 : 0);
}

export function useTableReady(defer: boolean) {
  const [ready, setReady] = useState(false);
  const placeholder = useRef<HTMLDivElement>(null);
  const pending = defer && !ready;
  useEffect(() => {
    const el = placeholder.current;
    if (!pending || !el) return;
    if (typeof IntersectionObserver === "undefined") {
      setReady(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setReady(true);
    }, { rootMargin: "24px 0px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [pending]);
  return { pending, placeholder, reveal: ready ? undefined : () => setReady(true) };
}

/** Het eerste item dat tot voorbij y loopt. */
function firstAt(tops: number[], y: number) {
  let lo = 0;
  let hi = tops.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (tops[mid + 1]! <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** De volledige lijst blijft de bron voor de selectie, het klembord, het slepen en totalen.
 * De tabel tekent alleen de rijen in en vlak rond het venster. Een open subitem, actief invoerveld
 * of gesleepte rij blijft bestaan, ook als je naar de andere kant van de groep scrolt. */
export function useTableWindow(rows: Row[], enabled: boolean, expanded: Set<string>, active?: number, placed = "") {
  const container = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState(() => new Map<string, number>());
  const [viewport, setViewport] = useState({ from: 0, to: FIRST, focused: -1 });
  const [dragging, setDragging] = useState<string | null>(null);
  const tall = rows.length > LARGE;
  const layout = useMemo(() => {
    if (!enabled || !tall) return null;
    const tops = [0];
    const keep: number[] = placed ? placed.split(",").map(Number).filter(i => i < rows.length) : [];
    const rowNumbers: number[] = [];
    let rowCount = 1; // kopregel
    for (const [i, row] of rows.entries()) {
      rowNumbers.push(++rowCount);
      const open = expanded.has(row.id);
      if (open || row.id === dragging) keep.push(i);
      if (open) rowCount++; // De subitemtabel neemt één extra rij in de hoofdtabel in.
      tops.push(tops[i]! + (sizes.get(row.id) ?? HEIGHT));
    }
    return { tops, keep, rowNumbers, rowCount };
  }, [rows, sizes, expanded, dragging, enabled, tall, placed]);

  useLayoutEffect(() => {
    const el = container.current;
    const table = el?.querySelector("table");
    if (!el || !table || !layout) return;
    const { tops } = layout;
    let lastFirst = -1;
    let lastHeight = -1;
    const update = () => {
      const first = firstAt(tops, el.scrollTop);
      // Horizontaal scrollen en kleine bewegingen binnen dezelfde rij vragen geen render.
      const height = el.clientHeight;
      if (lastFirst === first && lastHeight === height) return;
      lastFirst = first;
      lastHeight = height;
      const from = Math.max(0, Math.floor(first / BATCH) * BATCH - BATCH);
      const to = Math.max(FIRST, Math.ceil(first / BATCH) * BATCH + Math.ceil(height / HEIGHT) + 3);
      const focus = document.activeElement?.closest<HTMLElement>("tr[data-row]");
      const focused = focus && el.contains(focus) ? Number(focus.dataset.row) : -1;
      setViewport((w) => w.from === from && w.to === to && w.focused === focused ? w : { from, to, focused });
    };
    const measure = () => {
      // De meeste rijen zijn precies 38 px. Meet alleen de aanwezige rijen, ook na uitklappen
      // en het aanpassen van kolombreedtes. Reken met werkelijke hoogten als die afwijken.
      let next: Map<string, number> | undefined;
      for (const tr of table.tBodies[0]!.rows) {
        if (!tr.hasAttribute("data-row")) continue;
        const row = rows[Number(tr.dataset.row)];
        if (!row) continue;
        const sub = tr.nextElementSibling;
        const height = tr.offsetHeight + (sub instanceof HTMLElement && sub.classList.contains("mb-sub-wrap") ? sub.offsetHeight : 0);
        if (!height || height === (sizes.get(row.id) ?? HEIGHT)) continue;
        next ??= new Map(sizes);
        if (height === HEIGHT) next.delete(row.id);
        else next.set(row.id, height);
      }
      if (next) setSizes(next);
      update();
    };
    update();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    observer?.observe(table);
    if (!observer) measure();
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      observer?.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [layout, rows, sizes]);

  const shown: { row: Row; index: number; gap: number }[] = [];
  let bottom = 0;
  if (layout) {
    const { tops, keep } = layout;
    const from = Math.min(viewport.from, Math.max(0, rows.length - FIRST));
    const indexes = new Set(keep);
    if (active !== undefined && active >= 0 && active < rows.length) indexes.add(active);
    if (viewport.focused >= 0 && viewport.focused < rows.length) indexes.add(viewport.focused);
    for (let i = from; i < Math.min(rows.length, viewport.to); i++) indexes.add(i);
    let pos = 0;
    for (const index of [...indexes].sort((a, b) => a - b)) {
      shown.push({ row: rows[index]!, index, gap: tops[index]! - pos });
      pos = tops[index + 1]!;
    }
    bottom = tops[rows.length]! - pos;
  } else if (enabled) {
    rows.forEach((row, index) => shown.push({ row, index, gap: 0 }));
  }
  return { container, shown, bottom, tall, setDragging, rowNumbers: layout?.rowNumbers, rowCount: layout?.rowCount };
}
