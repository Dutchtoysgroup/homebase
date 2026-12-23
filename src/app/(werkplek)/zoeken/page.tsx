import Link from "next/link";
import { requireUser } from "@/lib/session";
import { describeHits, searchPages } from "@/lib/search";
import { t } from "@/lib/teksten";
import { Archive, Search, SearchX } from "lucide-react";
import { formatDay, vandaag } from "@/lib/datum";
import { RijDatum } from "@/components/Rij";
import { LijstToetsen } from "@/components/LijstToetsen";

export const metadata = { title: t("zoeken.titel") };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser();
  const q = ((await searchParams).q ?? "").slice(0, 200);
  const hits = q ? await searchPages(user, q) : [];
  // Wat elk resultaat is en de status (plan 4.10); items en to-do's openen in het zijpaneel.
  const info = hits.length ? await describeHits(user, hits) : {};
  const today = vandaag();
  return (
    <article className="page page-plain">
      <header className="page-head"><h1>{t("zoeken.titel")}</h1></header>
      <LijstToetsen zoek="#search-q">
      <form action="/zoeken" role="search" className="row" style={{ flexWrap: "nowrap" }}>
        <div className="search-box">
        <Search aria-hidden />
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
          type="search"
          name="q"
          id="search-q"
          defaultValue={q}
          autoFocus
          placeholder={t("zoeken.placeholder")}
          aria-label={t("zoeken.titel")}
          className="search-input"
        />
        </div>
        <button className="btn primary" type="submit" style={{ height: 44, padding: "0 18px", borderRadius: 12 }}>{t("zoeken.knop")}</button>
      </form>
      {/* Staten (F2): zonder zoekterm uitleg, zonder treffers een volgende stap (het archief telt niet mee in zoeken). */}
      {!q && (
        <div className="empty-state search-empty">
          <Search aria-hidden />
          {t("staat.zoeken.start")}
        </div>
      )}
      {q && hits.length === 0 && (
        <div className="empty-state search-empty">
          <SearchX aria-hidden />
          {t("zoeken.niets", { q })}
          <span className="muted">{t("staat.zoeken.archiefUitleg")}</span>
          <Link href={`/archief?q=${encodeURIComponent(q)}`} className="btn small"><Archive aria-hidden /> {t("staat.zoeken.inArchief")}</Link>
        </div>
      )}
      {hits.length > 0 && <p className="muted" style={{ margin: "16px 2px 0", fontSize: 13 }}>{t(hits.length === 1 ? "zoeken.aantalEen" : "zoeken.aantal", { n: hits.length })}</p>}
      <ol className="search-hits tablewrap rij-lijst" style={{ padding: hits.length ? 6 : 0, border: hits.length ? undefined : 0, marginTop: 8 }}>
        {hits.map((h) => (
          <li key={h.id}>
            {/* Eén rij (F1): titel met soort, ruimte en fragment; status en datum (laatst bewerkt) in vaste vakken. */}
            <Link href={info[h.id]?.href.startsWith("?") ? `/zoeken?q=${encodeURIComponent(q)}&${info[h.id].href.slice(1)}` : (info[h.id]?.href ?? `/p/${h.id}`)} scroll={false} data-rij={h.id} className="hit rij">
              <span className="rij-hoofd">
                <span className="hit-title">
                  {h.title || "Naamloos"}
                  {info[h.id] && <span className="palette-type">{t(`palet.soort.${info[h.id].type}`)}</span>}
                </span>
                <span className="muted hit-meta">{h.boardTitle ? `${h.boardTitle} · ${h.spaceName}` : h.spaceName}</span>
                {/* snippet is in src/lib/search.ts ge-escaped; alleen <b> komt erdoor */}
                {h.snippet && <span className="hit-snippet" dangerouslySetInnerHTML={{ __html: h.snippet }} />}
              </span>
              {info[h.id]?.status && <span className={`chip c-${info[h.id].status!.color} palette-status rij-status`}>{info[h.id].status!.label}</span>}
              <RijDatum value={h.updatedAt} today={today} deadline={false} tijd="vandaag" title={t("rij.bewerkt", { datum: formatDay(h.updatedAt, { today, inZin: true }) })} />
            </Link>
          </li>
        ))}
      </ol>
      </LijstToetsen>
    </article>
  );
}
