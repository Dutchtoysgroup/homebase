"use client";

import { useSyncExternalStore } from "react";
import { EMPTY_PAGE_FILTER, type PageFilter } from "@/lib/page-filter";

/**
 * De gedeelde filters van de pagina die nu open is (kopregel, plan 4.8 punt 4). Een losse winkel en geen React-context,
 * omdat de blokken in de editor via BlockNote worden getekend. De blokken melden welke personen en borden ze zien; de
 * kopregel toont die. Het filter zelf blijft per pagina in deze browser bewaard.
 */

interface State {
  pageId: string;
  filter: PageFilter;
  /** Personen uit de borden van de blokken (id → naam). */
  people: Record<string, string>;
  /** Borden van de blokken (id → titel). */
  boards: Record<string, string>;
  /** Borden die nu zelf als blok in de tekst staan; null zolang de editor er nog niet is. Voor de subpagina's eronder. */
  bordblokken: string[] | null;
}

const KEY = (pageId: string) => `homebase:paginafilter:${pageId}`;
let state: State = { pageId: "", filter: EMPTY_PAGE_FILTER, people: {}, boards: {}, bordblokken: null };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function save() {
  if (!state.pageId) return;
  try {
    localStorage.setItem(KEY(state.pageId), JSON.stringify(state.filter));
  } catch {
    /* geen opslag beschikbaar */
  }
}

export const pageFilterStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  get: () => state,
  /** Een andere pagina openen: het filter van die pagina terughalen. */
  open(pageId: string) {
    if (state.pageId === pageId) return;
    let filter = EMPTY_PAGE_FILTER;
    try {
      const raw = JSON.parse(localStorage.getItem(KEY(pageId)) ?? "null") as Partial<PageFilter> | null;
      if (raw && typeof raw === "object") {
        filter = {
          people: Array.isArray(raw.people) ? raw.people.filter((x) => typeof x === "string").slice(0, 20) : [],
          text: typeof raw.text === "string" ? raw.text.slice(0, 100) : "",
          from: typeof raw.from === "string" ? raw.from : "",
          to: typeof raw.to === "string" ? raw.to : "",
        };
      }
    } catch {
      /* geen opslag of kapotte waarde */
    }
    state = { pageId, filter, people: {}, boards: {}, bordblokken: null };
    emit();
  },
  close(pageId: string) {
    if (state.pageId !== pageId) return;
    state = { pageId: "", filter: EMPTY_PAGE_FILTER, people: {}, boards: {}, bordblokken: null };
    emit();
  },
  set(patch: Partial<PageFilter>) {
    state = { ...state, filter: { ...state.filter, ...patch } };
    save();
    emit();
  },
  zetBordblokken(pageId: string, ids: string[]) {
    if (state.pageId !== pageId || state.bordblokken?.join() === ids.join()) return;
    state = { ...state, bordblokken: ids };
    emit();
  },
  /** Een blok meldt een bord met zijn personen. Alleen bij iets nieuws een nieuwe stand (anders tekenen we eindeloos). */
  report(board: { id: string; title: string; people: { id: string; name: string }[] }) {
    const fresh = state.boards[board.id] !== board.title || board.people.some((p) => state.people[p.id] !== p.name);
    if (!fresh) return;
    state = {
      ...state,
      boards: { ...state.boards, [board.id]: board.title },
      people: { ...state.people, ...Object.fromEntries(board.people.map((p) => [p.id, p.name])) },
    };
    emit();
  },
};

const getFilter = () => state.filter;
const getState = () => state;
const getEmpty = () => EMPTY_PAGE_FILTER;

/** Het gedeelde filter van de open pagina (leeg buiten een pagina). */
export function usePageFilter(): PageFilter {
  return useSyncExternalStore(pageFilterStore.subscribe, getFilter, getEmpty);
}

export function usePageFilterState(): State {
  return useSyncExternalStore(pageFilterStore.subscribe, getState, getState);
}

const geenBlokken = () => null;
/** De borden die nu als blok in de tekst van deze pagina staan, of null als de editor er (nog) niet is. */
export function useBordblokken(pageId: string): string[] | null {
  return useSyncExternalStore(pageFilterStore.subscribe, () => (state.pageId === pageId ? state.bordblokken : null), geenBlokken);
}
