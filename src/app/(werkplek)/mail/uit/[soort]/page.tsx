import { notFound } from "next/navigation";
import { BellOff, MailCheck } from "lucide-react";
import { setNotificationMailKindAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { getNotificationMail } from "@/lib/notification-mail";
import { isMailKind, mailKindPlural } from "@/lib/notification-mail-model";
import { requireUser } from "@/lib/session";
import { t } from "@/lib/teksten";

export const metadata = { title: "Mails over meldingen" };

/**
 * De afmeldlink per soort onder een meldingenmail (R12). Eerst bevestigen met een knop: mailprogramma's openen links
 * soms vooraf om ze te controleren, en dat mag niets uitzetten.
 */
export default async function MailKindPage({ params }: { params: Promise<{ soort: string }> }) {
  const { soort } = await params;
  if (!isMailKind(soort)) notFound();
  const user = await requireUser();
  const on = (await getNotificationMail(user))[soort];
  const naam = mailKindPlural(soort);
  return (
    <article className="page page-plain">
      <header className="page-head">
        <h1>{t("meldingMail.uitTitel", { soort: naam })}</h1>
        <p className="muted">{on ? t("meldingMail.uitVraag", { soort: naam }) : t("meldingMail.uitIs", { soort: naam })}</p>
      </header>
      <form action={setNotificationMailKindAction} className="row">
        <input type="hidden" name="kind" value={soort} />
        <input type="hidden" name="on" value={on ? "false" : "true"} />
        <SubmitButton className={on ? "btn primary" : "btn"}>
          {on ? <><BellOff aria-hidden /> {t("meldingMail.uitKnop")}</> : <><MailCheck aria-hidden /> {t("meldingMail.aanKnop")}</>}
        </SubmitButton>
      </form>
      <p className="muted settings-note"><a href="/instellingen#meldingen">Alle mailinstellingen</a></p>
    </article>
  );
}
