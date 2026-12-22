import { requireUser } from "@/lib/session";
import { getPageAccess } from "@/lib/access";
import { t } from "@/lib/teksten";
import { Capture } from "./Capture";

export const metadata = { title: t("snel.titel") };

const UUID = /^[0-9a-f-]{36}$/i;

/** Alleen een pad binnen Homebase als weg terug, nooit een ander domein ("//…" of "/\\…"). */
function veiligTerug(terug: string | undefined): string | undefined {
  return terug && /^\/(?![/\\])/.test(terug) && !terug.startsWith("/vastleggen") ? terug : undefined;
}

/**
 * Snel vastleggen. Vanaf een open item (Ctrl+K of T) komt dat item mee als context en gaat Annuleren terug naar waar je
 * was (BO-10): `?item=<id>&terug=/p/…?item=…`. Het item alleen als je het mag zien en het een item is.
 */
export default async function CapturePage({ searchParams }: { searchParams: Promise<{ item?: string; terug?: string }> }) {
  const user = await requireUser();
  const params = await searchParams;
  let item: { id: string; title: string } | undefined;
  if (params.item && UUID.test(params.item)) {
    const access = await getPageAccess(user, params.item).catch(() => null);
    const page = access?.page;
    if (page && page.kind === "row" && !page.deletedAt && !access.ancestors.some((a) => a.deletedAt)) item = { id: page.id, title: page.title || "Naamloos" };
  }
  return <Capture item={item} terug={veiligTerug(params.terug)} />;
}
