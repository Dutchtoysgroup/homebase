import { UsersRound } from "lucide-react";
import { createSharedSpace } from "@/app/actions";
import { requireUser } from "@/lib/session";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata = { title: "Nieuwe gedeelde ruimte" };

export default async function NewSpacePage() {
  await requireUser();
  return (
    <article className="page page-plain">
      <header className="page-head">
        <h1>Nieuwe gedeelde ruimte</h1>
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
          <UsersRound aria-hidden /> Ruimte maken
        </SubmitButton>
      </form>
    </article>
  );
}
