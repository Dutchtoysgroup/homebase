import { requireUser } from "@/lib/session";
import { listBoardChoices } from "@/lib/board-list";
import { AccessError } from "@/lib/access";
import { RecipeGallery } from "@/components/board/RecipeGallery";
import { t } from "@/lib/teksten";

export const metadata = { title: "Recepten voor automatiseringen" };

/**
 * De receptengalerij voor de hele werkplek (plan 4.7). Kies een bord (?bord=id): dan staan de recepten er met de
 * kolommen van dat bord en zet je ze met één klik aan. Zonder bord zie je alle recepten.
 */
export default async function RecipesPage({ searchParams }: { searchParams: Promise<{ bord?: string }> }) {
  const user = await requireUser();
  const [spaces, params] = await Promise.all([listBoardChoices(user), searchParams]);
  const boards = spaces.flatMap((s) => s.boards.filter((b) => !b.archivedAt).map((b) => ({ id: b.id, title: b.title || "Naamloos bord", spaceName: s.name })));
  const boardId = params.bord && boards.some((b) => b.id === params.bord) ? params.bord : null;
  let board: Awaited<ReturnType<typeof import("@/lib/automations").boardRecipes>> | null = null;
  if (boardId) {
    board = await (await import("@/lib/automations")).boardRecipes(user, boardId).catch((e) => {
      if (e instanceof AccessError) return null;
      throw e;
    });
  }
  return (
    <article className="page page-plain recipes-page">
      <header className="page-head">
        <h1>{t("recepten.paginaTitel")}</h1>
        <p className="muted">{t("recepten.paginaIntro")}</p>
      </header>
      <RecipeGallery boards={boards} board={board} />
    </article>
  );
}
