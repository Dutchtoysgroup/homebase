/**
 * Skeletons: grijze vormen in de opbouw van het echte scherm, zodat er bij elke klik meteen iets staat en de inhoud
 * daarna op zijn plek valt in plaats van te verspringen. Alleen opmaak, geen gedrag; werkt in server- en
 * clientcomponenten. De glans stopt bij "minder beweging".
 */
import type { CSSProperties } from "react";
import { RijSkelet } from "./Rij";

export function Bone({ w = "100%", h = 14, style }: { w?: number | string; h?: number; style?: CSSProperties }) {
  return <span className="skeleton" style={{ width: w, height: h, ...style }} />;
}

/** Wisselende regellengtes, zodat het op tekst lijkt. */
const WIDTHS = ["92%", "84%", "88%", "61%", "95%", "78%", "70%", "86%"];

export function SkeletonLines({ count = 4, start = 0 }: { count?: number; start?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Bone key={i} w={WIDTHS[(start + i) % WIDTHS.length]} />
      ))}
    </>
  );
}

/** Kop van een scherm: titel en een regel uitleg. */
export function HeadSkeleton({ title = "38%", sub = true }: { title?: number | string; sub?: boolean }) {
  return (
    <header className="page-head">
      <Bone w={title} h={30} style={{ marginBottom: 12 }} />
      {sub && <Bone w="56%" />}
    </header>
  );
}

/** Waar de editor komt, terwijl hij laadt: een paar alinea's. */
export function EditorSkeleton() {
  return (
    <div className="editor-skeleton" aria-busy="true" aria-label="Editor laden">
      <SkeletonLines count={3} />
      <Bone w="34%" h={20} style={{ margin: "22px 0 14px" }} />
      <SkeletonLines count={2} start={4} />
    </div>
  );
}

/** Borden terwijl het laadt: de kop, de balk en twee ruimtes met rijen, in hun eigen klassen. */
export function BoardsSkeleton({ titel, label }: { titel: string; label: string }) {
  return (
    <article className="page page-plain boards-home delayed" aria-busy="true" aria-label={label}>
      <header className="page-head boards-head">
        <h1>{titel}</h1>
        <Bone w={120} h={36} style={{ margin: 0, borderRadius: 8 }} />
        <p><Bone w={210} h={13} style={{ margin: "4px 0" }} /></p>
      </header>
      <div className="boards-bar">
        <Bone h={38} style={{ margin: 0, borderRadius: 8 }} />
        <Bone w={150} h={38} style={{ margin: 0, borderRadius: 8 }} />
      </div>
      {[4, 3].map((rijen, s) => (
        <section className="section" key={s}>
          <div className="boards-heading"><h2><Bone w={150} h={16} style={{ margin: "2px 0" }} /></h2></div>
          <ul className="boards-list">
            {Array.from({ length: rijen }, (_, i) => (
              <li className="boards-row" key={i}>
                <div className="boards-link">
                  <span className="boards-name">
                    <span className="boards-icon" />
                    <span className="boards-description" style={{ flex: 1 }}>
                      <Bone w={WIDTHS[(s + i) % WIDTHS.length]} h={13} style={{ margin: "3px 0", maxWidth: 220 }} />
                      <Bone w={130} h={11} style={{ margin: "3px 0" }} />
                    </span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </article>
  );
}

/** Tabel of database: koprij en een paar rijen. */
export function TableSkeleton({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="table-skeleton" aria-busy="true" aria-label="Laden">
      <div className="ts-row ts-head">
        {Array.from({ length: cols }, (_, c) => <Bone key={c} w={c === 0 ? "70%" : "50%"} h={11} />)}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div className="ts-row" key={r}>
          {Array.from({ length: cols }, (_, c) => <Bone key={c} w={WIDTHS[(r + c) % WIDTHS.length]} h={12} />)}
        </div>
      ))}
    </div>
  );
}

/** Lijst met regels (zoekresultaten, prullenbak, taken). */
export function ListSkeleton({ rows = 6, meta = true }: { rows?: number; meta?: boolean }) {
  return (
    <ul className="list-skeleton" aria-busy="true" aria-label="Laden">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i}>
          <Bone w={18} h={18} style={{ borderRadius: 5, margin: 0, flex: "none" }} />
          <Bone w={WIDTHS[i % WIDTHS.length]} h={13} style={{ margin: 0, maxWidth: 420 }} />
          {meta && <Bone w={80} h={11} style={{ margin: "0 0 0 auto", flex: "none" }} />}
        </li>
      ))}
    </ul>
  );
}

/**
 * Eén rij van Mijn werk terwijl hij laadt (bouwsteen F2): de echte rij-klassen (`mw-row`), dus dezelfde hoogte,
 * opvulling en lijnen. Vinkje, titel met een regel eronder, en rechts de datum.
 * Samenvoegen met het rijsysteem (F1): als `Rij` een eigen skelet krijgt, kan deze rij daarop overgaan.
 */
