import { CornerUpLeft, FileText, Table2 } from "lucide-react";
import type { CurrentUser } from "@/lib/access";
import { getBacklinks, metZinnen, verwijzingenTekst, type Backlink } from "@/lib/backlinks";
import { labVoor } from "@/lib/labs";
import { t } from "@/lib/teksten";
import { OPEN_VERWIJZINGEN } from "@/lib/verwijzen-model";
import { LabsLabel } from "./Labs";
import { WorkspaceLink } from "./Preload";

/** Zoveel staan er in de lijst als je hem openklapt; de rest achter "Nog 12 tonen". */
const EERST = 30;

/**
 * Onderaan een pagina: welke pagina's hiernaar verwijzen. Alleen zichtbaar als er iets is. Met Slim verwijzen (Labs)
 * groeit het mee: bij een paar staan ze open met de zin erbij, bij meer is het één dichte regel.
 */
export async function Backlinks({ user, pageId }: { user: CurrentUser; pageId: string }) {
  const slim = await labVoor(user, "slim-verwijzen").catch(() => false);
  const links = await getBacklinks(user, pageId, Infinity).catch(() => []);
  if (!links.length) return null;
  if (slim && links.length <= OPEN_VERWIJZINGEN) {
    const metZin = await metZinnen(links, pageId).catch(() => links);
    return (
      <section className="backlinks" aria-labelledby="hier-genoemd">
        <h2 id="hier-genoemd" className="muted backlinks-kop"><CornerUpLeft aria-hidden /> {t("verwijzingen.kop")} <LabsLabel flag="slim-verwijzen" /></h2>
        <Lijst links={metZin} />
      </section>
    );
  }
  return (
    <details className="backlinks">
      <summary className="muted">
        <CornerUpLeft aria-hidden /> {verwijzingenTekst(links)}
        {slim && <LabsLabel flag="slim-verwijzen" />}
      </summary>
      <Lijst links={links.slice(0, EERST)} />
      {links.length > EERST && (
        <details className="backlinks-meer">
          <summary className="muted">{t("verwijzingen.meer", { n: links.length - EERST })}</summary>
          <Lijst links={links.slice(EERST)} />
        </details>
      )}
    </details>
  );
}

function Lijst({ links }: { links: Backlink[] }) {
  return (
    <ul>
      {links.map((l) => (
        <li key={l.id}>
          <WorkspaceLink editor={l.kind !== "database"} href={`/p/${l.id}`}>
            {l.icon ? <span aria-hidden>{l.icon}</span> : l.kind === "row" ? <Table2 aria-hidden /> : <FileText aria-hidden />}
            {l.zin ? <span className="backlink-tekst">{l.title}<span className="muted backlink-zin">{l.zin}</span></span> : l.title}
            {l.via === "relatie" && <span className="muted">{t("verwijzingen.relatie")}</span>}
          </WorkspaceLink>
        </li>
      ))}
    </ul>
  );
}
