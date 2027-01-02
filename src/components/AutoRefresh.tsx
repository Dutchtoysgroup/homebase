"use client";

import { visibleInterval } from "@/lib/visible-interval";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Ververst de pagina zolang hij open staat, bijvoorbeeld tijdens een import. */
export function AutoRefresh({ everyMs }: { everyMs: number }) {
  const router = useRouter();
  useEffect(() => {
    return visibleInterval(everyMs, () => router.refresh());
  }, [router, everyMs]);
  return null;
}
