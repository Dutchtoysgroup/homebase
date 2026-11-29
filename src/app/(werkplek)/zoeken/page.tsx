import Link from "next/link";
import { requireUser } from "@/lib/session";
import { searchPages } from "@/lib/search";
import { Search, SearchX } from "lucide-react";

export const metadata = { title: "Zoeken" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser();
  const q = ((await searchParams).q ?? "").slice(0, 200);
  const hits = q ? await searchPages(user, q) : [];
  return (
    <article className="page page-plain">
      <header className="page-head"><h1>Zoeken</h1></header>
      <form action="/zoeken" role="search" className="row" style={{ flexWrap: "nowrap" }}>
        <div className="search-box">
        <Search aria-hidden />
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other"
          type="search"
          name="q"
          id="search-q"
          defaultValue={q}
          autoFocus
          placeholder="Zoek in titels en tekst…"
          aria-label="Zoeken"
          className="search-input"
        />
        </div>
        <button className="btn primary" type="submit" style={{ height: 44, padding: "0 18px", borderRadius: 12 }}>Zoeken</button>
      </form>
      {q && hits.length === 0 && <div className="empty-state" style={{ marginTop: 16 }}><SearchX aria-hidden />Niets gevonden voor &quot;{q}&quot;. Probeer een ander of korter woord.</div>}
      {hits.length > 0 && <p className="muted" style={{ margin: "16px 2px 0", fontSize: 13 }}>{hits.length} {hits.length === 1 ? "resultaat" : "resultaten"}</p>}
      <ol className="search-hits tablewrap" style={{ padding: hits.length ? 6 : 0, border: hits.length ? undefined : 0, marginTop: 8 }}>
        {hits.map((h) => (
          <li key={h.id}>
            <Link href={`/p/${h.id}`} className="hit">
              <span className="hit-title">{h.title || "Naamloos"}</span>
              <span className="muted hit-meta">
                {h.spaceName} · {h.updatedAt.toLocaleDateString("nl-NL", { day: "numeric", month: "short", timeZone: "Europe/Amsterdam" })}
              </span>
              {/* snippet is in src/lib/search.ts ge-escaped; alleen <b> komt erdoor */}
              {h.snippet && <span className="hit-snippet" dangerouslySetInnerHTML={{ __html: h.snippet }} />}
            </Link>
          </li>
        ))}
      </ol>
    </article>
  );
}
