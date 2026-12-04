import { requireUser } from "@/lib/session";
import { listBoards } from "@/lib/board-list";
import { BoardsHome } from "@/components/board/BoardsHome";
import { t } from "@/lib/teksten";

export const metadata = { title: "Borden" };

/**
 * Borden (4.10): een eigen plek voor al je borden, zoals in Monday, los van de paginaboom. Per ruimte, met zoeken,
 * favorieten bovenaan en een paar getallen per bord. ?nieuw opent meteen het formulier voor een nieuw bord.
 */
export default async function BoardsPage({ searchParams }: { searchParams: Promise<{ nieuw?: string }> }) {
  const user = await requireUser();
  const [spaces, params] = await Promise.all([listBoards(user), searchParams]);
  return (
    <article className="page page-plain boards-home">
      <header className="page-head">
        <h1>{t("borden.titel")}</h1>
        <p className="muted">{t("borden.intro")}</p>
      </header>
      <BoardsHome spaces={spaces} startNew={params.nieuw !== undefined} me={user.id} />
    </article>
  );
}
