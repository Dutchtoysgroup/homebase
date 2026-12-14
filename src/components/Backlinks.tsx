import { CornerUpLeft, FileText, Table2 } from "lucide-react";
import type { CurrentUser } from "@/lib/access";
import { getBacklinks } from "@/lib/backlinks";
import { t } from "@/lib/teksten";
import { WorkspaceLink } from "./Preload";

/** Onderaan een pagina: welke pagina's hiernaar verwijzen. Alleen zichtbaar als er iets is. */
export async function Backlinks({ user, pageId }: { user: CurrentUser; pageId: string }) {
  const links = await getBacklinks(user, pageId).catch(() => []);
  if (!links.length) return null;
  return (
    <details className="backlinks">
      <summary className="muted">
        <CornerUpLeft aria-hidden /> {t(links.length === 1 ? "verwijzingen.een" : "verwijzingen.aantal", { n: links.length })}
      </summary>
      <ul>
        {links.map((l) => (
          <li key={l.id}>
            <WorkspaceLink editor={l.kind !== "database"} href={`/p/${l.id}`}>
              {l.icon ? <span aria-hidden>{l.icon}</span> : l.kind === "row" ? <Table2 aria-hidden /> : <FileText aria-hidden />}
              {l.title}
              {l.via === "relatie" && <span className="muted">{t("verwijzingen.relatie")}</span>}
            </WorkspaceLink>
          </li>
        ))}
      </ul>
    </details>
  );
}
