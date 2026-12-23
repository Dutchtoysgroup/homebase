import { Bone } from "@/components/Skeletons";
import { t } from "@/lib/teksten";

/** Recepten laden: de kop staat er al, daaronder de keuze van het bord en de kaarten per soort. */
export default function Loading() {
  return (
    <article className="page page-plain recipes-page delayed" aria-busy="true" aria-label={t("staat.laden")}>
      <header className="page-head">
        <h1>{t("recepten.paginaTitel")}</h1>
        <p className="muted">{t("recepten.paginaIntro")}</p>
      </header>
      <div className="recipes-pick"><Bone w="min(100%, 320px)" h={38} style={{ margin: 0 }} /></div>
      <div className="au-recipe-groups">
        {[4, 3, 4].map((n, s) => (
          <section key={s}>
            <h2 className="au-recipe-cat"><Bone w={110} h={11} style={{ margin: 0 }} /></h2>
            <div className="au-recipes">
              {Array.from({ length: n }, (_, i) => (
                <div className="au-recipe" key={i}><Bone h={12} style={{ margin: "3px 0" }} /><Bone w="60%" h={12} style={{ margin: "3px 0" }} /></div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </article>
  );
}
