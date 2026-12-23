import { requireUser } from "@/lib/session";
import { gedeeldeTekst } from "@/lib/deel-tekst";
import { getPageAccess } from "@/lib/access";
import { labVoor } from "@/lib/labs";
import { t } from "@/lib/teksten";
import { eenParam, veiligTerug } from "@/lib/veilig-terug";
import { Capture } from "./Capture";

export const metadata = { title: t("snel.titel") };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Snel vastleggen. Vanaf een open item (Ctrl+K of T) komt dat item mee als context en gaat Annuleren terug naar waar je
 * was (BO-10): `?item=<id>&terug=/p/…?item=…`. Het item alleen als je het mag zien en het een item is. Het losse
 * venster van de desktop-app opent `?venster=1` en sluit zichzelf. Gedeelde of al getypte tekst (`?title=&text=&url=`,
 * zie deel-tekst.ts) staat al in het veld; er wordt nooit iets vanzelf bewaard.
 */
export default async function CapturePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const params = await searchParams;
  const itemId = eenParam(params.item);
  let item: { id: string; title: string } | undefined;
  if (itemId && UUID.test(itemId)) {
    const access = await getPageAccess(user, itemId).catch(() => null);
    const page = access?.page;
    if (page && page.kind === "row" && !page.deletedAt && !access.ancestors.some((a) => a.deletedAt)) item = { id: page.id, title: page.title || "Naamloos" };
  }
  return <Capture tekst={gedeeldeTekst(params)} item={item} terug={veiligTerug(params.terug)} eenRegel={await labVoor(user, "een-regel").catch(() => false)} />;
}
