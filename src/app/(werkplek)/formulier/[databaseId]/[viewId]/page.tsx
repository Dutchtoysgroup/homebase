import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessError } from "@/lib/access";
import { getForm } from "@/lib/forms";
import { requireUser } from "@/lib/session";
import { FormFill } from "@/components/FormFill";
import { ClipboardList } from "lucide-react";

/** De eigen pagina van een formulier: het adres dat je deelt. */
export async function generateMetadata({ params }: { params: Promise<{ databaseId: string; viewId: string }> }) {
  const { databaseId, viewId } = await params;
  try {
    return { title: (await getForm(await requireUser(), databaseId, viewId)).title };
  } catch {
    return { title: "Formulier" };
  }
}

export default async function FormPage({ params }: { params: Promise<{ databaseId: string; viewId: string }> }) {
  const { databaseId, viewId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(databaseId) || !/^[\w-]{1,40}$/.test(viewId)) notFound();
  const user = await requireUser();
  let form;
  try {
    form = await getForm(user, databaseId, viewId);
  } catch (e) {
    if (e instanceof AccessError) {
      return (
        <div className="page">
          <h1 className="title-input">Formulier niet beschikbaar</h1>
          <p className="muted">{e.message}</p>
        </div>
      );
    }
    throw e;
  }
  return (
    <>
      <header className="topbar">
        <nav className="crumbs" aria-label="Kruimelpad">
          <span className="root"><ClipboardList className="sep" aria-hidden /> Formulier</span>
        </nav>
        <span className="spacer" />
        {form.canEdit && (
          <Link className="btn ghost" href={`/p/${databaseId}?weergave=${encodeURIComponent(viewId)}`}>
            Naar {form.databaseTitle}
          </Link>
        )}
      </header>
      <article className="page form-page">
        <FormFill form={form} />
      </article>
    </>
  );
}
