/**
 * Skeletons: grijze vormen in de opbouw van het echte scherm, zodat er bij elke klik meteen iets staat en de inhoud
 * daarna op zijn plek valt in plaats van te verspringen. Alleen opmaak, geen gedrag; werkt in server- en
 * clientcomponenten. De glans stopt bij "minder beweging".
 */
import type { CSSProperties } from "react";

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
