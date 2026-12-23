"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarCheck, CalendarRange, CircleCheckBig, Inbox, Layers, Pin, Share2, Users } from "lucide-react";
import { type DbSchema, type Option, type Property, type Row, type View } from "@/lib/db-model";
import { DONE_PROPERTY_NAME, DUE_PROPERTY_NAME, type ListView, type NoteItem, type SmartKey } from "@/lib/notes-model";
import type { DatabaseApi } from "../useDatabase";
import { formatDay } from "@/lib/datum";
import type { NotesPrefs } from "@/lib/ui-prefs";
import type { GedeeldePagina } from "@/lib/gedeeld";
import type { GedeeldeLijst } from "@/lib/lijst-delen";
import type { Ontvanger } from "@/lib/lijst-delen-model";

/** Gedeeld door TickTickView en zijn delen: types, vaste waarden, kleine hulpjes en de verstelbare kolommen. */

export type NotesMode = "full" | "page" | "widget";
export type Sort = "updated" | "created" | "title" | "due" | "priority";
export type CachedNote = { state: string | null; editable: boolean; updatedAt?: string };

export const SORT_LABELS: Record<Sort, string> = { updated: "Laatst bewerkt", created: "Laatst gemaakt", title: "Naam (A–Z)", due: "Deadline", priority: "Prioriteit" };
export const SORT_ORDER: Sort[] = ["updated", "due", "priority", "created", "title"];
export const VIEW_LABELS: Record<ListView, string> = { list: "Lijst", board: "Kolommen", calendar: "Kalender" };
export const KEY = (databaseId: string) => `homebase:notities:${databaseId}`;
export const MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
export const PREVIEW = 160;
export const WIDGET_ROWS = 6;
export const PALETTE = ["blue", "green", "orange", "pink", "purple", "yellow", "red", "brown", "gray"] as const;
export const SMART_ICONS: Record<SmartKey, typeof Inbox> = { all: Layers, today: CalendarCheck, week: CalendarRange, inbox: Inbox, pinned: Pin, assigned: Users, shared: Share2, done: CircleCheckBig };
export type Wanted = { name: string; type: Property["type"]; options?: Option[]; relation?: Property["relation"]; subitems?: boolean };
export const TASK_FIELDS: Wanted[] = [
  { name: DUE_PROPERTY_NAME, type: "date" },
  { name: DONE_PROPERTY_NAME, type: "checkbox" },
];

/** Wanneer een notitie bewerkt of gemaakt is, in de vaste notatie (F1): "Vandaag 14:05", "Gisteren", "ma 23 nov". */
export function noteDate(iso: string, opties: { today?: string; inZin?: boolean } = {}): string {
  return formatDay(iso, { ...opties, tijd: "vandaag" });
}

export function bytesToB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export interface Stored {
  list?: string;
  /** Van vóór 1.30: één sortering voor alles (geldt nu nog voor notitielijsten zonder eigen keuze). */
  sort?: Sort;
  /** Sortering per lijst; zonder keuze sorteren takenlijsten op deadline en notitielijsten op laatst bewerkt. */
  sorts?: Record<string, Sort>;
  selected?: string;
  side?: boolean;
  views?: Record<string, ListView>;
  closed?: string[];
}
export function readStored(key: string): Stored {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}");
  } catch {
    return {};
  }
}

