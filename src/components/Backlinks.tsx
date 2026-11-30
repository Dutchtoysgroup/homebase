"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CornerUpLeft, FileText, Table2 } from "lucide-react";
import { getBacklinksAction } from "@/app/actions";
import type { Backlink } from "@/lib/backlinks";

/** Onderaan een pagina: welke pagina's hiernaar verwijzen. Alleen zichtbaar als er iets is. */
export function Backlinks({ pageId }: { pageId: string }) {
  const [links, setLinks] = useState<Backlink[] | null>(null);
  useEffect(() => {
    let stale = false;
    getBacklinksAction(pageId).then((r) => !stale && r.ok && setLinks(r.links), () => {});
    return () => {
      stale = true;
    };
  }, [pageId]);
  if (!links?.length) return null;
  return (
    <details className="backlinks">
      <summary className="muted">
        <CornerUpLeft aria-hidden /> {links.length} {links.length === 1 ? "verwijzing" : "verwijzingen"} naar deze pagina
      </summary>
      <ul>
        {links.map((l) => (
          <li key={l.id}>
            <Link href={`/p/${l.id}`}>
              {l.icon ? <span aria-hidden>{l.icon}</span> : l.kind === "row" ? <Table2 aria-hidden /> : <FileText aria-hidden />}
              {l.title}
              <span className="muted">{l.via === "relatie" ? "via een relatie" : ""}</span>
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
