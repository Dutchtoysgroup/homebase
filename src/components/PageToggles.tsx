"use client";

import { useEffect, useOptimistic, useTransition } from "react";
import { Maximize2, Minimize2, Star } from "lucide-react";
import { favorite, toggleFullWidth } from "@/app/actions";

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
      onClick={() =>
        start(async () => {
          setFav(!fav);
          await favorite(form({ pageId }));
        })
      }
    >
      <Star aria-hidden /> Favoriet
    </button>
  );
}

/** Smal of volle breedte: de pagina verspringt meteen, opslaan gebeurt erachteraan. */
export function WidthToggle({ pageId, initial }: { pageId: string; initial: boolean }) {
  const [full, setFull] = useOptimistic(initial);
  const [, start] = useTransition();
  useEffect(() => {
    document.querySelector("article.page")?.classList.toggle("page-full", full);
  }, [full]);
  return (
    <button
      type="button"
      className="btn ghost"
      title={full ? "Smalle pagina" : "Volle breedte"}
      onClick={() =>
        start(async () => {
          setFull(!full);
          await toggleFullWidth(form({ pageId, fullWidth: String(!full) }));
        })
      }
    >
      {full ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
      {full ? "Smal" : "Breed"}
    </button>
  );
}
