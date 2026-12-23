import { listTrash } from "@/lib/access";
import { listTrashedSpaces } from "@/lib/spaces";
import { requireUser } from "@/lib/session";
import { restoreSharedSpace } from "@/app/actions";
import { RestorePageButton } from "@/components/PageUndo";
import { t } from "@/lib/teksten";
import { FileText, RotateCcw, Trash2, UsersRound } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { LijstToetsen } from "@/components/LijstToetsen";
import { WorkspaceLink } from "@/components/Preload";

export const metadata = { title: "Prullenbak" };

export default async function TrashPage() {
  const user = await requireUser();
  const [items, spaces] = await Promise.all([listTrash(user), listTrashedSpaces(user)]);
  const when = (d: Date | null) => d?.toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Amsterdam" });
  return (
    <article className="page page-plain">
      <header className="page-head">
        <h1>Prullenbak</h1>
        <p className="muted">Verwijderde pagina&apos;s en teams, met wat erin stond. Na 30 dagen worden ze definitief opgeruimd.</p>
      </header>
      {items.length === 0 && spaces.length === 0 && <div className="empty-state"><Trash2 aria-hidden />De prullenbak is leeg.</div>}
      <LijstToetsen>
      {spaces.length > 0 && <div className="tablewrap" style={{ marginBottom: 16 }}>
        <table className="list">
          <tbody>
            {spaces.map((s) => (
              <tr key={s.id} data-rij={s.id}>
                <td>
                  <span className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
                    {s.icon ? <span className="page-emoji" aria-hidden>{s.icon}</span> : <UsersRound className="icon" aria-hidden />}
                    <span><b>{s.name}</b> <span className="muted">· gedeelde ruimte, {s.pageCount} {s.pageCount === 1 ? "pagina" : "pagina's"}</span></span>
                  </span>
                </td>
                <td className="muted">{when(s.deletedAt)}</td>
                <td style={{ textAlign: "right" }}>
                  <form action={restoreSharedSpace}>
                    <input type="hidden" name="spaceId" value={s.id} />
                    <SubmitButton className="btn small"><RotateCcw aria-hidden /> Terugzetten</SubmitButton>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
      {items.length > 0 && <div className="tablewrap">
        <table className="list">
          <tbody>
            {items.map((p) => (
              <tr key={p.id} data-rij={p.id}>
                <td><span className="row" style={{ gap: 10, flexWrap: "nowrap" }}><FileText className="icon" aria-hidden /><WorkspaceLink href={`/p/${p.id}`} data-open="" className="trash-title" title={t("prullenbak.bekijk")}>{p.title || t("item.naamloos")}</WorkspaceLink></span></td>
                <td className="muted">{when(p.deletedAt)}</td>
                <td style={{ textAlign: "right" }}>
                  <RestorePageButton pageId={p.id} title={p.title} open className="btn small"><RotateCcw aria-hidden /> {t("ongedaan2.pagina.terugzetten")}</RestorePageButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
      </LijstToetsen>
    </article>
  );
}
