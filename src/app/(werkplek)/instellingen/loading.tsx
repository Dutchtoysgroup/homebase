import { Bone, SkeletonLines } from "@/components/Skeletons";
import { t } from "@/lib/teksten";

/** Instellingen laadt (Algemeen en Importeren): de kop met tabbladen, en daaronder stukken met een kop en uitleg. */
export default function Loading() {
  return (
    <article className="page page-plain delayed" aria-busy="true" aria-label={t("staat.laden")}>
      <header className="page-head">
        <h1>{t("instellingen.titel")}</h1>
        <div className="tabs settings-tabs"><span className="tab"><Bone w={64} h={14} style={{ margin: "3px 0" }} /></span><span className="tab"><Bone w={76} h={14} style={{ margin: "3px 0" }} /></span><span className="tab"><Bone w={82} h={14} style={{ margin: "3px 0" }} /></span></div>
        <Bone w="62%" h={14} style={{ margin: "4px 0" }} />
      </header>
      {[2, 3, 2].map((n, i) => (
        <section className="section" key={i}>
          <Bone w={140} h={20} style={{ margin: "4px 0 12px" }} />
          <SkeletonLines count={n} start={i} />
        </section>
      ))}
    </article>
  );
}
