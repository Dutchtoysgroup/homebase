import { requireUser } from "@/lib/session";
import { listArchive } from "@/lib/archive-list";
import { ArchiveList } from "@/components/ArchiveList";
import { t } from "@/lib/teksten";

export const metadata = { title: "Archief" };

/** Het overkoepelende archief (1.60), zoals in Monday: gearchiveerde items, groepen en borden, met Terugzetten. */
export default async function ArchivePage() {
  const user = await requireUser();
  const { boards, archivedBoards } = await listArchive(user);
  return (
    <article className="page page-plain archive-page">
      <header className="page-head">
        <h1>{t("archief.titel")}</h1>
        <p className="muted">{t("archief.overzichtUitleg")}</p>
      </header>
      <ArchiveList boards={boards} archivedBoards={archivedBoards} />
    </article>
  );
}
