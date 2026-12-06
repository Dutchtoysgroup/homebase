"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Kanban, Zap } from "lucide-react";
import { addRecipeAction } from "@/app/actions";
import { CATEGORY_LABELS, RECIPE_CATALOG, RECIPE_CATEGORIES, type RecipeCategory } from "@/lib/automation-recipes";
import { t } from "@/lib/teksten";

interface BoardRecipe {
  id: string;
  category: RecipeCategory;
  title: string;
  needsInput: boolean;
  active: boolean;
}

/** De galerij (/automatiseringen): bord kiezen, recepten aanzetten. De server rekent het recept uit voor dat bord. */
export function RecipeGallery({
  boards,
  board,
}: {
  boards: { id: string; title: string; spaceName: string }[];
  board: { boardId: string; boardTitle: string; canCreate: boolean; recipes: BoardRecipe[] } | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fits = new Set(board?.recipes.map((r) => r.id) ?? []);
  const shown: (BoardRecipe | (typeof RECIPE_CATALOG)[number])[] = board ? board.recipes : RECIPE_CATALOG;
  const missing = board ? RECIPE_CATALOG.filter((r) => !fits.has(r.id)) : [];

  return (
    <>
      <div className="recipes-pick">
        <Kanban aria-hidden />
        <select
          aria-label={t("recepten.kiesBord")}
          value={board?.boardId ?? ""}
          onChange={(e) => {
            setError(null);
            router.push(e.target.value ? `/automatiseringen?bord=${e.target.value}` : "/automatiseringen");
          }}
        >
          <option value="">{t("recepten.kiesBord")}</option>
          {boards.map((b) => (
            <option key={b.id} value={b.id}>{b.title} · {b.spaceName}</option>
          ))}
        </select>
        {board && <Link className="btn ghost small" href={`/p/${board.boardId}`}>{t("recepten.openBord")}</Link>}
      </div>
      {!board && <p className="muted">{t("recepten.geenBord")}</p>}
      {board && !board.canCreate && <p className="muted">{t("recepten.geenRecht")}</p>}
      {error && <p className="db-error" role="alert">{error}</p>}
      <div className="au-recipe-groups">
        {RECIPE_CATEGORIES.map((c) => {
          const list = shown.filter((r) => r.category === c);
          if (!list.length) return null;
          return (
            <section key={c}>
              <h2 className="au-recipe-cat">{CATEGORY_LABELS[c]}</h2>
              <div className="au-recipes">
                {list.map((r) => {
                  const on = "active" in r && r.active;
                  return (
                    <div key={r.id} className={"au-recipe" + (on ? " on" : "")}>
                      <p>{r.title}</p>
                      {board && board.canCreate && (
                        <div className="au-recipe-actions">
                          {on ? (
                            <span className="au-recipe-state">{t("recepten.staatAan")}</span>
                          ) : r.needsInput ? (
                            <Link className="btn small ghost" href={`/p/${board.boardId}`}>{t("recepten.linkOpBord")}</Link>
                          ) : (
                            <button
                              type="button"
                              className="btn small primary"
                              disabled={busy === r.id}
                              onClick={async () => {
                                setBusy(r.id);
                                setError(null);
                                const res = await addRecipeAction(board.boardId, r.id);
                                setBusy(null);
                                if (!res.ok) return setError(res.error);
                                router.refresh();
                              }}
                            >
                              <Zap aria-hidden /> {t("recepten.aanzetten")}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      {missing.length > 0 && (
        <section className="recipes-missing">
          <h2 className="au-recipe-cat">{t("recepten.pastNiet")}</h2>
          <p className="muted small">{t("recepten.pastNietUitleg")}</p>
          <ul className="muted small">
            {missing.map((r) => <li key={r.id}>{r.title}</li>)}
          </ul>
        </section>
      )}
    </>
  );
}
