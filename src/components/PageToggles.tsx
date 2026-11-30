"use client";

import { useOptimistic, useTransition } from "react";
import { Star } from "lucide-react";
import { favorite } from "@/app/actions";

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

/** Favoriet: de ster verandert meteen; de zijbalk volgt zodra de server klaar is. */
export function FavoriteButton({ pageId, initial }: { pageId: string; initial: boolean }) {
  const [fav, setFav] = useOptimistic(initial);
  const [, start] = useTransition();
  return (
    <button
      type="button"
      className={"btn ghost" + (fav ? " active" : "")}
      aria-pressed={fav}
      aria-label="Favoriet"
      onClick={() =>
        start(async () => {
          setFav(!fav);
          await favorite(form({ pageId }));
        })
      }
    >
      <Star aria-hidden /> <span className="btn-label">Favoriet</span>
    </button>
  );
}
