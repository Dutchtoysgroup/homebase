import Link from "next/link";
import { notFound } from "next/navigation";
import { BellOff, MailCheck } from "lucide-react";
import { setBoardMailMutedAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { AccessError, getPageAccess } from "@/lib/access";
import { isBoardMailMuted } from "@/lib/mail-mutes";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Mails over dit bord" };

/**
 * De link "Geen mails meer over dit bord" onder een deadlinemail (R53). Eerst bevestigen met een knop: mailprogramma's
 * openen links soms vooraf om ze te controleren, en dat mag niets uitzetten.
 */
export default async function MuteBoardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const user = await requireUser();
  let title: string;
  try {
    const a = await getPageAccess(user, id);
    if (a.page.kind !== "database") notFound();
    title = a.page.title || "Naamloos";
  } catch (e) {
    if (e instanceof AccessError) {
      return (
        <article className="page page-plain">
          <header className="page-head"><h1>Geen toegang</h1><p className="muted">{e.message}</p></header>
        </article>
      );
    }
    throw e;
  }
  const muted = await isBoardMailMuted(user, id);
  return (
    <article className="page page-plain">
      <header className="page-head">
        <h1>Mails over {title}</h1>
        <p className="muted">
          {muted
            ? "Je krijgt geen deadlinemails meer over dit bord. Meldingen in Homebase komen wel."
            : "Wil je geen deadlinemails meer over dit bord? Meldingen in Homebase blijven komen."}
        </p>
      </header>
      <form action={setBoardMailMutedAction} className="row">
        <input type="hidden" name="databaseId" value={id} />
        <input type="hidden" name="muted" value={muted ? "false" : "true"} />
        <SubmitButton className={muted ? "btn" : "btn primary"}>
          {muted ? <><MailCheck aria-hidden /> Toch weer mails krijgen</> : <><BellOff aria-hidden /> Geen mails meer over dit bord</>}
        </SubmitButton>
        <Link className="btn ghost" href={`/p/${id}`}>Naar het bord</Link>
        <Link className="btn ghost" href="/instellingen#meldingen">Alle instellingen</Link>
      </form>
    </article>
  );
}