export function WorkRowSkeleton({ i = 0 }: { i?: number }) {
  // Hetzelfde raster en dezelfde hoogte als een echte rij van Mijn werk (F1, Rij.tsx).
  return <RijSkelet n={i} className="mw-row" />;
}

/** De kaart rechts op Mijn werk: drie blokken met een kop en een paar regels. */
export function SideSkeleton({ blocks = [6, 6, 3] }: { blocks?: number[] }) {
  return (
    <aside className="mw-side" aria-hidden>
      {blocks.map((n, b) => (
        <section className="widget" key={b}>
          <div className="widget-head"><Bone w="52%" h={16} style={{ margin: "8px 0" }} /></div>
          <div className="side-skel-lines">
            {Array.from({ length: n }, (_, i) => <Bone key={i} w={WIDTHS[(b + i) % WIDTHS.length]} h={13} style={{ margin: "12px 0" }} />)}
          </div>
        </section>
      ))}
    </aside>
  );
}

/**
 * Mijn werk terwijl het laadt: dezelfde kop, tabrij, invoerregel en vakken als het echte scherm (met hun eigen
 * klassen), zodat de inhoud er straks op zijn plek in valt.
 */
export function MyWorkSkeleton({ label }: { label: string }) {
  return (
    <article className="page page-plain page-wide my-work delayed" aria-busy="true" aria-label={label}>
      <header className="page-head mw-headline">
        <div className="mw-greet">
          <div className="mw-greet-line">
            <Bone w="min(340px, 70%)" h={36} style={{ margin: "4px 0 3px" }} />
            <Bone w={200} h={13} style={{ margin: 0 }} />
          </div>
          <div className="mw-greet-line mw-greet-skel">
            <Bone w="min(520px, 85%)" h={14} style={{ margin: "6px 0" }} />
          </div>
        </div>
        <div className="mw-landscape" aria-hidden />
      </header>
      <div className="mw-layout">
        <div className="mw-main-col">
          <div className="mw-tabs mw-tabs-skel">
            <Bone w="min(400px, 70%)" h={15} style={{ margin: "14px 0 15px" }} />
          </div>
          <div className="mw-bar"><Bone h={46} style={{ borderRadius: 10, margin: 0 }} /></div>
          {[2, 4].map((rows, s) => (
            <section className="mw-section" key={s}>
              <h2 style={{ padding: "8px 0" }}><Bone w={110} h={16} style={{ margin: 0 }} /></h2>
              <ul className="mw-list">
                {Array.from({ length: rows }, (_, i) => <WorkRowSkeleton key={i} i={i + s} />)}
              </ul>
            </section>
          ))}
        </div>
        <SideSkeleton />
      </div>
    </article>
  );
}

/**
 * Notities & taken terwijl het laadt: dezelfde drie kolommen (lijsten, de lijst, de notitie) met hun eigen klassen.
 * Op de telefoon valt de rechterkolom weg en worden de lijsten een strook, net als op het echte scherm.
 */
export function NotesSkeleton({ label, alleenNotities = false }: { label: string; alleenNotities?: boolean }) {
  return (
    <article className="notes-page delayed" aria-busy="true" aria-label={label}>
      <div className={"tt tt-full" + (alleenNotities ? " nt" : "")}>
        <nav className="tt-side" aria-hidden>
          <Bone w="56%" h={16} style={{ margin: "11px 8px 19px" }} />
          {Array.from({ length: 7 }, (_, i) => <Bone key={i} w={WIDTHS[i % WIDTHS.length]} h={13} style={{ margin: "0 8px 20px", maxWidth: 150 }} />)}
        </nav>
        <section className="tt-middle" aria-hidden>
          <div className="tt-middle-head"><Bone w="40%" h={18} style={{ margin: "5px 0" }} /></div>
          <div className="tt-add notes-skel-field"><Bone w="62%" h={12} style={{ margin: 0 }} /></div>
          <div className="tt-search notes-skel-field"><Bone w="40%" h={12} style={{ margin: 0 }} /></div>
          <div className="tt-notes">
            <Bone w={90} h={12} style={{ margin: "8px 10px 9px" }} />
            {Array.from({ length: 5 }, (_, i) => (
              <div className="tt-note notes-skel-note" key={i}>
                <Bone w={WIDTHS[i % WIDTHS.length]} h={14} style={{ margin: "2px 0 8px", maxWidth: 260 }} />
                <Bone w="90%" h={11} style={{ margin: "0 0 6px" }} />
                <Bone w="40%" h={11} style={{ margin: 0 }} />
              </div>
            ))}
          </div>
        </section>
        <div className="tt-detail" aria-hidden />
      </div>
    </article>
  );
}
