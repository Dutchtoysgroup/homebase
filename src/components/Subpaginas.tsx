"use client";

import { FileText, Kanban, Table2 } from "lucide-react";
import { useBordblokken } from "@/components/editor/page-filter-store";
import { t } from "@/lib/teksten";
import { WorkspaceLink } from "./Preload";

/**
 * De subpagina's onder een pagina. Een bord dat al als blok in de tekst staat, staat hier niet nog eens; haal je dat blok
 * weg, dan verschijnt het bord hier, want het bestaat nog.
 */
export function Subpaginas({ pageId, paginas, inTekst }: { pageId: string; paginas: { id: string; title: string; kind: string; board: boolean }[]; inTekst: string[] }) {
  const nu = useBordblokken(pageId) ?? inTekst;
  const lijst = paginas.filter((p) => !nu.includes(p.id));
  if (!lijst.length) return null;
  return (
    <section className="subpages" aria-label={t("pagina.subpaginas")}>
      {lijst.map((c) => (
        <WorkspaceLink key={c.id} board={c.board} editor={c.kind !== "database"} href={`/p/${c.id}`}>
          {c.board ? <Kanban className="icon" aria-hidden /> : c.kind === "database" ? <Table2 className="icon" aria-hidden /> : <FileText className="icon" aria-hidden />}
          {c.title || t("item.naamloos")}
        </WorkspaceLink>
      ))}
    </section>
  );
}
