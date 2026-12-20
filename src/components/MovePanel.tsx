"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FolderInput } from "lucide-react";
import { getMoveTargets, movePageAction } from "@/app/actions";
import { t } from "@/lib/teksten";
import { isPlace, pageMoveStep } from "@/lib/undo-steps";
import { SubmitButton } from "./SubmitButton";
import { Bone } from "./Skeletons";
import { showToast } from "./Toast";
import { offerUndo } from "./UndoLayer";

/**
 * Verplaatsen: de lijst met plekken wordt pas opgehaald als je het paneel openklapt. Daarna een melding met Ongedaan
 * maken (F3): terug naar de oude plek.
 */
export function MovePanel({ pageId, title }: { pageId: string; title: string }) {
  const router = useRouter();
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
          <form
            className="row"
            action={async (form) => {
              const target = String(form.get("target") ?? "");
              const r = await movePageAction(pageId, target).catch(() => ({ ok: false as const, error: t("ongedaan2.mislukt") }));
              if (!r.ok) return setError(r.error);
              setError(null);
              // "Privé (bovenaan)" wordt "Privé", "Privé /   Plan" wordt "Plan" (zoals in het paginamenu).
              const label = targets.find((x) => x.value === target)?.label ?? "";
              const place = (target.startsWith("space:") ? label.replace(/ \(bovenaan\)$/, "") : label.split(" / ").slice(1).join(" / ") || label).trim();
              const step = isPlace(r.from) ? pageMoveStep({ id: pageId, title }, r.from, { move: movePageAction, after: () => router.refresh() }) : null;
              const text = t("ongedaan2.pagina.verplaatst", { titel: title || t("item.naamloos"), plek: place });
              if (step) offerUndo(text, step);
              else showToast(text);
              router.refresh();
            }}
          >
            <select name="target" id="move-target" aria-label={t("ongedaan2.pagina.nieuwePlek")} style={{ flex: 1, minWidth: 0 }}>
              {targets.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </select>
            <SubmitButton className="btn">{t("ongedaan2.pagina.verplaatsen")}</SubmitButton>
          </form>
        )}
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>Subpagina&apos;s gaan mee. Ook naar een team, zoals de Social Media Hub.</p>
      </div>
    </details>
  );
}
