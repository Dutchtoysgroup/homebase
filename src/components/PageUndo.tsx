"use client";

import type { CSSProperties, ReactNode } from "react";
import { useRouter } from "next/navigation";
import { restorePageAction, trashPageAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { showToast } from "@/components/Toast";
import { offerUndo } from "@/components/UndoLayer";
import { t } from "@/lib/teksten";
import { pageRestoreStep, pageTrashStep } from "@/lib/undo-steps";

/**
 * Pagina's naar de prullenbak en terug, met "Ongedaan maken" in de melding en Ctrl+Z (F3, PB-9). Eerst gebeurde dit
 * met een formulier dat de server liet doorsturen; nu blijft de browser aan het stuur, zodat er een stap op de stapel
 * kan. De knoppen zien er hetzelfde uit (zelfde klasse, zelfde draaiend rondje tijdens het wachten).
 */

type Router = ReturnType<typeof useRouter>;
type PageRef = { id: string; title: string };

const failed = () => ({ ok: false as const, error: t("ongedaan2.mislukt") });

/**
 * Naar de prullenbak, met een melding "… staat in de prullenbak · Prullenbak · Ongedaan maken". Met `leave` (je stond
 * op de pagina zelf) ga je naar de pagina erboven, of de start; Ongedaan maken brengt je dan terug naar de pagina.
 * Geeft true als het lukte. Ook voor de zijbalk bedoeld (PageTree), zodat die dezelfde stap kan geven.
 */
export async function trashPageWithUndo(router: Router, page: PageRef, opts: { leave?: boolean } = {}): Promise<boolean> {
  const r = await trashPageAction(page.id).catch(failed);
  if (!r.ok) {
    showToast(r.error, { error: true });
    return false;
  }
  const away = opts.leave ? (r.parentId ? `/p/${r.parentId}` : "/") : null;
  offerUndo(
    t("ongedaan2.pagina.inPrullenbak", { titel: page.title || t("item.naamloos") }),
    pageTrashStep(page, {
      restore: restorePageAction,
      // Sta je nog waar we je heen stuurden, dan terug naar de pagina; anders alleen de zijbalk bijwerken.
      after: () => (away && window.location.pathname === away ? router.push(`/p/${page.id}`) : router.refresh()),
    }),
    { actions: [{ label: t("ongedaan2.prullenbak"), run: () => router.push("/prullenbak") }] },
  );
  if (away) router.push(away);
  else router.refresh();
  return true;
}

/** Uit de prullenbak terugzetten, met Ongedaan maken (weer naar de prullenbak). Met `open` ga je naar de pagina. */
export async function restorePageWithUndo(router: Router, page: PageRef, opts: { open?: boolean } = {}): Promise<boolean> {
  const r = await restorePageAction(page.id).catch(failed);
  if (!r.ok) {
    showToast(r.error, { error: true });
    return false;
  }
  offerUndo(
    t("ongedaan2.pagina.teruggezet", { titel: page.title || t("item.naamloos") }),
    pageRestoreStep(page, { trash: trashPageAction, after: () => router.refresh() }),
  );
  if (opts.open) router.push(`/p/${page.id}`);
  else router.refresh();
  return true;
}

/** De knop "Naar prullenbak" onder een pagina (en in het menu van een bord). */
export function TrashPageButton({ pageId, title, className, formClassName, children }: { pageId: string; title: string; className: string; formClassName?: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <form action={async () => void (await trashPageWithUndo(router, { id: pageId, title }, { leave: true }))} className={formClassName}>
      <SubmitButton className={className}>{children}</SubmitButton>
    </form>
  );
}

/** De knop "Terugzetten" in de prullenbak (`open`: daarna naar de pagina) en in de balk op een verwijderde pagina. */
export function RestorePageButton({ pageId, title, open = false, className, style, children }: { pageId: string; title: string; open?: boolean; className: string; style?: CSSProperties; children: ReactNode }) {
  const router = useRouter();
  return (
    <form action={async () => void (await restorePageWithUndo(router, { id: pageId, title }, { open }))} style={style}>
      <SubmitButton className={className}>{children}</SubmitButton>
    </form>
  );
}
