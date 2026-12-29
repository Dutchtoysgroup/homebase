"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { t } from "@/lib/teksten";
import { useLiveTitles } from "@/lib/live-titles";
import { PageMenu, type MenuGuess, type MenuPage } from "./PageMenu";
import { duplicatePageWithUndo, trashPageWithUndo } from "./PageUndo";

/**
 * De knop ⋯ in de topbalk van een pagina (PB-10): hetzelfde menu als in de zijbalk, met ook Delen erin. Eerst stonden
 * Delen, Verplaatsen en Naar prullenbak als losse knoppen onder elke pagina.
 */
export function PaginaMenu({ page, rechten, gedeeld, sjabloon }: { page: MenuPage; rechten: MenuGuess; gedeeld: number; sjabloon?: boolean }) {
  const router = useRouter();
  const knop = useRef<HTMLButtonElement>(null);
  const stondOpen = useRef(false);
  const [plek, setPlek] = useState<{ x: number; y: number } | null>(null);
  const [aantal, setAantal] = useState(gedeeld);
  useEffect(() => setAantal(gedeeld), [gedeeld]);
  const titel = useLiveTitles()(page.id, page.title);
  return (
    <>
      <button
        ref={knop}
        type="button"
        className={"btn ghost" + (plek ? " active" : "")}
        aria-label={t("pagina.meer")}
        title={t("pagina.meer")}
        aria-haspopup="menu"
        aria-expanded={Boolean(plek)}
        // Een klik ernaast sluit het menu al; zonder dit ging het met dezelfde klik weer open.
        onPointerDown={() => (stondOpen.current = Boolean(plek))}
        onClick={(e) => {
          const sluit = stondOpen.current;
          stondOpen.current = false;
          if (sluit) return setPlek(null);
          const r = e.currentTarget.getBoundingClientRect();
          setPlek({ x: r.right - 270, y: r.bottom + 4 });
        }}
      >
        <MoreHorizontal aria-hidden />
      </button>
      {plek && (
        <PageMenu
          page={page}
          title={titel}
          anchor={plek}
          guess={rechten}
          delen={{ aantal, onAantal: setAantal }}
          sjabloon={sjabloon}
          returnFocus={knop.current}
          onClose={() => setPlek(null)}
          actions={{
            duplicate: (p) => void duplicatePageWithUndo(router, p.id),
            rename: () => {
              const veld = document.getElementById("page-title") as HTMLTextAreaElement | null;
              veld?.focus();
              veld?.select();
            },
            trash: (p) => void trashPageWithUndo(router, { id: p.id, title: titel }, { leave: true }),
            moved: () => router.refresh(),
          }}
        />
      )}
    </>
  );
}