export const isTyping = (el: EventTarget | null) => Boolean((el as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable='true'], [contenteditable=''], dialog[open]"));

/** Een database met status en datum als extra takenlijst: je To Do of Kalender en taken (alleen op het scherm Notities). */
export interface TodoSource {
  /** TODO_LIST of CALENDAR_LIST. */
  listId: string;
  api: DatabaseApi;
  databaseId: string;
  title: string;
  schema: DbSchema;
  rows: Row[];
  editable: boolean;
  schemaEditable: boolean;
  previews?: Record<string, string>;
}

/** Taken van borden en gedeelde databases waar je bij staat (alleen op het scherm Notities, als dat aan staat). */
export interface AssignedSource {
  show: boolean;
  items: NoteItem[];
  previews?: Record<string, string>;
  reload: () => Promise<void> | void;
  onToggle: (show: boolean) => void;
}

/** Gedeelde notities: van collega's met jou gedeeld (`items`), en welke van je eigen items je hebt gedeeld (`mine`). */
export interface SharedSource {
  items: NoteItem[];
  mine: Record<string, string[]>;
  /** Dezelfde mensen als `mine`, met id voor de foto. */
  people?: Record<string, { id: string | null; name: string }[]>;
  /** Hele lijsten die collega's met jou delen, je eigen gedeelde lijsten (per optie-id, met wie) en wie er in jouw lijst iets toevoegde. */
  lijsten: GedeeldeLijst[];
  /** Pagina's en borden die collega's met jou delen. */
  paginas: GedeeldePagina[];
  mijnLijsten: Record<string, Ontvanger[]>;
  makers: Record<string, { id: string; name: string }>;
  previews?: Record<string, string>;
  reload: () => Promise<void> | void;
}

export interface ItemLinksSource {
  /** Per to-do-id: het item op een bord waar hij bij hoort. */
  links: Record<string, { id: string; title: string }>;
  set: (todoId: string, title: string, item: { id: string; title: string } | null) => Promise<void>;
}

export interface NotesProps {
  mode: NotesMode;
  /** Alleen je notities en wat met je gedeeld is, met de indeling van notities-model.ts (Labs-flag alleen-notities). */
  alleenNotities?: boolean;
  api: DatabaseApi;
  databaseId: string;
  databaseTitle: string;
  schema: DbSchema;
  view: View;
  rows: Row[];
  editable: boolean;
  schemaEditable: boolean;
  previews?: Record<string, string>;
  sources?: TodoSource[];
  assigned?: AssignedSource;
  shared?: SharedSource;
  /** To-do's bij een item (1.50): bij welk item je eigen to-do's horen, en dat aanpassen. Alleen bij je eigen Notities. */
  itemLinks?: ItemLinksSource;
  /** Persoonlijke herinneringen die bij het laden van /notities al beschikbaar zijn. */
  initialReminders?: { byId: Record<string, string>; loadedAt: number };
  /** Op je eigen scherm haalt dezelfde actie ook de gedeelde en toegewezen items op. */
  refreshSources?: () => Promise<Record<string, string> | null>;
  /** Alleen "full": de lijst uit de URL (?lijst=today). */
  initialList?: string | null;
  /** Alleen "full": wat je hier koos (lijst, zijbalk, weergaven), uit de cookie, zodat de server het al tekent (NT-16). */
  initialPrefs?: NotesPrefs | null;
  /** Alleen "full": de notitie uit de URL. */
  initialSelected?: string | null;
}

// ---------------------------------------------------------------------------------------------
// Kolommen breder of smaller slepen (lijsten | overzicht | notitie)
// ---------------------------------------------------------------------------------------------

export type Which = "side" | "list" | "detail";
export const LAYOUT_KEY = "homebase:notities:kolommen";
export const DEFAULT_WIDTHS: Record<Which, number> = { side: 236, list: 358, detail: 420 };
export const MIN: Record<Which, number> = { side: 150, list: 220, detail: 300 };
export const MAX: Record<Which, number> = { side: 380, list: 720, detail: 900 };
/** Zoveel ruimte houdt de notitie (of bij Kolommen/Kalender het midden) altijd. */
export const KEEP = 320;

export function useColumnWidths(rootRef: React.RefObject<HTMLDivElement | null>, sideOpen: boolean) {
  const [preferred, setWidths] = useState<Record<Which, number>>(DEFAULT_WIDTHS);
  const [available, setAvailable] = useState(1400);
  // Houd de opgeslagen voorkeur vast. Pas alleen de zichtbare breedtes aan bij een smaller venster.
  const side = sideOpen ? Math.max(MIN.side, Math.min(preferred.side, available - MIN.list - KEEP)) : 0;
  const widths = {
    side: sideOpen ? side : preferred.side,
    list: Math.max(MIN.list, Math.min(preferred.list, available - side - KEEP)),
    detail: Math.max(MIN.detail, Math.min(preferred.detail, available - side - KEEP)),
  };
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const update = () => setAvailable(el.clientWidth);
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [rootRef]);
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "{}") as Partial<Record<Which, number>>;
      setWidths((w) => ({ ...w, ...Object.fromEntries(Object.entries(saved).filter(([, v]) => typeof v === "number")) }));
    } catch {
      /* geen opslag beschikbaar */
    }
    const mq = window.matchMedia("(min-width: 900px)");
    const update = () => setDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  /** Binnen de grenzen, en zo dat er naast de kolommen nog genoeg ruimte overblijft. */
  const clamp = useCallback(
    (which: Which, value: number, current: Record<Which, number>) => {
      const total = rootRef.current?.getBoundingClientRect().width ?? 1400;
      const others = which === "side" ? Math.min(current.list, widths.list) : side;
      const room = Math.max(MIN[which], total - others - KEEP);
      return Math.round(Math.min(MAX[which], room, Math.max(MIN[which], value)));
    },
    [rootRef, side, widths.list],
  );
  const set = useCallback(
    (which: Which, value: number, save = false) =>
      setWidths((w) => {
        const next = { ...w, [which]: clamp(which, value, w) };
        if (save)
          try {
            localStorage.setItem(LAYOUT_KEY, JSON.stringify(next));
          } catch {
            /* geen opslag beschikbaar */
          }
        return next;
      }),
    [clamp],
  );
  const columns = ({ sideOpen, wide, detailOpen }: { sideOpen: boolean; wide: boolean; detailOpen: boolean }) => {
    const side = sideOpen ? `${widths.side}px` : "0";
    return wide ? `${side} minmax(0, 1fr) ${detailOpen ? `${widths.detail}px` : "0"}` : `${side} ${widths.list}px minmax(0, 1fr)`;
  };
  return { widths, desktop, set, columns, reset: (which: Which) => set(which, DEFAULT_WIDTHS[which], true) };
}

