import Link from "next/link";
import { SettingsHeader } from "@/components/SettingsHeader";
import { getSidebar } from "@/lib/access";
import { can } from "@/lib/permissions";
import { listImportJobs } from "@/lib/notion/jobs";
import { requireUser } from "@/lib/session";
import { ImportForm } from "./ImportForm";
import { MondayImportForm } from "./MondayImportForm";
import { AutoRefresh } from "@/components/AutoRefresh";

export const metadata = { title: "Importeren uit Notion of Monday" };

const fmt = (d: Date | null) =>
  d ? d.toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Amsterdam" }) : "";

const STATS: Record<string, string> = { paginas: "pagina's", databases: "databases", rijen: "rijen", items: "items", subitems: "subitems", bestanden: "bestanden", links: "bijlagen als link", updates: "updates" };

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ taak?: string }> }) {
  const user = await requireUser();
  const { taak } = await searchParams;
  const [sidebar, jobs] = await Promise.all([getSidebar(user), listImportJobs(user)]);
  // Alleen plekken waar je zelf mag bewerken: je eigen privé-ruimte en teamruimtes waar je lid van bent.
  const teams = sidebar.teamSpaces.filter((t) => can.edit(t.level)).map((t) => t.space);
  const running = jobs.some((j) => j.status === "bezig");

  return (
    <article className="page page-plain">
      <SettingsHeader isAdmin={user.isAdmin}>
        Zet je werk over naar Homebase: een Notion-pagina met alles eronder, of een bord uit Monday (via de Excel-export).
      </SettingsHeader>

      <h2>Importeren uit Notion</h2>
      <ImportForm
        targets={[
          ...(sidebar.privateSpace ? [{ id: sidebar.privateSpace.space.id, label: "Mijn privé-ruimte" }] : []),
          ...teams.map((t) => ({ id: t.id, label: `Teamruimte ${t.name}` })),
        ]}
      />

      <MondayImportForm
        targets={[
          ...(sidebar.privateSpace ? [{ id: sidebar.privateSpace.space.id, label: "Mijn privé-ruimte" }] : []),
          ...teams.map((t) => ({ id: t.id, label: `Teamruimte ${t.name}` })),
        ]}
      />

      {running && <AutoRefresh everyMs={2000} />}
      <h2>Imports</h2>
      {jobs.length === 0 && <p className="muted">Nog geen imports.</p>}
      {jobs.map((j) => (
        <details key={j.id} className="panel" open={j.id === taak || j.status === "bezig"}>
          <summary>
            <span className={`tag status-${j.status}`}>{j.status === "bezig" ? "Bezig…" : j.status === "klaar" ? "Klaar" : "Mislukt"}</span>{" "}
            {j.source.startsWith("Monday: ") ? `${j.source} · ` : ""}{j.spaceKind === "private" ? `Privé van ${j.ownerName ?? "?"}` : j.spaceName} · {fmt(j.createdAt)}
          </summary>
          <div>
            {j.status === "klaar" && (
              <p style={{ margin: 0 }}>
                {Object.entries(j.stats)
                  .filter(([k, v]) => STATS[k] && v)
                  .map(([k, v]) => `${v} ${STATS[k]}`)
                  .join(" · ")}
                {j.rootPageId && <> · <Link href={`/p/${j.rootPageId}`}>Bekijk het resultaat</Link></>}
              </p>
            )}
            {j.error && <p className="db-error" style={{ margin: 0 }}>{j.error}</p>}
            <pre className="import-log">{j.log.slice(-200).join("\n")}</pre>
          </div>
        </details>
      ))}
    </article>
  );
}
