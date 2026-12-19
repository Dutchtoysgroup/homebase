"use client";

import { useEffect, useRef, useState } from "react";

// Eén waarnemer per afstand, ook als er honderden items op het scherm staan.
const observers = new Map<string, { observer: IntersectionObserver; listeners: Map<Element, () => void> }>();

function watch(element: Element, rootMargin: string, reveal: () => void) {
  let group = observers.get(rootMargin);
  if (!group) {
    const listeners = new Map<Element, () => void>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) listeners.get(entry.target)?.();
    }, { rootMargin });
    group = { observer, listeners };
    observers.set(rootMargin, group);
  }
  const { observer, listeners } = group;
  listeners.set(element, reveal);
  observer.observe(element);
  return () => {
    observer.unobserve(element);
    listeners.delete(element);
    if (!listeners.size) observers.delete(rootMargin);
  };
}

/** Vul het gereserveerde vlak bij naderen of toetsenbordfocus. Eenmaal getoond blijft
 * de inhoud staan, zodat de focus, concepten en versleepte items behouden blijven. */
export function useNearViewport<T extends HTMLElement = HTMLDivElement>(defer: boolean, rootMargin = "24px 0px") {
  const [ready, setReady] = useState(false);
  const placeholder = useRef<T>(null);
  const pending = defer && !ready;
  useEffect(() => {
    const el = placeholder.current;
    if (!pending || !el) return;
    if (typeof IntersectionObserver === "undefined") {
      setReady(true);
      return;
    }
    return watch(el, rootMargin, () => setReady(true));
  }, [pending, rootMargin]);
  return { pending, placeholder, reveal: ready ? undefined : () => setReady(true) };
}
