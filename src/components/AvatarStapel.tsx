"use client";

import { AvatarFace } from "./Avatar";
import { UsersRound } from "lucide-react";

export interface Persoon {
  /** null bij een team. */
  id: string | null;
  name: string;
}

const letters = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

/** Eén klein rondje met de foto of initialen van een collega. */
export function Rondje({ persoon }: { persoon: Persoon }) {
  return (
    <span className={"mb-avatar small" + (persoon.id ? "" : " empty")} aria-hidden>
      {persoon.id ? <AvatarFace userId={persoon.id}>{letters(persoon.name)}</AvatarFace> : <UsersRound />}
    </span>
  );
}

/** Hooguit `max` rondjes naast elkaar; de namen staan in `label` (ook voor wie de foto's niet ziet). */
export function AvatarStapel({ mensen, label, max = 2 }: { mensen: Persoon[]; label: string; max?: number }) {
  return (
    <span className="mb-avatars avatar-stapel" role="img" aria-label={label} title={label}>
      {mensen.slice(0, max).map((p) => <Rondje key={p.id ?? p.name} persoon={p} />)}
    </span>
  );
}
