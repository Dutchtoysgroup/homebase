"use client";

import { useSyncExternalStore, type ButtonHTMLAttributes } from "react";
import { newPage } from "@/app/actions";
import { opslaan } from "./opslaan";

/**
 * Nieuwe pagina zonder wachten (F6, FU-6): na een klik staat "Naamloos" meteen in de zijbalk, op de plek waar de
 * pagina komt; de server maakt hem en opent hem. Geen draaiend rondje en geen uitgeschakelde knop meer
 * (`SubmitButton`). Lukt het niet, dan verdwijnt de regel weer met "Niet opgeslagen · Opnieuw".
 *
 * De serveractie `newPage` stuurt door naar de nieuwe pagina; uit die doorverwijzing halen we het echte id.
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

/** Het id uit de doorverwijzing van `newPage` (`NEXT_REDIRECT;push;/p/<id>;303;`). */
function redirectedId(e: unknown): string | null {
  const digest = (e as { digest?: unknown } | null)?.digest;
  if (typeof digest !== "string" || !digest.startsWith("NEXT_REDIRECT")) return null;
  return /\/p\/([0-9a-f-]{36})/i.exec(digest)?.[1] ?? null;
}

export function createPage(target: { spaceId?: string; parentId?: string }) {
  const form = new FormData();
  if (target.spaceId) form.set("spaceId", target.spaceId);
  if (target.parentId) form.set("parentId", target.parentId);
  void opslaan<string>({
    create: true,
    apply: (temp) => set([...pending, { temp, ...target }]),
    send: () =>
      newPage(form).then(
        () => Promise.reject(new Error("geen pagina")),
        (e) => {
          const id = redirectedId(e);
          if (!id) throw e;
          return id;
        },
      ),
    idOf: (id) => id,
    // De regel blijft tot de zijbalk de echte pagina kent (die komt met dezelfde serverronde), dan maakt hij plaats.
    commit: (id, temp) => {
      set(pending.map((p) => (p.temp === temp ? { ...p, real: id } : p)));
      setTimeout(() => set(pending.filter((p) => p.temp !== temp)), 10_000);
    },
    revert: (temp) => set(pending.filter((p) => p.temp !== temp)),
  });
}

/** De knop "+" (of "Subpagina"): zelfde vorm als voorheen, maar zonder formulier en zonder wachten. */
export function NewPageButton({ spaceId, parentId, onClick, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { spaceId?: string; parentId?: string }) {
  return (
    <button
      {...rest}
      type="button"
      onClick={(e) => {
        onClick?.(e);
        // Een dubbelklik is één nieuwe pagina, niet twee.
        if (e.defaultPrevented || e.detail > 1) return;
        createPage({ spaceId, parentId });
      }}
    />
  );
}
