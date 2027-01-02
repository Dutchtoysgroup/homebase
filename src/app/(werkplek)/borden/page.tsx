import { werkplekScherm } from "@/components/werkplek-scherm";
import LoadingScreen from "./LoadingScreen";
import { requireUser } from "@/lib/session";
import { listBoards } from "@/lib/board-list";
import { BoardsHome } from "@/components/board/BoardsHome";
import { t } from "@/lib/teksten";

export const metadata = { title: t("borden.titel") };

/**
 * Borden (4.10): een eigen plek voor al je borden, zoals in Monday, los van de paginaboom. Per ruimte, met zoeken,
 * favorieten bovenaan en een paar getallen per bord. ?nieuw opent meteen het formulier voor een nieuw bord, ?nieuw=dashboard dat voor een nieuw dashboard.
 */
export default function BoardsPage({ searchParams }: { searchParams: Promise<{ nieuw?: string }> }) {
  return werkplekScherm(inhoud(searchParams), <LoadingScreen />);
}

async function inhoud(searchParams: Promise<{ nieuw?: string }>) {
  const user = await requireUser();
  const [spaces, params] = await Promise.all([listBoards(user), searchParams]);
  return (
    <article className="page page-plain boards-home">
      <BoardsHome spaces={spaces} startNew={params.nieuw === "dashboard" ? "dashboard" : params.nieuw !== undefined} me={user.id} now={Date.now()} />
    </article>
  );
}
