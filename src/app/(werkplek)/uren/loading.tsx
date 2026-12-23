import { Bone } from "@/components/Skeletons";
import { t } from "@/lib/teksten";

/** Uren laadt: de kop staat er al, daaronder de week met zeven dagen. */
export default function Loading() {
  return (
    <article className="page page-plain hours delayed" aria-busy="true" aria-label={t("staat.laden")}>
      <header className="page-head">
        <h1>{t("uren.titel")}</h1>
        <p className="muted">{t("uren.uitleg")}</p>
      </header>
      <div className="hours-bar">
        <Bone w={260} h={32} style={{ margin: 0 }} />
        <span className="spacer" />
        <Bone w={150} h={32} style={{ margin: 0 }} />
      </div>
      <div className="hours-days">
        {Array.from({ length: 7 }, (_, i) => (
          <section className="hours-day" key={i}>
            <h2><Bone w={130} h={14} style={{ margin: "3px 0" }} /><Bone w={36} h={14} style={{ margin: "3px 0" }} /></h2>
          </section>
        ))}
      </div>
    </article>
  );
}
