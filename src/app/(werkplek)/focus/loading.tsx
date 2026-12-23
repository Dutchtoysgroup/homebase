import { Bone } from "@/components/Skeletons";
import { t } from "@/lib/teksten";

/** Focus laadt: de timer links en het overzicht rechts, in hun eigen kaarten. */
export default function Loading() {
  return (
    <article className="page page-plain page-wide focus-page delayed" aria-busy="true" aria-label={t("staat.laden")}>
      <header className="page-head">
        <h1>{t("focus.titel")}</h1>
        <p className="muted">{t("focus.uitleg")}</p>
      </header>
      <div className="focus-grid">
        <section className="focus-card focus-timer">
          <div className="focus-top"><Bone w={170} h={32} style={{ margin: 0 }} /><Bone w={110} h={32} style={{ margin: 0 }} /></div>
          <Bone w={250} h={34} style={{ margin: 0 }} />
          <div className="focus-ring"><svg viewBox="0 0 260 260" aria-hidden><circle cx="130" cy="130" r="118" className="focus-ring-bg" /></svg></div>
          <Bone w={160} h={34} style={{ margin: 0 }} />
          <div className="focus-controls"><Bone w={150} h={42} style={{ margin: 0 }} /></div>
        </section>
        <div className="focus-side">
          <section className="focus-card">
            <h2><Bone w={90} h={16} style={{ margin: "2px 0" }} /></h2>
            <div className="focus-stats">
              {Array.from({ length: 4 }, (_, i) => (
                <div className="focus-stat" key={i}><Bone w="70%" h={12} style={{ margin: "3px 0" }} /><Bone w={44} h={24} style={{ margin: "5px 0" }} /></div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </article>
  );
}
