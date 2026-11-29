import { listTrash } from "@/lib/access";
import { requireUser } from "@/lib/session";
import { restore } from "@/app/actions";
import { FileText, RotateCcw, Trash2 } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Prullenbak" };

export default async function TrashPage() {
  const user = await requireUser();
  const items = await listTrash(user);
  return (
    <article className="page page-plain">
      <header className="page-head">
        <h1>Prullenbak</h1>
        <p className="muted">Verwijderde pagina&apos;s, met hun subpagina&apos;s. Na 30 dagen worden ze definitief opgeruimd.</p>
      </header>
      {items.length === 0 && <div className="empty-state"><Trash2 aria-hidden />De prullenbak is leeg.</div>}
      {items.length > 0 && <div className="tablewrap">
        <table className="list">
          <tbody>
            {items.map((p) => (
              <tr key={p.id}>
                <td><span className="row" style={{ gap: 10, flexWrap: "nowrap" }}><FileText className="icon" aria-hidden />{p.title || "Naamloos"}</span></td>
                <td className="muted">{p.deletedAt?.toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Amsterdam" })}</td>
                <td style={{ textAlign: "right" }}>
                  <form action={restore}>
                    <input type="hidden" name="pageId" value={p.id} />
                    <SubmitButton className="btn small"><RotateCcw aria-hidden /> Terugzetten</SubmitButton>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
    </article>
  );
}
