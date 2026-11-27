import Link from "next/link";
import { notFound } from "next/navigation";
import { getUser } from "@/lib/access";
import { privateSpaceRoots } from "@/lib/admin";
import { requireUser } from "@/lib/session";
import { ArrowLeft, FileText, ShieldAlert } from "lucide-react";

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  if (!user.isAdmin || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const person = await getUser(id);
  if (!person) notFound();
  const roots = await privateSpaceRoots(user, id);
  return (
    <article className="page page-plain">
      <p style={{ margin: "0 0 8px" }}><Link href="/beheer" className="btn ghost small"><ArrowLeft aria-hidden /> Beheer</Link></p>
      <header className="page-head"><h1>Privé van {person.name}</h1></header>
      <div className="banner admin"><ShieldAlert aria-hidden />Openen van een pagina hieronder wordt vastgelegd in het inzagelog.</div>
      {roots.length === 0 && <div className="empty-state">Geen pagina&apos;s.</div>}
      {roots.length > 0 && (
        <div className="subpages tablewrap" style={{ padding: 6, marginTop: 0 }}>
          {roots.map((r) => <Link key={r.id} href={`/p/${r.id}`}><FileText className="icon" aria-hidden /> {r.title || "Naamloos"}</Link>)}
        </div>
      )}
    </article>
  );
}
