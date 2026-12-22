import { UsersRound } from "lucide-react";
import { createSharedSpace } from "@/app/actions";
import { requireUser } from "@/lib/session";
import Link from "next/link";
import { t } from "@/lib/teksten";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Nieuw team" };

export default async function NewSpacePage() {
  const user = await requireUser();
  if (!user.isAdmin)
    return (
      <article className="page page-plain">
        <header className="page-head">
          <h1>{t("teamMaken.titel")}</h1>
          <p className="muted">{t("teamMaken.alleenBeheer")} {t("teamMaken.vraag")}</p>
        </header>
        <Link href="/mijn-werk" className="btn" style={{ justifySelf: "start" }}>{t("teamMaken.terug")}</Link>
      </article>
    );
  return (
    <article className="page page-plain">
      <header className="page-head">
        <h1>{t("teamMaken.titel")}</h1>
        <p className="muted">
          Een plek voor een team of project, zoals de Social Media Hub. Je krijgt zelf volledige toegang en voegt daarna
          collega&apos;s toe.
        </p>
      </header>
      <form action={createSharedSpace} className="panel-card" style={{ display: "grid", gap: 14, maxWidth: 560 }}>
        <label style={{ display: "grid", gap: 6, fontWeight: 500, fontSize: 14 }}>
          Naam
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" type="text" name="name" id="space-name" required maxLength={80} autoFocus placeholder="Bijvoorbeeld Social Media Hub" />
        </label>
        <SubmitButton className="btn primary" style={{ justifySelf: "start" }}>
          <UsersRound aria-hidden /> {t("teamMaken.knop")}
        </SubmitButton>
      </form>
    </article>
  );
}