/** Sleepbare scheidingslijn; ook met pijltjes (16 px per stap, met Shift 64) en dubbelklik voor de standaardbreedte. */
export function ColumnHandle({ label, which, layout, left, right }: { label: string; which: Which; layout: ReturnType<typeof useColumnWidths>; left?: number; right?: number }) {
  const start = useRef<{ x: number; w: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const dir = which === "detail" ? -1 : 1; // het notitiepaneel groeit naar links
  const value = layout.widths[which];
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={MIN[which]}
      aria-valuemax={MAX[which]}
      tabIndex={0}
      title={`${label}: slepen, of dubbelklikken voor de standaardbreedte`}
      className={"tt-resizer" + (dragging ? " dragging" : "")}
      style={right !== undefined ? { right: right - 4 } : { left: (left ?? 0) - 4 }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, w: value };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        layout.set(which, start.current.w + dir * (e.clientX - start.current.x));
      }}
      onPointerUp={(e) => {
        if (!start.current) return;
        layout.set(which, start.current.w + dir * (e.clientX - start.current.x), true);
        start.current = null;
        setDragging(false);
      }}
      onPointerCancel={() => {
        start.current = null;
        setDragging(false);
      }}
      onDoubleClick={() => layout.reset(which)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          e.stopPropagation();
          layout.set(which, value + (e.key === "ArrowRight" ? step : -step) * dir, true);
        } else if (e.key === "Home" || e.key === "End") {
          e.preventDefault();
          layout.set(which, e.key === "Home" ? MIN[which] : MAX[which], true);
        }
      }}
    />
  );
}
