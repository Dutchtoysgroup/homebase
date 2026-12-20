"use client";

import { useSyncExternalStore, type ButtonHTMLAttributes } from "react";
import { useRouter } from "next/navigation";
import { createPageAction } from "@/app/actions";
import { opslaan } from "./opslaan";

/**
 * Nieuwe pagina zonder wachten (F6, FU-6): na een klik staat "Naamloos" meteen in de zijbalk, op de plek waar de
 * pagina komt; de server maakt hem en opent hem. Geen draaiend rondje en geen uitgeschakelde knop meer
 * (`SubmitButton`). Lukt het niet, dan verdwijnt de regel weer met "Niet opgeslagen · Opnieuw".
 *
 * De serveractie `createPageAction` geeft het echte id terug; daarna opent de knop de pagina.
 */

export type PendingPage = { temp: string; spaceId?: string; parentId?: string; real?: string };

let pending: PendingPage[] = [];
const listeners = new Set<() => void>();
const EMPTY: PendingPage[] = [];

function set(next: PendingPage[]) {
  pending = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** Pagina's die net zijn aangemaakt, voor de paginaboom. */
export function usePendingPages(): PendingPage[] {
  return useSyncExternalStore(subscribe, () => pending, () => EMPTY);
}

export function createPage(target: { spaceId?: string; parentId?: string }, open: (href: string) => void) {
  void opslaan<string>({
    create: true,
    apply: (temp) => set([...pending, { temp, ...target }]),
    send: () => createPageAction(target).then((r) => r.id),
    idOf: (id) => id,
    // De regel blijft tot de zijbalk de echte pagina kent (die komt met dezelfde serverronde), dan maakt hij plaats.
    commit: (id, temp) => {
      open(`/p/${id}`);
      set(pending.map((p) => (p.temp === temp ? { ...p, real: id } : p)));
      setTimeout(() => set(pending.filter((p) => p.temp !== temp)), 10_000);
    },
    revert: (temp) => set(pending.filter((p) => p.temp !== temp)),
  });
}

/** De knop "+" (of "Subpagina"): zelfde vorm als voorheen, maar zonder formulier en zonder wachten. */
export function NewPageButton({ spaceId, parentId, onClick, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { spaceId?: string; parentId?: string }) {
  const router = useRouter();
  return (
    <button
      {...rest}
      type="button"
      onClick={(e) => {
        onClick?.(e);
        // Een dubbelklik is één nieuwe pagina, niet twee.
        if (e.defaultPrevented || e.detail > 1) return;
        createPage({ spaceId, parentId }, (href) => router.push(href));
      }}
    />
  );
}
