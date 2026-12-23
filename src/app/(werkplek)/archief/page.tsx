import { requireUser } from "@/lib/session";
import { listArchive } from "@/lib/archive-list";
import { ArchiveList } from "@/components/ArchiveList";
import { LijstToetsen } from "@/components/LijstToetsen";
import { t } from "@/lib/teksten";
import { vandaag } from "@/lib/datum";

export const metadata = { title: "Archief" };

/** Het archief (1.60, overzicht in 1.64), zoals in Monday: gearchiveerde items, groepen en borden, met Terugzetten. */
export default async function ArchivePage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser();
  const q = ((await searchParams).q ?? "").slice(0, 200);
  const { entries, boards, me } = await listArchive(user);
  return (
    <article className="page page-plain page-full archive-page">
      <header className="page-head">
        <h1>{t("archief.titel")}</h1>
        <p className="muted">{t("archief.overzichtUitleg")}</p>
      </header>
      <LijstToetsen zoek=".archive-search input">
        <ArchiveList entries={entries} boards={boards} me={me} today={vandaag()} initialQuery={q} />
      </LijstToetsen>
    </article>
  );
}
