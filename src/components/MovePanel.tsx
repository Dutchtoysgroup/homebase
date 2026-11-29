"use client";

import { useRef, useState } from "react";
import { FolderInput } from "lucide-react";
import { getMoveTargets, move } from "@/app/actions";
import { SubmitButton } from "./SubmitButton";
import { Bone } from "./Skeletons";

/** Verplaatsen: de lijst met plekken wordt pas opgehaald als je het paneel openklapt. */
export function MovePanel({ pageId }: { pageId: string }) {
  const [targets, setTargets] = useState<{ value: string; label: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(false);
  const load = () => {
    if (asked.current) return;
    asked.current = true;
    getMoveTargets(pageId).then(setTargets, () => {
      asked.current = false;
      setError("De plekken konden niet geladen worden.");
    });
  };
  return (
    <details
      className="panel"
      onToggle={(e) => {
        if ((e.currentTarget as HTMLDetailsElement).open) load();
      }}
      // Alvast ophalen bij aanwijzen, zodat de lijst er bij openklappen meestal al is.
      onPointerEnter={load}
    >
      <summary><FolderInput aria-hidden /> Verplaatsen</summary>
      <div>
        {error && <p className="db-error">{error}</p>}
        {!targets && !error && <Bone h={36} style={{ borderRadius: 8 }} />}
        {targets && (
          <form action={move} className="row">
            <input type="hidden" name="pageId" value={pageId} />
            <select name="target" id="move-target" aria-label="Nieuwe plek" style={{ flex: 1, minWidth: 0 }}>
              {targets.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
            <SubmitButton className="btn">Verplaatsen</SubmitButton>
          </form>
        )}
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>Subpagina&apos;s gaan mee. Ook naar een gedeelde ruimte, zoals de Social Media Hub.</p>
      </div>
    </details>
  );
}
