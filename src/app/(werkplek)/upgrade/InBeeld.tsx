"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Start de animatie van een grafiek zodra hij in beeld komt. Zonder JavaScript staat de grafiek er meteen. */
export function InBeeld({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      el.dataset.show = "nu";
      io.disconnect();
    }, { threshold: 0.35 });
    el.dataset.show = "straks";
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className={className}>{children}</div>;
}
